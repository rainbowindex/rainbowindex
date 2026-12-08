/**
 * The snapshot the default `ri()` reads, and what a merge does with no theme.
 *
 * The default `ri()` reads the snapshot published here. No compile
 * publishes one: an app gets it from the generated snapshot module, or
 * publishes its own. The cache lives here because publishing must clear it: the
 * claims may differ from one snapshot to the next, and an entry computed under
 * the previous one must never be returned.
 */

import { diagnostic, docsUrl } from "../diagnostics.js";
import { CONSOLE } from "../report.js";
import { resolvePropsWith } from "./resolve.js";
import { GenerationalMap } from "../memo.js";
import { type CompilationSnapshot, UNPUBLISHED, watchUnpublished } from "./snapshot.js";

let published: CompilationSnapshot = UNPUBLISHED;

let warnedUnpublished = false;

/**
 * The claim for a class under no theme, and RI-2004 the first time it had to
 * guess: when a reading asked for a name no theme has been read for, or when
 * the class claims nothing, which is a custom utility under some theme and a
 * typo under none.
 *
 * Text sizes, weights, font slots and bare colour names are project-defined, so
 * `ri("text-lg text-white")` with no theme reads `text-lg` as a colour and drops
 * it. That is a wrong answer, not a style preference, so it warns on every road
 * to no theme ({@link UNPUBLISHED}), browser and production included: once per
 * process, and only for a class it had to guess about. A lone class merges to
 * itself without being read, so it never warns.
 */
function resolveUnpublished(utility: string): readonly string[] {
	// Once it has warned, nothing it could miss is worth watching for.
	if (warnedUnpublished) return resolvePropsWith(utility, UNPUBLISHED);
	const watched = watchUnpublished();
	const props = resolvePropsWith(utility, watched.snapshot);
	if (watched.missed || props.length === 0) {
		warnedUnpublished = true;
		CONSOLE.report(
			diagnostic(
				"RI-2004",
				`ri() merged "${utility}" with no theme published, so its meaning was guessed. ` +
					"Since 0.6.0 text sizes, weights, font slots and color names are project-defined, " +
					"and without them a size can be read as a color and dropped. " +
					"With Vite, check that the plugin is installed. " +
					"Otherwise run `rainbowindex generate-snapshot` and import the generated module once at " +
					"startup, or pass a snapshot to createRi(snapshot). " +
					`This warns once per process. See: ${docsUrl("class-merge")}`,
			),
		);
	}
	return props;
}

/** Per-generation bound for ri() caches: a cache holds at most about twice this (memo.ts GenerationalMap). */
export const RI_CACHE_MAX = 500;

/** A cache in front of an `ri()`: input key to merged output. */
export type RiCache = GenerationalMap<string, string>;

/** A new, empty cache for an `ri()`, bounded by {@link RI_CACHE_MAX}. */
export function newRiCache(): RiCache {
	return new GenerationalMap(RI_CACHE_MAX);
}

/**
 * The default ri()'s cache, cleared by every {@link publishSnapshot}. A
 * `createRi()` instance keeps a cache of its own.
 */
export const defaultRiCache: RiCache = newRiCache();

/**
 * What a merge reads a class by under one snapshot: the properties its utility
 * claims, and the `@custom` variants that keep their place in a stack
 * (merge/variants.ts).
 */
export interface MergeReader {
	readonly props: (utility: string) => readonly string[];
	readonly movingVariants: ReadonlySet<string>;
}

/**
 * The reader of `snapshot`, or of the snapshot published when it is called: a
 * later publish does not change what it reads.
 */
export function readerFor(snapshot: CompilationSnapshot = published): MergeReader {
	return {
		props:
			snapshot === UNPUBLISHED
				? resolveUnpublished
				: (utility) => resolvePropsWith(utility, snapshot),
		movingVariants: snapshot.movingVariants,
	};
}

let publishedReader: MergeReader = readerFor(UNPUBLISHED);

/** The reader of the published snapshot: the default `ri()`'s. */
export function currentReader(): MergeReader {
	return publishedReader;
}

/** Publish a snapshot as the one the default ri() reads. */
export function publishSnapshot(snapshot: CompilationSnapshot): void {
	published = snapshot;
	publishedReader = readerFor(snapshot);
	defaultRiCache.clear();
}
