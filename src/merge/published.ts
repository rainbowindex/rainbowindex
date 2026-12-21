/**
 * The snapshot the default `ri()` reads, and what a merge does with no theme.
 *
 * The default `ri()` reads the snapshot published here. No compile
 * publishes one: an app gets it from the generated snapshot module, or
 * publishes its own. The cache lives here because publishing must clear it: the
 * claims may differ from one snapshot to the next, and an entry computed under
 * the previous one must never be returned. All of it is one
 * {@link Publication}, the process's {@link DEFAULT_PUBLICATION}.
 */

import { diagnostic, docsUrl } from "../diagnostics.js";
import { CONSOLE } from "../report.js";
import { resolvePropsWith } from "./resolve.js";
import { GenerationalMap } from "../memo.js";
import {
	type CompilationSnapshot,
	type NameQuery,
	UNPUBLISHED,
	watchUnpublished,
} from "./snapshot.js";

/** Per-generation bound for ri() caches: a cache holds at most about twice this (memo.ts GenerationalMap). */
export const RI_CACHE_MAX = 500;

/** A cache in front of an `ri()`: input key to merged output. */
export type RiCache = GenerationalMap<string, string>;

/** A new, empty cache for an `ri()`, bounded by {@link RI_CACHE_MAX}. */
export function newRiCache(): RiCache {
	return new GenerationalMap(RI_CACHE_MAX);
}

/**
 * What a merge reads a class by under one snapshot: the properties its utility
 * claims, and the `@custom` variants that keep their place in a stack
 * (merge/variants.ts).
 */
export interface MergeReader {
	readonly props: (utility: string) => readonly string[];
	readonly movingVariants: NameQuery;
}

/**
 * One publication: the snapshot a default `ri()` reads, its reader, the cache
 * in front of it, and whether RI-2004 has been said. The four change together —
 * publishing replaces the reader and clears the cache, and the warning is said
 * once for everything that reads through the publication — so they are one
 * value rather than four module variables. A process has one
 * ({@link DEFAULT_PUBLICATION}), which the package's `ri()`, `createRi()` and
 * `publishSnapshot()` read and write; a test that means "a process nothing
 * has published to" makes one of its own ({@link createPublication}).
 */
export interface Publication {
	/** Publish `snapshot` as the one this publication's default `ri()` reads, clearing its cache. */
	publish(snapshot: CompilationSnapshot): void;
	/** The reader of the snapshot published last: the default `ri()`'s. */
	reader(): MergeReader;
	/**
	 * The reader of `snapshot`, or of the snapshot published when it is called:
	 * a later publish does not change what it reads. A reader of no theme warns
	 * through this publication (RI-2004).
	 */
	readerFor(snapshot?: CompilationSnapshot): MergeReader;
	/**
	 * The default `ri()`'s cache, cleared by every {@link publish}. A
	 * `createRi()` instance keeps a cache of its own.
	 */
	readonly cache: RiCache;
}

/** A publication nothing has been published to: its `ri()` knows no theme, and has not yet warned so. */
export function createPublication(): Publication {
	let published: CompilationSnapshot = UNPUBLISHED;
	let warnedUnpublished = false;

	/**
	 * The claim for a class under no theme, and RI-2004 the first time it had
	 * to guess: when a reading asked for a name no theme has been read for, or
	 * when the class claims nothing, which is a custom utility under some theme
	 * and a typo under none.
	 *
	 * Text sizes, weights, font slots and bare colour names are
	 * project-defined, so `ri("text-lg text-white")` with no theme reads
	 * `text-lg` as a colour and drops it. That is a wrong answer, not a style
	 * preference, so it warns on every road to no theme ({@link UNPUBLISHED}),
	 * browser and production included: once per publication — once per
	 * process, for the process's own — and only for a class it had to guess
	 * about. A lone class merges to itself without being read, so it never
	 * warns.
	 */
	const resolveUnpublished = (utility: string): readonly string[] => {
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
	};

	const readerFor = (snapshot: CompilationSnapshot = published): MergeReader => ({
		props:
			snapshot === UNPUBLISHED
				? resolveUnpublished
				: (utility) => resolvePropsWith(utility, snapshot),
		movingVariants: snapshot.movingVariants,
	});

	let publishedReader = readerFor(UNPUBLISHED);
	const cache = newRiCache();
	return {
		publish(snapshot) {
			published = snapshot;
			publishedReader = readerFor(snapshot);
			cache.clear();
		},
		reader: () => publishedReader,
		readerFor,
		cache,
	};
}

/** The process's publication: what the package's `ri()` reads and `publishSnapshot()` writes. */
export const DEFAULT_PUBLICATION: Publication = createPublication();

/**
 * The reader of `snapshot`, or of the snapshot published when it is called,
 * through the process's publication: see {@link Publication.readerFor}.
 */
export function readerFor(snapshot?: CompilationSnapshot): MergeReader {
	return DEFAULT_PUBLICATION.readerFor(snapshot);
}

/** Publish a snapshot as the one the default ri() reads. */
export function publishSnapshot(snapshot: CompilationSnapshot): void {
	DEFAULT_PUBLICATION.publish(snapshot);
}
