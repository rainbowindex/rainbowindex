/**
 * ri() — class merge function.
 * Replaces both tailwind-merge and clsx.
 *
 * Re-exported from the package's main and browser entries as `ri()`.
 * Right-to-left scan: rightmost class wins when two classes set the same CSS property.
 *
 * This file is the pure merge runtime. Its siblings hold the other merge
 * concepts: inputs.ts (what `ri()` accepts, read into classes within its
 * caps), static-props.generated.ts and prefix-props.generated.ts (generated
 * claim data), claim-codec.ts and claim-tables.ts (how those are spelled and
 * read), props.ts (shorthand expansion), resolve.ts (claim resolution),
 * variants.ts (the variant order a claim key is spelled in), snapshot.ts (what
 * a theme tells the merge), published.ts (the snapshot the default `ri()`
 * reads, and its result cache, a memo.ts GenerationalMap), builder.ts (a
 * snapshot made by hand), recipe.ts (`recipe()`, a typed variant layer over
 * `ri()`), analyze.ts (editor-only merge diagnostics). A class is cut into
 * variants and utility by the compiler's own grammar
 * (vocabulary/class-parts.ts).
 *
 * ## Which theme
 *
 * The default `ri()` reads the snapshot last published to the module
 * (`publishSnapshot`): the generated snapshot module publishes one when an app
 * imports it — the bundler plugin injects it, `rainbowindex generate-snapshot`
 * writes it for everyone else — and so does a caller that builds one itself
 * with `finalizeCompilationContext()`. No compile publishes one: until a
 * snapshot is published, the default `ri()` knows no theme (RI-2004).
 *
 * `createRi(snapshot)` binds a snapshot instead, with a cache of its own: the
 * form for a server that renders more than one theme, and the one a compiler's
 * `createRi()` returns for the theme it compiled.
 *
 *   const ri = createRi(hydrateSnapshot(serialized));
 */

import { flattenInputs } from "./inputs.js";
import { OVERRIDES } from "./props.js";
import {
	DEFAULT_PUBLICATION,
	type MergeReader,
	newRiCache,
	type Publication,
	type RiCache,
} from "./published.js";
import type { CompilationSnapshot } from "./snapshot.js";
import { classParts } from "../vocabulary/class-parts.js";
import { canonicalVariants } from "./variants.js";

/** Anything `ri()` accepts: class strings, falsy holes, and nested arrays —
 *  read into classes by inputs.ts. Exported because `rainbowindex/recipe`
 *  builds its own inputs from it. */
export type ClassInput = string | false | null | undefined | ClassInput[];

// ---------------------------------------------------------------------------
// Result cache for ri() — avoids re-computing conflict resolution for repeated
// calls. Two-generation design: see memo.ts GenerationalMap.
// ---------------------------------------------------------------------------

/** Maximum cache key length — oversized inputs bypass the cache to prevent memory waste. */
const RI_CACHE_KEY_MAX_LEN = 2048;

/** What a key joins its parts with: no class name contains it. */
const KEY_SEPARATOR = "\x00";

/** A call's cache key, and the classes its inputs flatten to where the key is read off them. */
interface CacheKey {
	/** The key, null when it is too long to keep. An empty key means the call holds no class. */
	readonly key: string | null;
	readonly classes?: string[];
}

/**
 * The key one call's `inputs` are cached under, the whole of the key policy:
 * two keys are equal only when they would merge to the same output.
 *
 * When every argument is a string or a falsy primitive, the key is read off the
 * raw string arguments before any flattening or splitting, so repeat calls (the
 * per-render common case, including the conditional pattern
 * `ri('flex', isActive && 'bg-blue-500')`) skip the whole tokenize pipeline.
 * Falsy arguments contribute nothing — flattening drops them — so the key omits
 * them. Any other input (an array, a number) is keyed by the class list it
 * flattens to, which comes back with the key. The parts are joined with
 * {@link KEY_SEPARATOR}, and a key longer than {@link RI_CACHE_KEY_MAX_LEN} is
 * none: such a call bypasses the cache rather than filling it.
 */
function cacheKeyOf(inputs: readonly ClassInput[]): CacheKey {
	const kept = (key: string): string | null => (key.length <= RI_CACHE_KEY_MAX_LEN ? key : null);
	let key = "";
	for (const input of inputs) {
		if (typeof input === "string") {
			if (input !== "") key = key === "" ? input : `${key}${KEY_SEPARATOR}${input}`;
		} else if (input) {
			const classes = flattenInputs(inputs);
			return { key: kept(classes.join(KEY_SEPARATOR)), classes };
		}
	}
	return { key: kept(key) };
}

// ---------------------------------------------------------------------------
// The merge, and the public `ri()` and `createRi()` over it
// ---------------------------------------------------------------------------

/**
 * The classes claiming each of `props` under the namespace `ns`, or null when
 * one of them is still unclaimed.
 */
function ownersOf(
	props: readonly string[],
	ns: string,
	claimers: ReadonlyMap<string, number>,
): number[] | null {
	const owners: number[] = [];
	for (const prop of props) {
		const owner = claimers.get(ns + prop);
		if (owner === undefined) return null;
		owners.push(owner);
	}
	return owners;
}

/**
 * Core merge algorithm shared by ri() and createRi().
 * Right-to-left scan: rightmost class wins conflicts.
 *
 * `onDrop` hears each class dropped, in scan order, with the class claiming each
 * of its properties: more than one where several together cover it.
 */
