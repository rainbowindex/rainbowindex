/**
 * A root's value space: the kinds of value the enumeration offers it, the
 * samples of an open space, and the whole names it claims — what a family
 * module states beside a root's steps (ladder.ts' `ValueSteps`) or on its row
 * (roots/types.ts), and what the enumeration (enumerate.ts) and the editor's
 * types read. The sample lists are samples.ts'.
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
 * What a row states besides its roots and readings, in one vocabulary whether
 * the row is written out, built by {@link ladderRows}, or stated on the ladder
 * it reads (`ValueSteps` takes `kinds`, `samples` and `whole`, so a family
 * module registers a root's value space beside its steps, once): the value
 * space the enumeration offers, and where each keyword it offers is placed. A
 * keyword is one of three things, each said once:
 *
 * - a sample of an open value space (`samples`): `rotate-45` is the `rotate`
 *   root with the value `45`, one of every integer, so the parser splits it and
 *   a custom functional root may take it;
 * - a whole name with a claim row of its own (`whole`): a bare ring, a shadow
 *   reset, a divider style, the between-children reverse flag;
 * - a whole name the root claims: every keyword of the row's ladder, which
 *   writes the property every other value of the root writes, and the names in
 *   `claims`.
 *
 * The parser keeps both kinds of whole name whole (utilities/statics.ts), so
 * `@utility w-*` cannot take `w-full` any more than `@utility flex-*` can take
 * `flex-row`. A keyword a ladder gains is offered and kept whole the day it
 * resolves, with no second list to add it to.
 */
export interface RowValues {
	/**
	 * The kinds of value the enumeration tries, in place of what the row's steps
	 * state (ladder.ts' `specOf`). An open space sampled by `samples` states the kinds
	 * it offers besides them, none for most: the samples are the space.
	 */
	readonly kinds?: readonly ValueSpaceKind[];
	/** Samples of an open value space: offered, and split by the parser. */
	readonly samples?: readonly string[];
	/**
	 * Names a resolver answers whole, each with a claim row of its own
	 * (merge/static-props.generated.ts) — a ladder keyword listed here is taken from its
	 * root's claim: the bare filter functions, the backdrop chain's reset.
	 */
	readonly whole?: readonly string[];
	/**
	 * Names the root claims besides its ladder's keywords: a keyword whose
	 * reading depends on the theme, which a fixed claim row cannot follow —
	 * `ring-inset` is a ring colour where the theme names a colour `inset`.
	 */
	readonly claims?: readonly string[];
	/**
	 * Whether a leading `-` negates a root read by no ladder: the fluid forms and
	 * the gradient angles. A ladder says so itself (`ValueSteps.negate`). Every
	 * other root refuses a negative class: `-flex`, `-bg-red-500` and `-w-4` have
	 * no negative meaning.
	 *
	 * It only admits the sign. Each value form still decides for itself, so
	 * `-m-auto`, `-z-auto` and `-bg-linear-to-r` resolve to nothing.
	 */
	readonly negates?: boolean;
	/**
	 * Whether `<root>/<modifier>`, with no value between them, is a class. Two
	 * kinds of root have one:
	 *
	 * - a bare form a modifier changes: `shadow/20` is the `@shadow` DEFAULT at
	 *   20% alpha, which Tailwind compiles too, and `bg-conic/oklab` names a
	 *   gradient's interpolation method. The sibling families have no bare form —
	 *   `inset-shadow`, `text-shadow` and `bg-linear` name no value — and
	 *   `rounded`, `blur` and `ring` have one that a length takes no alpha on;
	 * - a value spelled after the `/`, because the name it takes is a CSS custom
	 *   ident: `@container/main` is `container-name: main`.
	 *
	 * On every other root the `/` form is no class: the root ends the name at the
	 * `/`, so the class has a modifier and no value, and both layers answer
	 * nothing — `gap-x/20` does not fall through to the shorter `gap` and claim
	 * it, which would drop the `gap-4` beside a class that compiles to nothing.
	 */
	readonly bareModifier?: boolean;
	/**
	 * Whether `<root>-<value>/<modifier>` reads the modifier as something of its
	 * own, where every other family reads one as the alpha of a colour: a
	 * gradient direction's interpolation method — `bg-linear-[to_r]/oklab`,
	 * `bg-conic-[from_90deg]/srgb`. `text` has such a modifier too
	 * (`text-[3px]/7`), and answers for it in its own reading (merge/resolve.ts),
	 * because it has more than one.
	 */
	readonly valueModifier?: boolean;
}

/** A root whose classes are all statics or all arbitrary: no kind to try. */
export const STATICS_ONLY: readonly ValueSpaceKind[] = Object.freeze([]);

/** A colour root's kinds: the theme's colours and the special ones (`current`, `transparent`, …). */
export const COLOR_KINDS: readonly ValueSpaceKind[] = Object.freeze(["color"]);
