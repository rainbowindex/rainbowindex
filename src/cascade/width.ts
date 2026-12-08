/**
 * Width variants — the responsive breakpoints (`md`), the width ranges
 * (`min-[600px]`, `max-lg`) and the container queries (`@md`, `@sidebar/lg`).
 *
 * Parsed once, here, for both of the things a width decides: the at-rule the
 * variant emits, and the place its rule takes in the cascade, which has to
 * order `min-[600px]` before `md` and `max-xl` before `max-lg` by the length
 * itself, not by the class name — so the condition carries the length in
 * pixels as well as the text the at-rule writes.
 */

import { CSS_CUSTOM_IDENT_RE } from "../css/names.js";
import { readDimension } from "../css/numbers.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { wordList } from "../text.js";
import { isBracketed } from "../vocabulary/grammar.js";
import { widthOrder } from "./ordering.js";
import { atRuleWrapper, type ResolvedVariant } from "./wrappers.js";

/** The units a width variant's length takes: the ones a viewport or a container is measured in. */
const WIDTH_UNITS: ReadonlySet<string> = new Set(
	wordList(["px em rem ch vw vh svw svh dvw dvh cqw cqh"]),
);

/** The px one unit is in a media or container query: em and rem are 16px there. */
const PX_PER_UNIT: Readonly<Record<string, number>> = { px: 1, em: 16, rem: 16 };

/** A length a width variant tests: the text, and its pixels where it has a fixed px value. */
type WidthLength = Pick<WidthCondition, "length" | "px">;

/**
 * `text` as a width variant's length, or null when it is not a plain CSS
 * length — the injection guard: the length is interpolated into an at-rule
 * unescaped, so text that is not one resolves to nothing at all rather than to
 * a query it could break out of.
 */
function cssLength(text: string): WidthLength | null {
	const length = readDimension(text, WIDTH_UNITS);
	// No width is negative, so a query on one matches nothing.
	if (length === null || length.value < 0) return null;
	const perUnit = PX_PER_UNIT[length.unit];
	return { length: text, px: perUnit === undefined ? null : length.value * perUnit };
}

/** The length a breakpoint name stands for, or null when the name is not one. */
function breakpointLength(name: string, theme: ResolvedTheme): WidthLength | null {
	return Object.hasOwn(theme.breakpoints, name) ? cssLength(theme.breakpoints[name]) : null;
}

/**
 * The two range prefixes: the test each writes, and the form editor
 * completions list it as (variants/listing.ts).
 */
export const WIDTH_RANGES = [
	{ prefix: "min-", test: ">=", pattern: "min-[length] → @media (width >= …)" },
	{ prefix: "max-", test: "<", pattern: "max-[length] → @media (width < …)" },
] as const;

/**
 * The width a size names, read the one way a viewport and a container size
 * share: a breakpoint name (`md`), which tests from its length up, or a
 * `min-`/`max-` range, whose prefix decides the test and whose rest the length —
 * a breakpoint name, or a bracketed length where `bracket` allows one. Null when
 * `size` is neither, or names a length that is not one.
 */
function sizeCondition(
	size: string,
	theme: ResolvedTheme,
	bracket: boolean,
): Pick<WidthCondition, "test" | "length" | "px"> | null {
	const breakpoint = breakpointLength(size, theme);
	if (breakpoint !== null) return { test: "min-width", ...breakpoint };
	const range = WIDTH_RANGES.find(({ prefix }) => size.startsWith(prefix));
	if (range === undefined) return null;
	const rest = size.slice(range.prefix.length);
	const length =
		bracket && isBracketed(rest) ? cssLength(rest.slice(1, -1)) : breakpointLength(rest, theme);
	return length === null ? null : { test: range.test, ...length };
}

/** The width a responsive or container variant tests. */
export interface WidthCondition {
	/** `null` for a viewport `@media` query; otherwise the container name, `""` when unnamed. */
	readonly container: string | null;
	/**
	 * `min-width` is the bare breakpoint's spelling (`md`, `@md`); `>=` and `<`
	 * are the range forms (`min-md`, `max-[40rem]`, `@max-md`). The first two
	 * both match from the length up, the last one below it.
	 */
	readonly test: "min-width" | ">=" | "<";
	/** A CSS length `cssLength` accepted, as written. */
	readonly length: string;
	/** `length` in pixels, or null for a unit with no fixed px value (`50vw`, `30ch`). */
	readonly px: number | null;
}

/**
 * Parse a variant as a width condition, or null when it is not one.
 *
 * A `min-`/`max-` name that is not a breakpoint is not a width condition and
 * returns null rather than claiming the prefix: `@custom max-touch { … }` is a
 * legal custom variant.
 *
 * Container sizes are breakpoint names only, never brackets: an arbitrary
 * container size is spelled `[@container(min-width:600px)]`, which
 * docs/class-syntax.md states, and accepting `@[600px]:` would contradict it
 * silently.
 */
function parseWidthCondition(variant: string, theme: ResolvedTheme): WidthCondition | null {
	const viewport = sizeCondition(variant, theme, true);
	if (viewport !== null) return { container: null, ...viewport };
	if (!variant.startsWith("@")) return null;
	const rest = variant.slice(1);
	const slashIdx = rest.indexOf("/");
	// A container name lands in the at-rule unescaped, so it is an ident or
	// this is not a container query at all.
	const named = slashIdx !== -1 && CSS_CUSTOM_IDENT_RE.test(rest.slice(0, slashIdx));
	if (slashIdx !== -1 && !named) return null;
	const container = named ? rest.slice(0, slashIdx) : "";
	const size = sizeCondition(slashIdx === -1 ? rest : rest.slice(slashIdx + 1), theme, false);
	return size === null ? null : { container, ...size };
}

/** The at-rule a width condition emits. */
function widthConditionAtRule({ container, test, length }: WidthCondition): string {
	const condition = test === "min-width" ? `min-width: ${length}` : `width ${test} ${length}`;
	if (container === null) return `@media (${condition})`;
	return `@container ${container === "" ? "" : `${container} `}(${condition})`;
}

/** A width variant, resolved: its at-rule, and its length's place in the order. */
export function resolveWidthVariant(variant: string, theme: ResolvedTheme): ResolvedVariant | null {
	const width = parseWidthCondition(variant, theme);
	if (width === null) return null;
	return { wrapper: atRuleWrapper(widthConditionAtRule(width)), order: widthOrder(width) };
}
