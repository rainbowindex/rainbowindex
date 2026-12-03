/**
 * `ri()` bound to a theme a test states, and the claims behind it.
 *
 * The default `ri()` reads whatever snapshot was published last, so a test that
 * drives it answers "is `text-lg` a size here?" by which file, hook or test
 * published before it. A `createRi(snapshot)` instance reads its own snapshot
 * and nothing else, so binding each test to the theme it names keeps that
 * answer beside the assertion that depends on it. What the default `ri()` sees —
 * publication itself — is merge/published.test.ts's subject.
 *
 * The snapshot is the one a build publishes: `createThemeSnapshot` over the
 * theme the CSS declares, read as the compiler reads it (`themeOf`, which
 * throws on a stylesheet that warns).
 *
 * Beside them, the merge suites' tables and snapshot plumbing. A merge table
 * is a list of what `ri()` is handed and what it returns. The suites that held
 * one each wrote `test.each(merges)("%j → %s", …)` around it, and only one of
 * them refused a merge written twice; {@link merges} is that runner once, on
 * `rows()` (helpers/rows.ts), so every table names its rows the same way and
 * none holds a merge twice, across its families as within one.
 */

import { afterEach, describe, expect } from "vitest";
import { classTokens } from "../../src/chars.js";
import { createThemeSnapshot } from "../../src/engine/theme-snapshot.js";
import { type ClassInput, createRi } from "../../src/merge/index.js";
import { publishSnapshot, readerFor } from "../../src/merge/published.js";
import {
	type CompilationSnapshot,
	hydrateSnapshot,
	serializeSnapshot,
} from "../../src/merge/snapshot.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { rows } from "./rows.js";
import { themeOf } from "./theme.js";

/** A resolved theme, or the CSS that declares one. */
export type ThemeSource = ResolvedTheme | string;

/** The snapshot a build of `theme` publishes for `ri()`. */
export function snapshotOf(theme: ThemeSource = ""): CompilationSnapshot {
	return createThemeSnapshot(typeof theme === "string" ? themeOf(theme) : theme);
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
function classesOf(input: Merge[0]): string {
	return classTokens([input].flat().join(" ")).join(" ");
}

/**
 * One test per merge of `families`, each family a block of its own, every row
 * named `input → output` and run through `ri`. A merge whose classes another row
 * already lists — in its family or another — fails the suite as it is collected,
 * as `rows()` fails a name written twice: the second row tests nothing the
 * first does not.
 */
export function merges(families: Readonly<Record<string, readonly Merge[]>>, ri: Ri): void {
	const listedIn = new Map<string, string>();
	const twice: string[] = [];
	for (const [family, table] of Object.entries(families)) {
		for (const [input] of table) {
			const classes = classesOf(input);
			const first = listedIn.get(classes);
			if (first === undefined) listedIn.set(classes, family);
			else twice.push(`"${classes}" in ${first} and ${family}`);
		}
	}
	if (twice.length > 0)
		throw new Error(`a merge table lists ${twice.join("; ")}: one row per merge`);
	for (const [family, table] of Object.entries(families)) {
		describe(family, () => {
			rows(
				table.map((merge) => [`${JSON.stringify(merge[0])} → ${merge[1]}`, merge] as const),
				(_name, [input, output]) => expect(ri(...[input].flat())).toBe(output),
			);
		});
	}
}

/**
 * One test per call of `table` — its name, what `ri(...inputs)` is handed and
 * what it returns — on `rows()`, so a name written twice fails: for the calls a
 * {@link Merge} cannot spell, holes and nested arrays among them.
 */
export function calls(
	table: readonly (readonly [name: string, inputs: readonly ClassInput[], output: string])[],
	ri: Ri,
): void {
	rows(
		table.map(([name, inputs, output]) => [name, [inputs, output]] as const),
		(_name, [inputs, output]) => expect(ri(...inputs)).toBe(output),
	);
}

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

/** The state a process has before any compile: no project tokens at all. */
export const EMPTY = (): CompilationSnapshot => snapshotOf();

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
