/**
 * `ri()` bound to a theme a test states, and the claims behind it.
 *
 * The default `ri()` reads whatever snapshot was published last, so a test that
 * drives it answers "is `text-lg` a size here?" by which file, hook or test
 * published before it. A `createRi(snapshot)` instance reads its own snapshot
 * and nothing else, so binding each test to the theme it names keeps that
 * answer beside the assertion that depends on it. What the default `ri()` sees —
 * publication itself — is a subject of its own, not a fixture.
 *
 * The snapshot is the one a build publishes: `createThemeSnapshot` over the
 * theme the CSS declares, read as the compiler reads it (`themeOf`, which
 * throws on a stylesheet that warns).
 *
 * Beside them, the merge suites' tables and snapshot plumbing. A merge table
 * is a list of what `ri()` is handed and what it returns. The suites that held
 * one each wrote `test.each(merges)("%j → %s", …)` around it, and only one of
 * them refused a merge written twice; {@link merges} is that runner once, on
 * `rows()` (helpers/kit/rows.ts), so every table names its rows the same way and
 * none holds a merge twice under one theme, across its families as within one.
 *
 * A suite about publication itself publishes to one of its own
 * ({@link publication}), so what it publishes, caches and warns is its own, or
 * through {@link publish} where the process's publication is the subject; one
 * about what a module does as it loads — `NODE_ENV` read at load — reads a
 * fresh module graph's ({@link freshMerge}).
 */

import { afterEach, describe, expect } from "vitest";
import { cssWords } from "../../../src/css/whitespace.js";
import { createThemeSnapshot } from "../../../src/engine/theme-snapshot.js";
import {
	type ClassInput,
	createRi,
	mergeThrough,
	type PublishedMerge,
} from "../../../src/merge/index.js";
import {
	createPublication,
	publishSnapshot,
	type RiCache,
	readerFor,
} from "../../../src/merge/published.js";
import {
	type CompilationSnapshot,
	hydrateSnapshot,
	serializeSnapshot,
} from "../../../src/merge/snapshot.js";
import { type CapturedConsole, consoleFromHere } from "../kit/console.js";
import { type FreshImportOptions, freshImport } from "../fs/modules.js";
import { rows } from "../kit/rows.js";
import { asTheme, type ThemeSource } from "./theme.js";

/**
 * The snapshot a build of `theme` publishes for `ri()`: of the shipped
 * defaults unless a theme is stated (`asTheme`, theme.ts).
 */
export function snapshotOf(theme: ThemeSource = ""): CompilationSnapshot {
	return createThemeSnapshot(asTheme(theme));
}

/** `ri()` bound to `theme`'s snapshot, with a cache of its own. */
export function riFor(theme: ThemeSource = ""): (...inputs: ClassInput[]) => string {
	return createRi(snapshotOf(theme));
}

/** The claims `ri()` makes for a class under `theme`: what `createRi(snapshotOf(theme))` merges by. */
export function claimsFor(theme: ThemeSource = ""): (utility: string) => readonly string[] {
	return readerFor(snapshotOf(theme)).props;
}

// ---------------------------------------------------------------------------
// Merge tables
// ---------------------------------------------------------------------------

/** One call: what `ri()` is handed — one class list, or several arguments — and what it returns. */
export type Merge = readonly [input: string | readonly string[], output: string];

/** A merge function: the default `ri()`, or one bound to a theme. */
type Ri = (...inputs: ClassInput[]) => string;

/** The classes a merge is handed, as `ri()` reads them, in order: what makes two rows the same merge. */
function handedClasses(input: Merge[0]): string {
	return cssWords([input].flat().join(" ")).join(" ");
}

/**
 * A family of merges: run through the `ri` {@link merges} is handed, or under a
 * theme of its own — the CSS that declares it, `""` for none — for the merges
 * whose answer the theme decides.
 */
export type Family =
	| readonly Merge[]
	| { readonly theme: ThemeSource; readonly rows: readonly Merge[] };

/**
 * One test per merge of `families`, each family a block of its own, every row
 * named `input → output` and run through `ri`, or `riFor` its own theme. A merge
 * whose classes another row already lists under the same theme — in its family
 * or another — fails the suite as it is collected, as `rows()` fails a name
 * written twice: the second row tests nothing the first does not. So a suite
 * makes one call, its themed families in it, or the check sees only part of it.
 */
export function merges(families: Readonly<Record<string, Family>>, ri: Ri): void {
	// Each family's theme, as what tells two themes apart: the call's `ri`, or the theme it names.
	const runs = Object.entries(families).map(([family, entry]) =>
		"rows" in entry
			? { family, theme: entry.theme, table: entry.rows, run: riFor(entry.theme) }
			: { family, theme: ri, table: entry, run: ri },
	);
	const listed = new Map<ThemeSource | Ri, Map<string, string>>();
	const twice: string[] = [];
	for (const { family, theme, table } of runs) {
		const listedIn = listed.get(theme) ?? new Map<string, string>();
		listed.set(theme, listedIn);
		for (const [input] of table) {
			const classes = handedClasses(input);
			const first = listedIn.get(classes);
			if (first === undefined) listedIn.set(classes, family);
			else twice.push(`"${classes}" in ${first} and ${family}`);
		}
	}
	if (twice.length > 0)
		throw new Error(`a merge table lists ${twice.join("; ")}: one row per merge`);
	for (const { family, table, run } of runs) {
		describe(family, () => {
			rows(
				table.map((merge) => [`${JSON.stringify(merge[0])} → ${merge[1]}`, merge] as const),
				(_name, [input, output]) => expect(run(...[input].flat())).toBe(output),
			);
		});
	}
}

