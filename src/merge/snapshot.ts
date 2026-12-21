/**
 * The snapshot `ri()` merges against: the merge-side knowledge a theme carries,
 * which is the claims of its custom utilities, the names of its text sizes,
 * font slots and colours, and the `@custom` variants that move the rule. Also the form that carries one over JSON, and
 * {@link UNPUBLISHED}, the snapshot that means there is no theme.
 *
 * The engine builds one per theme (engine/theme-snapshot.ts), and an app gets
 * one from the generated snapshot module, hydrated from its wire form
 * (integrations/snapshot-module.ts, `rainbowindex generate-snapshot`).
 *
 * A leaf of the merge: the resolvers read these shapes as types and take every
 * snapshot as an argument (resolve.ts), and what is published lives in
 * published.ts.
 */

import { diagnostic } from "../diagnostics.js";
import { BUILT_IN_FONT_SLOTS } from "../fonts/model.js";
import { DEV_CONSOLE } from "../report.js";
import { compareCodeUnits } from "../text.js";

/**
 * What a project's custom `@utility` claims for the merge, read out of its body
 * (engine/custom-claims.ts). One tagged object in the snapshot, its wire form
 * and the resolution, so no boundary reads `null` and `[]` as two sentinels.
 *
 * `props` names the properties the utility sets on the element it is applied
 * to. An empty list is a real answer: a utility whose rules all style a
 * pseudo-element or another state claims nothing, so `ri()` keeps it beside
 * every class. Recording it still matters, because otherwise the name falls
 * through to a built-in prefix (`bg-noise` would claim `background-color`).
 *
 * `defer` means the built-in answers for this value. A root whose body declares
 * nothing at the root (`@utility flex-* { &:hover { gap: var(--value) } }`) adds
 * a state to `flex-2` and leaves `flex: 2` standing under it, so the class
 * claims what the built-in family claims. The claim cannot name those
 * properties, because which ones the built-in sets depends on the value and
 * only the engine can resolve that. A static defers for the same reason: the
 * class `@utility inset-auto { &:hover { … } }` answers is `inset-auto` or
 * `-inset-auto`, and the built-ins have a rule under the first and none under
 * the second.
 */
export type UtilityClaim =
	| { readonly kind: "defer" }
	| { readonly kind: "props"; readonly props: readonly string[] };

/** The deferring claim carries nothing, so every table shares this one. */
export const DEFER: UtilityClaim = Object.freeze({ kind: "defer" });

/** One functional `@utility name-*` root and its claim. */
export type CustomFunctionalEntry = readonly [root: string, claim: UtilityClaim];

/**
 * The theme facts a snapshot holds as sets of names. `movingVariants` names the
 * `@custom` variants that move the rule off the element the class is written
 * on, as `*` does (cascade/wrappers.ts, `keepsTheElement`): `ri()` keeps each in
 * its place in a stack (merge/variants.ts).
 */
export type SnapshotNameSet = "textSizes" | "fontFamilies" | "colorNames" | "movingVariants";

/**
 * A name set as a reading asks it: whether it holds a name, and nothing else.
 * The one question {@link watchUnpublished} watches, so a reading typed with it
 * cannot ask an unpublished theme anything the watch would not see.
 */
export type NameQuery = Pick<ReadonlySet<string>, "has">;

/** A snapshot as the readings read it (merge/resolve.ts): its name sets asked by {@link NameQuery} alone. */
export type SnapshotReading = Omit<CompilationSnapshot, SnapshotNameSet> & {
	readonly [S in SnapshotNameSet]: NameQuery;
};

/** `make(set)` for each name set. */
export function nameSets<T>(make: (set: SnapshotNameSet) => T): Record<SnapshotNameSet, T> {
	return {
		textSizes: make("textSizes"),
		fontFamilies: make("fontFamilies"),
		colorNames: make("colorNames"),
		movingVariants: make("movingVariants"),
	};
}

/**
 * What `ri()` merges against, read-only by contract: its tables and sets are its
 * own, so nothing that built one can change it.
 */
export interface CompilationSnapshot
	extends Readonly<Record<SnapshotNameSet, ReadonlySet<string>>> {
	readonly customStaticProps: Readonly<Record<string, UtilityClaim>>;
	/** Longest root first, so `glow-outer-*` wins over `glow-*` for `glow-outer-4`. */
	readonly customFunctionalProps: readonly CustomFunctionalEntry[];
}

/** What a snapshot is made of, in any order and possibly shared. */
export interface SnapshotParts extends Readonly<Record<SnapshotNameSet, Iterable<string>>> {
	readonly customStaticProps: Readonly<Record<string, UtilityClaim>>;
	readonly customFunctionalProps: Iterable<CustomFunctionalEntry>;
}

/**
 * A snapshot of `parts`: the functional roots longest first, and the built-in
 * font slots among the font slots whatever the parts name. Every theme has
 * those slots, so a snapshot made with no theme behind it — registered names,
 * a wire form, no parts — still reads `font-sans` as a family.
 */
export function makeSnapshot(parts: SnapshotParts): CompilationSnapshot {
	return {
		customStaticProps: { ...parts.customStaticProps },
		customFunctionalProps: Array.from(parts.customFunctionalProps).sort(
			(a, b) => b[0].length - a[0].length,
		),
		textSizes: new Set(parts.textSizes),
		fontFamilies: new Set([...BUILT_IN_FONT_SLOTS, ...parts.fontFamilies]),
		colorNames: new Set(parts.colorNames),
		movingVariants: new Set(parts.movingVariants),
	};
}

// ---------------------------------------------------------------------------
// No theme
// ---------------------------------------------------------------------------

