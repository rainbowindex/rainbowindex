/**
 * The surface the built-in classes are probed on, and what a probe emits,
 * stated once for every reader that asks the engine what its classes write:
 * the claim tables (scripts/generate-claims.mjs), the slot readers
 * (scripts/generate-slot-readers.mjs) and the cascade's property groups
 * (__tests__/cascade/property-groups.test.ts). A new arbitrary shape or kind of
 * probe is added here, and every reader probes it.
 *
 * The readers differ in what they ask, and each states that as an option
 * rather than a surface of its own: the slot readers read each class at an
 * alpha too, the slot readers and the property groups read the `-` spellings,
 * the property groups read the `-physical-` infix, and the claim tables read a
 * root's `/modifier` forms ({@link ProbeOptions}).
 *
 * What a class emits has two readings, and each reader names its own
 * ({@link declarationsOf}'s `nested`):
 *
 * - a claim counts the top-level declarations only. `ri()` merges by the
 *   properties a class sets on the element it is written on, and a nested
 *   block is a custom `@utility` body's (`UtilityNestedBlock`,
 *   utilities/result.ts), which applies under a selector or condition of its
 *   own and no claim table is derived from;
 * - the slot readers and the property groups count the nested ones too. A slot
 *   read inside a nested block still sorts with what reads it, and the cascade
 *   orders every declaration a class emits, wherever it lands.
 *
 * No built-in nests a block today, so the two readings agree on this surface;
 * stating the choice keeps a built-in that starts to nest read the way each
 * reader means.
 *
 * Plain TypeScript the scripts load through Node's type stripping
 * (scripts/lib/engine.mjs), so no enum or parameter property here.
 */

import { DISCARD } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { acceptsBareModifier } from "../vocabulary/roots.js";
import { BARE_VALUE, joinRoot } from "./build.js";
import { FAMILY_PROBE_VALUES } from "./custom-probes.js";
import { enumerateClassNames } from "./enumerate.js";
import { PREFIX_DISPATCH, resolveUtility } from "./index.js";
import { parseUtility } from "./parser.js";
import type { CSSDeclaration, DeclarationTree } from "./result.js";

/**
 * What the probe theme adds to the Tailwind preset: a fluid range, so the fluid
 * roots emit. The preset names every other scale a reading can need — sizes,
 * weights, shadows and radii with a DEFAULT, colours.
 */
export const PROBE_THEME_CSS = `@fluid { min: 20rem; max: 80rem; }
@fluid card { min: 20rem; max: 60rem; }
`;

/**
 * The arbitrary values every root is probed with, besides the engine's own
 * family probes: each spelling of an arbitrary value a family reads, and a
 * reading can be told apart by. None carries a `/modifier`, which changes what
 * a value emits (an alpha slot beside a shadow), not what it is claimed by: a
 * reader that wants one asks for it ({@link ProbeOptions}).
 */
const ARBITRARY_SHAPES = [
	"[3px]",
	"[50%]",
	"[1.5]",
	"[45deg]",
	"[red]",
	"[#fff]",
	"[rgb(0_0_0)]",
	"[var(--x)]",
	"(--x)",
	"[color:var(--x)]",
	"(color:--x)",
	"[length:var(--x)]",
	"(length:--x)",
	"[number:2]",
	"[percentage:50%]",
	"[url(/a.png)]",
	"[image:url(/a.png)]",
	"[linear-gradient(red,blue)]",
	"[family-name:Inter]",
	"['Inter',_serif]",
	"[0_1px_2px_red]",
	"[circle_at_top]",
	"[50%_30%]",
	"[to_bottom]",
	"[auto]",
];

/** What a root with a modifier and no value is probed with: an alpha, an interpolation, a name. */
const SLASH_SHAPES = ["/20", "/oklab", "/main"];

/** The alpha every class of the surface is read at too, with {@link ProbeOptions.alphas}. */
const PROBE_ALPHA = "/50";

/** What a reader probes besides the bare root, the family probes and the arbitrary shapes. */
export interface ProbeOptions {
	/**
	 * A root's `/modifier` forms with no value (`shadow/20`, `@container/main`),
	 * on the roots that take one (`acceptsBareModifier`, vocabulary/roots.ts).
	 */
	readonly slashes?: boolean;
	/** The `-physical-` infix under each family probe, which writes properties no logical class does. */
	readonly physical?: boolean;
	/**
	 * Every class at an alpha too: a shadow size's `/20` writes its family's
	 * alpha slot, which only the colour that multiplies by it reads.
	 */
	readonly alphas?: boolean;
	/** Every class's `-` spelling too, whether or not its root negates. */
	readonly signed?: boolean;
}

/**
 * The classes `root` is probed by: the bare root, then the root under each
 * family probe and each arbitrary shape, then what `options` adds of a root's.
 */
export function rootProbes(root: string, options: ProbeOptions = {}): string[] {
	const values: string[] = [BARE_VALUE, ...FAMILY_PROBE_VALUES, ...ARBITRARY_SHAPES];
	if (options.physical === true) values.push(...FAMILY_PROBE_VALUES.map((v) => `physical-${v}`));
	const probes = values.map((value) => joinRoot(root, value));
	if (options.slashes === true && acceptsBareModifier(root)) {
		probes.push(...SLASH_SHAPES.map((shape) => `${root}${shape}`));
	}
	return probes;
}

/**
 * Every class the built-ins are probed on under `theme`, once each: every
 * built-in class the theme enumerates, then every registered root's
 * {@link rootProbes}, then each at an alpha and signed as `options` asks.
 */
export function probeSurface(theme: ResolvedTheme, options: ProbeOptions = {}): string[] {
	const names = new Set(
		enumerateClassNames(theme)
			.classes.filter((entry) => entry.kind !== "custom")
			.map((entry) => entry.name),
	);
	for (const root of PREFIX_DISPATCH.keys()) {
		for (const name of rootProbes(root, options)) names.add(name);
	}
	if (options.alphas === true) for (const name of [...names]) names.add(`${name}${PROBE_ALPHA}`);
	if (options.signed === true) for (const name of [...names]) names.add(`-${name}`);
	return [...names];
}

/** How {@link declarationsOf} reads a class's output. */
export interface DeclarationsRead {
	/** Whether the nested blocks' declarations count, after the top level's, depth first. */
	readonly nested: boolean;
}

/**
 * The declarations `name` emits under `theme`, in emission order, the engine's
 * own answer: the top level's, and with `nested` every nested block's after
 * them. Null when the name resolves to nothing.
 */
export function declarationsOf(
	theme: ResolvedTheme,
	name: string,
	{ nested }: DeclarationsRead,
): CSSDeclaration[] | null {
	const result = resolveUtility(parseUtility(name), theme, DISCARD);
	if (result === null) return null;
	if (!nested) return [...result.declarations];
	const out: CSSDeclaration[] = [];
	const visit = (tree: DeclarationTree) => {
		out.push(...tree.declarations);
		for (const block of tree.nested) visit(block);
	};
	visit(result);
	return out;
}