/**
 * One test per call of `table` — its name, what `ri(...inputs)` is handed and
 * what it returns — on `rows()`, so a name written twice fails: for the calls a
 * {@link Merge} cannot spell, holes and nested arrays among them, and what an
 * untyped caller hands `ri()`, which no `ClassInput` spells — an object, a
 * number. The inputs go to `ri()` as they are.
 */
export function calls(
	table: readonly (readonly [name: string, inputs: readonly unknown[], output: string])[],
	ri: Ri,
): void {
	rows(
		table.map(([name, inputs, output]) => [name, [inputs, output]] as const),
		(_name, [inputs, output]) => expect(ri(...(inputs as readonly ClassInput[]))).toBe(output),
	);
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

/** The state a process has before any compile: no project tokens at all. */
export const EMPTY = (): CompilationSnapshot => snapshotOf();

/**
 * Publish `theme`'s snapshot as a build hands it over — round-tripped through
 * JSON ({@link overTheWire}) — and answer what was published. A suite that
 * publishes calls {@link publishEmptyAfterEach} too.
 */
export function publish(theme: ThemeSource = ""): CompilationSnapshot {
	const snapshot = overTheWire(snapshotOf(theme));
	publishSnapshot(snapshot);
	return snapshot;
}

/** A publication of a test's own, and the default `ri()` and `createRi()` that read through it. */
export interface OwnPublication extends PublishedMerge {
	/** Publish `theme`'s snapshot here as {@link publish} does to the process's, and answer it. */
	readonly publish: (theme?: ThemeSource) => CompilationSnapshot;
	/** Publish `snapshot` here, as `publishSnapshot` does to the process's. */
	readonly publishSnapshot: (snapshot: CompilationSnapshot) => void;
	/** Its default `ri()`'s cache, cleared by every publish. */
	readonly cache: RiCache;
}

/**
 * A publication nothing has published to (`createPublication`,
 * merge/published.ts), as a process starts with one: its `ri()` knows no theme
 * and has not yet warned RI-2004. What a test publishes, caches or warns
 * through it reaches no other test, so a suite that uses it needs no reset.
 *
 *     const { ri, publish } = publication();
 *     publish("@text { lg: 1.125rem, 1.5; }");
 *     ri("text-lg text-white");
 */
export function publication(): OwnPublication {
	const own = createPublication();
	return {
		...mergeThrough(own),
		publish(theme = "") {
			const snapshot = overTheWire(snapshotOf(theme));
			own.publish(snapshot);
			return snapshot;
		},
		publishSnapshot: own.publish,
		cache: own.cache,
	};
}

/** A fresh module graph's merge entry, and the console from the moment it loaded. */
export interface FreshMerge {
	/** The default `ri()`, reading what this graph's `publishSnapshot` published, and nothing yet. */
	readonly ri: (...inputs: ClassInput[]) => string;
	readonly createRi: typeof createRi;
	readonly publishSnapshot: typeof publishSnapshot;
	readonly hydrateSnapshot: typeof hydrateSnapshot;
	/** The console, captured from just after the modules loaded until the test ends (`consoleFromHere`). */
	readonly out: CapturedConsole;
}

/**
 * The merge entry (src/merge/index.ts) and its publication and snapshot
 * modules, from one module graph reset just before them, with `env` stubbed
 * for the load (`freshImport`, modules.ts): a module state nothing has
 * published to, and `NODE_ENV` as the test states it. Call it in a test; the
 * console is this test's from the load on, so the block does not also
 * `captureConsole`. Where `NODE_ENV` is not the question, {@link publication}
 * is a publication nothing has published to without loading anything again.
 *
 *     const { ri, out } = await freshMerge({ env: { NODE_ENV: "production" } });
 *     ri("p-4", "text-lg");
 *     expect(out.warns).toHaveLength(1);
 */
export async function freshMerge(options: FreshImportOptions = {}): Promise<FreshMerge> {
	const [merge, published, snapshot] = await freshImport(
		() =>
			Promise.all([
				import("../../../src/merge/index.js"),
				import("../../../src/merge/published.js"),
				import("../../../src/merge/snapshot.js"),
			]),
		options,
	);
	return {
		ri: merge.ri,
		createRi: merge.createRi,
		publishSnapshot: published.publishSnapshot,
		hydrateSnapshot: snapshot.hydrateSnapshot,
		out: consoleFromHere(),
	};
}

/** Round-trip through JSON, the way a generated module or a bundler does. */
export const overTheWire = (snapshot: CompilationSnapshot): CompilationSnapshot =>
	hydrateSnapshot(JSON.parse(JSON.stringify(serializeSnapshot(snapshot))));

/**
 * Publish the empty snapshot after every test of the block it is called in.
 * Publishing mutates module state, so a suite that publishes leaves the empty
 * default behind — otherwise test order would decide the answers.
 */
export function publishEmptyAfterEach(): void {
	afterEach(() => {
		publishSnapshot(EMPTY());
	});
}
