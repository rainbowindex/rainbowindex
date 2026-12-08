/**
 * A root's value space: the kinds of value the enumeration offers it, and what
 * a ladder and a registration row can both state of it ({@link SpaceFields}) —
 * the kinds, the samples of an open space, the names it answers whole.
 */

import type { FLAT_SCALES, FlatScaleDirective } from "../theme/scales.js";

/**
 * The flat scales a class family reads: every one but `@breakpoint`, which
 * names variants rather than a family. Derived from the rows, so a scale added
 * there is a scale a ladder can read and a kind the enumeration can offer, and
 * neither list can drift from the directive registry.
 */
export type FlatScaleKind = {
	[K in FlatScaleDirective]: (typeof FLAT_SCALES)[K]["family"] extends null ? never : K;
}[FlatScaleDirective];

/**
 * The kinds of value a root can be offered. A flat scale is offered by the
 * names the theme declares under its directive (`z` is `@z`), and the kind is
 * the directive's name — read off the registry, so a scale added there is a
 * kind here.
 */
export type ValueSpaceKind =
	| FlatScaleKind
	| "color"
	| "spacing"
	| "fraction"
	| "text-size"
	| "font-slot"
	| "weight"
	| "rounded"
	| "animation"
	| "fluid-range"
	| "int"
	| "percent";

/**
 * An open value space a root is offered as a template, beside its samples:
 * every step of the spacing scale (`p-${number}`), or every number
 * (`z-${number}`). Completions offer it as a snippet and the generated types
 * as a template literal.
 */
export type OpenSpace = "spacing" | "number";

export interface ValueSpaceSpec {
	kinds: readonly ValueSpaceKind[];
	/** Value parts to try verbatim, besides what the kinds offer. */
	keywords?: readonly string[];
}

/**
 * What a root's ladder and its registration row can both state of its value
 * space. The row unions what the two state of each list, so a family registers
 * a root's value space beside the steps that read it, once; `kinds` is stated
 * in one of the two places, never both.
 *
 * A name the root answers is one of three things, each said once: a sample of
 * an open space (`samples`), a whole name with a claim row of its own
 * (`whole`), or a name the root claims — every keyword of its ladder, and the
 * row's `claims`. The parser keeps both kinds of whole name whole, so
 * `@utility w-*` cannot take `w-full` any more than `@utility flex-*` can take
 * `flex-row`. A keyword a ladder gains is offered and kept whole the day it
 * resolves, with no second list to add it to.
 */
export interface SpaceFields {
	/**
	 * The kinds of value the enumeration tries, in place of what the steps read.
	 * An open space sampled by `samples` states the kinds it offers besides them,
	 * none for most: the samples are the space.
	 */
	readonly kinds?: readonly ValueSpaceKind[];
	/**
	 * Samples of an open value space — `rotate-45` is the `rotate` root with the
	 * value `45`, one of every integer — offered, split by the parser, and open
	 * to a custom functional root.
	 */
	readonly samples?: readonly string[];
	/**
	 * Names a resolver answers whole, each with a claim row of its own — a ladder
	 * keyword listed here is taken from its root's claim: a bare ring, a shadow
	 * reset, a divider style, the bare filter functions.
	 */
	readonly whole?: readonly string[];
}

/** A root whose classes are all statics or all arbitrary: no kind to try. */
export const STATICS_ONLY: readonly ValueSpaceKind[] = Object.freeze([]);

/** A colour root's kinds: the theme's colours and the special ones (`current`, `transparent`, …). */
export const COLOR_KINDS: readonly ValueSpaceKind[] = Object.freeze(["color"]);