/**
 * The snapshot that means no theme, compared by identity: what the default
 * `ri()` reads until one is published, what a `createRi()` called with no
 * snapshot binds while none is published, and what a stale generated module
 * hydrates to. It is the snapshot of no parts, so its name sets hold the names
 * every theme has, the built-in font slots, and no other.
 */
export const UNPUBLISHED: CompilationSnapshot = Object.freeze(
	makeSnapshot({
		customStaticProps: {},
		customFunctionalProps: [],
		...nameSets(() => []),
	}),
);

/** {@link UNPUBLISHED} read through {@link watchUnpublished}, and whether it was asked what it cannot answer. */
export interface WatchedSnapshot {
	readonly snapshot: CompilationSnapshot;
	/** Whether a name set was asked for a name it does not hold, since the watch began. */
	readonly missed: boolean;
}

/**
 * A name set that records on `watch` each time it is asked for a name it does
 * not hold. It watches `has` alone, which is all a {@link SnapshotReading} can
 * ask.
 */
class WatchedNames extends Set<string> {
	readonly #watch: { missed: boolean };
	constructor(names: Iterable<string>, watch: { missed: boolean }) {
		super(names);
		this.#watch = watch;
	}
	has(name: string): boolean {
		if (super.has(name)) return true;
		this.#watch.missed = true;
		return false;
	}
}

/**
 * A copy of {@link UNPUBLISHED} that answers as it does and records whether
 * one of its name sets was asked for a name it does not hold. A name it does
 * not hold is one a theme could declare, so a reading that asks for one is
 * answering without the theme it depends on.
 *
 * The readings ask the theme only for a name whose shape decides nothing
 * (merge/resolve.ts): `border-red-500` is a colour by its shape and asks no
 * set, while `border-accent` asks whether `accent` is a colour, and under no
 * theme reads as a width. A fresh watch per question, so what one resolution
 * missed is never read as another's.
 */
export function watchUnpublished(): WatchedSnapshot {
	const watch = { missed: false };
	const snapshot: CompilationSnapshot = {
		...UNPUBLISHED,
		...nameSets((set) => new WatchedNames(UNPUBLISHED[set], watch)),
	};
	return {
		snapshot,
		get missed() {
			return watch.missed;
		},
	};
}

// ---------------------------------------------------------------------------
// Wire format: a snapshot that survives JSON
// ---------------------------------------------------------------------------

/**
 * A CompilationSnapshot with its Sets flattened to sorted arrays.
 *
 * A snapshot is built on the server and read on the client, so it has to cross
 * a boundary that only carries JSON. `JSON.stringify` turns a Set into `{}`,
 * silently, and the class merge would then run against an empty theme and drop
 * every project-defined size, weight, font slot and color. Sorting is for build
 * determinism: the same theme must produce byte-identical output, or the
 * emitted module churns on every build.
 */
export interface SerializedSnapshot extends Record<SnapshotNameSet, readonly string[]> {
	/** See {@link SNAPSHOT_FORMAT}. */
	format: typeof SNAPSHOT_FORMAT;
	/** The claims as the snapshot holds them: a tagged object survives JSON as it is. */
	customStaticProps: Readonly<Record<string, UtilityClaim>>;
	customFunctionalProps: readonly CustomFunctionalEntry[];
}

/**
 * The wire shape's version. Bump it when a change would make a module written
 * by an older version unreadable. Format 2 carries each custom utility's claim
 * as a tagged {@link UtilityClaim} where format 1 carried `string[] | null`. A
 * module written before `movingVariants` was carried reads as naming none,
 * which is what that release merged by, so the field did not bump it.
 *
 * This number is the whole of the runtime validation. Producer and consumer are
 * two functions in this file, joined by one `JSON.stringify`, so the shapes can
 * disagree only through a stale generated module, one committed or cached from
 * an older release.
 */
export const SNAPSHOT_FORMAT = 2;

export function serializeSnapshot(snapshot: CompilationSnapshot): SerializedSnapshot {
	return {
		format: SNAPSHOT_FORMAT,
		customStaticProps: Object.fromEntries(
			Object.entries(snapshot.customStaticProps).sort(([a], [b]) => compareCodeUnits(a, b)),
		),
		// Longest root first, the order the resolver depends on, so it is kept
		// rather than sorted.
		customFunctionalProps: snapshot.customFunctionalProps,
		...nameSets((set) => [...snapshot[set]].sort()),
	};
}

/**
 * Rebuild a snapshot from its wire form. Typed to take anything, because what
 * it reads is a generated module, which may be stale, hand-edited or not a
 * snapshot at all: this is where that is found out.
 *
 * A wrong or missing {@link SNAPSHOT_FORMAT} means a generated module written
 * by another release. That warns and yields {@link UNPUBLISHED} rather than
 * throwing, because throwing here happens at import time inside someone's
 * client bundle; the warning says which command puts it right.
 */
export function hydrateSnapshot(data: unknown): CompilationSnapshot {
	const format = (data as { readonly format?: unknown } | null | undefined)?.format;
	if (format !== SNAPSHOT_FORMAT) {
		DEV_CONSOLE.report(
			diagnostic(
				"RI-2014",
				`The generated theme snapshot was written for format ${String(format)}, but this version of rainbowindex reads format ${SNAPSHOT_FORMAT}. Its theme was ignored, so \`ri()\` will guess at project-defined sizes and colours. Re-run \`rainbowindex generate-snapshot\`, or update the plugin that generates it.`,
			),
		);
		return UNPUBLISHED;
	}
	// The format is the whole of the validation (SNAPSHOT_FORMAT says why).
	const serialized = data as Partial<SerializedSnapshot> &
		Omit<SerializedSnapshot, "movingVariants">;
	return makeSnapshot({ ...serialized, movingVariants: serialized.movingVariants ?? [] });
}
