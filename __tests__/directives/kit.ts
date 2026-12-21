/**
 * What the directive suites read the registry and the theme through.
 *
 * Every body a stylesheet opens is read off the registry once ({@link OPENERS}):
 * a row's own, each prelude keyword's and the one any other prelude names, the
 * way the reading settles a prelude. A table keyed by it cannot leave a body
 * out, and a body the registry gains is a row it has to fill.
 *
 * Every directive whose body names what it defines has one sample entry, by
 * name ({@link SAMPLE_ENTRY}): the value scales' from the kit's one value
 * each, and the bodies that are not `name: value` written here.
 *
 * A stylesheet's scale is read for what the stylesheet put there
 * ({@link ownEntries}), so an assertion about it says nothing of what ships:
 * the shipped defaults are the theme suite's to pin.
 */

import { isDeepStrictEqual } from "node:util";
import type {
	DirectiveSpec,
	DirectiveVariant,
	NamedRecord,
	PreludeSpec,
} from "../../src/directives/foundation.js";
import { DIRECTIVE_TYPE_NAMES, type DirectiveType } from "../../src/directives/names.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import {
	SCALE_VALUES,
	scaleEntry,
	type ValueScaleDirective,
} from "../helpers/fixtures/directive-samples.js";
import { shippedDefaults } from "../helpers/engine/theme.js";

/** A body a stylesheet opens, and what reads it. */
export interface Opener {
	/** How a stylesheet opens it: `color`, `color dark`, or `fluid <name>` for a name of the author's. */
	readonly opener: string;
	readonly type: DirectiveType;
	/** The keyword that opens it; null for the row's own body and for a name of the author's. */
	readonly keyword: string | null;
	/** Whether a name of the author's opens it: the prelude names what the body defines. */
	readonly named: boolean;
	/** What a warning about the body names it by: the directive, or `color dark`. */
	readonly about: string;
	/** What reads the body: the row, or the variant its prelude names. */
	readonly spec: DirectiveSpec | DirectiveVariant;
}

/**
 * Every body a stylesheet opens, as the reading settles a prelude: each row's
 * own, each keyword's (`@color dark`), and the one any other prelude names
 * (`@fluid compact`, the row's `otherwise`), in registry order.
 */
export const OPENERS: readonly Opener[] = DIRECTIVE_TYPE_NAMES.flatMap((type): Opener[] => {
	const row: DirectiveSpec = DIRECTIVES[type];
	const { keywords = {}, otherwise }: PreludeSpec = row.prelude;
	return [
		{ opener: type, type, keyword: null, named: false, about: type, spec: row },
		...Object.entries(keywords).map(
			([keyword, variant]): Opener => ({
				opener: `${type} ${keyword}`,
				type,
				keyword,
				named: false,
				about: variant.about,
				spec: variant,
			}),
		),
		...(otherwise.kind === "variant"
			? [
					{
						opener: `${type} <name>`,
						type,
						keyword: null,
						named: true,
						about: otherwise.variant.about,
						spec: otherwise.variant,
					},
				]
			: []),
	];
});

/** The value scales whose keys are names a stylesheet chooses (`@spacing`'s is an option). */
type NamedValueScale = Exclude<ValueScaleDirective, "spacing">;

/** The directives whose body names what it defines, each entry a token, a slot or a utility. */
export type NamedDirective = NamedValueScale | "animate" | "font" | "utility";

const VALUE_SCALES = (Object.keys(SCALE_VALUES) as ValueScaleDirective[]).filter(
	(directive): directive is NamedValueScale => directive !== "spacing",
);

/**
 * One entry each {@link NamedDirective} takes, named `name`, written once: a
 * value scale's `name: <its sample value>;`, an animation with the keyframes
 * it runs, a slot holding the system stack, a static utility.
 */
export const SAMPLE_ENTRY = {
	...(Object.fromEntries(
		VALUE_SCALES.map((directive) => [directive, (name: string) => scaleEntry(directive, name)]),
	) as { readonly [D in NamedValueScale]: (name: string) => string }),
	animate: (name: string) =>
		`${name} { animation: ${name} 1s ease; @keyframes ${name} { to { opacity: 0; } } }`,
	font: (name: string) => `${name}: system;`,
	utility: (name: string) => `${name} { color: red; }`,
} as const satisfies { readonly [D in NamedDirective]: (name: string) => string };

/** `@<directive> { <its sample entry named name> }`. */
export const sampleSheet = (directive: NamedDirective, name: string): string =>
	`@${directive} { ${SAMPLE_ENTRY[directive](name)} }`;

/**
 * The entries of `record` that `base` does not hold as they are: what was
 * added to it, or given a value of its own. An entry of `base` it lacks is not
 * among them.
 */
export function added<R extends Readonly<Record<string, unknown>>>(record: R, base: R): Partial<R> {
	return Object.fromEntries(
		Object.entries(record).filter(([name, value]) => !isDeepStrictEqual(base[name], value)),
	) as Partial<R>;
}

/**
 * The entries of `theme[field]` that a theme with no directives does not hold
 * as they are ({@link added}): what the stylesheet put there. A shipped entry
 * it took away is not among them; a test of a removal reads the field.
 *
 *     expect(ownEntries(themeOf("@shadow { soft: 0 0 1px blue; }"), "shadows"))
 *     	.toEqual({ soft: "0 0 1px blue" });
 */
export const ownEntries = <F extends NamedRecord>(
	theme: ResolvedTheme,
	field: F,
): Partial<ResolvedTheme[F]> => added(theme[field], shippedDefaults()[field]);