export function mergeUncached(
	classes: readonly string[],
	reader: MergeReader,
	onDrop?: (index: number, owners: readonly number[]) => void,
): string {
	// Claim key (namespace + property) → the rightmost class claiming it.
	const claimers = new Map<string, number>();
	const claim = (key: string, index: number): void => {
		if (!claimers.has(key)) claimers.set(key, index);
	};
	const result: string[] = [];

	for (let i = classes.length - 1; i >= 0; i--) {
		const cls = classes[i];
		// The utility is resolved without its `!` (p-4!, hover:bg-red-500!).
		const { variants, utility, important } = classParts(cls);
		const props = reader.props(utility);

		// A class that claims nothing cannot conflict, so it passes through
		// unchanged: an unknown class, or a custom utility whose rules all style
		// something other than the element (`&::before { … }`).
		if (props.length === 0) {
			result.push(cls);
			continue;
		}

		// Claim namespace: canonicalized variant prefix (so sm:hover: and
		// hover:sm: collide), partitioned by importance. In CSS an !important
		// declaration beats a later normal one, so neither form may dominate
		// the other, while same-importance repeats still merge.
		let ns = canonicalVariants(variants, reader.movingVariants);
		if (important) ns = `!${ns}`;

		// A class is dropped only when every property it sets has already been
		// claimed by a class to its right. So a multi-property custom utility
		// survives a partial override: `ri('card p-8')` keeps card for its
		// border-radius and box-shadow.
		const owners = ownersOf(props, ns, claimers);
		if (owners !== null) {
			onDrop?.(i, owners);
			continue;
		}

		// Claim this class's CSS properties, and each longhand of a shorthand.
		// OVERRIDES is null-prototype, so one bare lookup is own-key safe.
		for (const prop of props) {
			claim(ns + prop, i);
			const longhands = OVERRIDES[prop];
			if (longhands !== undefined) {
				for (const longhand of longhands) claim(ns + longhand, i);
			}
		}

		result.push(cls);
	}

	// The scan ran right-to-left and pushed survivors; reverse once to restore
	// left-to-right source order, which keeps the pass O(n) where an unshift
	// per survivor would make it O(n²).
	result.reverse();
	return result.join(" ");
}

/**
 * Shared ri()/createRi() entry: one cache in front of flatten + merge, keyed by
 * {@link cacheKeyOf}. All-string inputs flatten only on a miss.
 */
function mergeFrom(inputs: ClassInput[], reader: MergeReader, cache: RiCache): string {
	const { key, classes: flattened } = cacheKeyOf(inputs);
	if (key === "") return "";
	if (key !== null) {
		const cached = cache.get(key);
		if (cached !== undefined) return cached;
	}
	const classes = flattened ?? flattenInputs(inputs);
	// A lone class merges to itself, unread.
	const output =
		classes.length === 0 ? "" : classes.length === 1 ? classes[0] : mergeUncached(classes, reader);
	if (key !== null) cache.set(key, output);
	return output;
}

/**
 * Merge class names with conflict resolution (replaces both tailwind-merge and clsx).
 * Rightmost class wins when two classes set the same CSS property.
 * Falsy values are filtered.
 *
 * @example
 * ri('p-2 bg-red-500', 'p-4')           // → 'bg-red-500 p-4'
 * ri('px-2 py-1', 'p-4')                // → 'p-4' (shorthand wins)
 * ri('flex', isActive && 'bg-blue-500') // → 'flex bg-blue-500'
 * ri('text-lg text-red-500')            // → 'text-lg text-red-500' (different properties)
 */
export function ri(...inputs: ClassInput[]): string {
	return mergeFrom(inputs, DEFAULT_PUBLICATION.reader(), DEFAULT_PUBLICATION.cache);
}

/**
 * Create an isolated ri() instance bound to a specific compilation snapshot,
 * with a cache of its own. Use this where one process merges for more than
 * one theme, which the default ri()'s one published snapshot cannot serve.
 * With no `snapshot`, it binds the one published when it is called, and keeps
 * it after another is published.
 *
 * @example
 * const ri = createRi(snapshot);
 * ri('p-2 bg-red-500', 'p-4') // → 'bg-red-500 p-4'
 */
export function createRi(snapshot?: CompilationSnapshot): (...inputs: ClassInput[]) => string {
	return boundTo(DEFAULT_PUBLICATION.readerFor(snapshot));
}

/** An `ri()` reading through `reader` alone, with a cache of its own. */
function boundTo(reader: MergeReader): (...inputs: ClassInput[]) => string {
	const cache = newRiCache();
	return function boundRi(...inputs: ClassInput[]): string {
		return mergeFrom(inputs, reader, cache);
	};
}

/** The default `ri()` and `createRi()` of one {@link Publication}. */
export interface PublishedMerge {
	readonly ri: typeof ri;
	readonly createRi: typeof createRi;
}

/**
 * {@link ri} and {@link createRi} as they read through `publication` rather
 * than the process's: what a process that has published nothing merges with,
 * for a test to hold without loading the module again.
 *
 *     const publication = createPublication();
 *     const { ri } = mergeThrough(publication);
 *     publication.publish(snapshot);
 */
export function mergeThrough(publication: Publication): PublishedMerge {
	return {
		ri: (...inputs) => mergeFrom(inputs, publication.reader(), publication.cache),
		createRi: (snapshot) => boundTo(publication.readerFor(snapshot)),
	};
}
