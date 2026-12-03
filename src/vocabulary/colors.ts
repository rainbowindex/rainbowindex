/**
 * Whether a class value is a colour — the question `ri()` has to answer to tell
 * `text-lg` from `text-white`, and that the colour resolvers ask of the same
 * value. Both read the answer here, so a class the engine compiles to a colour
 * is the class `ri()` claims a colour property for.
 *
 * Part of the vocabulary: browser-safe, importing nothing but the vocabulary
 * and the leaves under it (css/keywords.ts, css/names.ts, css/calls.ts and the
 * character codes of `src/chars.ts`), because `ri()` ships to the browser and
 * runs every predicate here.
 */

import { CSS_WHITESPACE_CLASS, cssWords, isLetterCode } from "../chars.js";
import { COLOR_FUNCTIONS, keyword } from "../css/keywords.js";
import { CSS_NAME_RE } from "../css/names.js";
import { isCallTo } from "../css/calls.js";
import type { ArbitraryParts } from "./arbitrary.js";
import { beforeModifier } from "./grammar.js";

/** A palette stop's grammar: see {@link COLOR_STOP_RE}. */
const COLOR_STOP_SRC = String.raw`[1-9]\d{0,2}`;

/**
 * A palette stop: an integer from 1 to 999, written without a leading zero —
 * the names a generative colour writes a variable for. The colour resolver
 * (utilities/color.ts) reads a stop by it and `ri()` reads a shade by it, so a
 * class one of them calls a colour is one the other does too: the resolver read
 * stops with a bare `Number()`, so `bg-red-5e2` and `border-red-0500` compiled to
 * `--color-red-500` while `ri()` read them as no colour at all.
 */
const COLOR_STOP_RE = new RegExp(`^${COLOR_STOP_SRC}$`);

/**
 * A colour name read as a palette name and one of its stops — `red-500` is
 * `red` at 500, `deep-blue-50` is `deep-blue` at 50 — or null. The stop is
 * {@link COLOR_STOP_RE}'s, so a name a class refuses (`grey-0450`, `grey-1000`)
 * is no stop, and the palette name is a CSS name — `CSS_NAME_RE`, what `@color`
 * admits — so `café-500` reads as a colour the way `red-500` does.
 *
 * The one cut of `<name>-<stop>`: the class grammar, the theme's token lookup
 * (theme/colors.ts, `colorToken`), the usage scan and an `@color` stop
 * reference all read a stop by it. Split off the whole name, so
 * `card-2x-100` is `card-2x` at 100. Which reading a name has, an explicit
 * `red-500` or stop 500 of `red`, is the theme's to say.
 */
export function splitColorStop(name: string): [palette: string, stop: number] | null {
	const dash = name.lastIndexOf("-");
	if (dash <= 0) return null;
	const palette = name.slice(0, dash);
	const stop = name.slice(dash + 1);
	return COLOR_STOP_RE.test(stop) && CSS_NAME_RE.test(palette) ? [palette, Number(stop)] : null;
}

/**
 * The stops each palette name in `names` reads, ascending: `red-500` and
 * `red-50` are `red` at 50 and 500. What a set of colour names read asks of the
 * ramps — the one set the usage scan keeps (theme/token-refs.ts), split where
 * a writer needs it per ramp.
 */
export function stopsByRamp(names: Iterable<string>): Map<string, number[]> {
	const stops = new Map<string, number[]>();
	for (const name of names) {
		const stop = splitColorStop(name);
		if (stop === null) continue;
		const read = stops.get(stop[0]);
		if (read === undefined) stops.set(stop[0], [stop[1]]);
		else if (!read.includes(stop[1])) read.push(stop[1]);
	}
	for (const read of stops.values()) read.sort((a, b) => a - b);
	return stops;
}

/**
 * An arbitrary value that starts like a color: a hex, or a color function. It
 * must START that way — `0_0_2px_#fff` is a shadow with a color in it, not a
 * color — and Tailwind anchors its test the same way.
 */
//
// The function names are {@link COLOR_FUNCTIONS}, the one list of them, so a
// function the shadow grammar and `@color` know is one this reads too. Every
// alternative is anchored to its `(`, so `color` cannot shadow `color-mix`
// whatever the list's order.
const RE_COLOR_START = new RegExp(
	String.raw`^(?:#|(?:${[...COLOR_FUNCTIONS].join("|")})${CSS_WHITESPACE_CLASS}*\()`,
	"i",
);

/**
 * Every color CSS lets you write as a bare word: the 148 named colors, the
 * system colors, `currentcolor` and `transparent`. Recorded from Tailwind
 * 4.3.3's own set, so the two layers and Tailwind agree name for name.
 *
 * Carried here deliberately, and it is the one table in this module that exists
 * for its size rather than its shape. Without it a bare name would be the one
 * color spelling no predicate recognizes, so `shadow-[red]` would compile to
 * `--ri-shadow: red` and `text-[red]` to `font-size: red` — invalid CSS in both
 * cases, and a class that silently does nothing. Its size in the browser entry
 * is the price of `text-[red]` meaning what it says.
 *
 * Written as one space-separated string, not 169 quoted elements: the same data
 * with a fifth of the punctuation, split once at module init.
 */
export const CSS_NAMED_COLORS: ReadonlySet<string> = new Set(
	cssWords(`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
	blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk
	crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki
	darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
	darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
	dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
	gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
	lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
	lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
	lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen
	magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen
	mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream
	mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
	palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
	powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
	seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen
	steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
	yellowgreen accentcolor accentcolortext activetext buttonborder buttonface buttontext
	canvas canvastext field fieldtext graytext highlight highlighttext linktext mark marktext
	selecteditem selecteditemtext visitedtext currentcolor transparent`),
);

/** `lightgoldenrodyellow`, the longest name in CSS_NAMED_COLORS. */
const NAMED_COLOR_MAX_LENGTH = 20;

/**
 * Whether a value reads as a color and nothing else: a hex, a color function,
 * or one of CSS's color names.
 *
 * A function or a hex has to come FIRST in the value, and a name has to be the
 * WHOLE of it. `0_0_2px_#fff` is a shadow that has a color in it, and `red_1px`
 * is not a color at all; Tailwind 4.3.3 draws the line in the same two places.
 *
 * The gates in front of the name lookup are there because this runs per `ri()`
 * token: a value that is too long to be a name, or does not start with a
 * letter, cannot be one, and those cover almost everything a class writes.
 */
function readsAsColor(value: string): boolean {
	if (RE_COLOR_START.test(value)) return true;
	if (value.length > NAMED_COLOR_MAX_LENGTH) return false;
	// Digits, `#`, `-`, `.` and `(` are no letter, and open no name.
	if (!isLetterCode(value.charCodeAt(0))) return false;
	return CSS_NAMED_COLORS.has(keyword(value));
}

/**
 * Special color names → CSS values. Single source for the engine resolver
 * (utilities/color.ts emits these values) and the merge classifier
 * (isColorValue matches the names) — a name added here is recognized by both
 * sides, so conflict groups always match emitted CSS. Null prototype + frozen.
 */
export const SPECIAL_COLORS: Readonly<Record<string, string>> = Object.freeze(
	Object.assign(Object.create(null), {
		transparent: "transparent",
		current: "currentColor",
		inherit: "inherit",
		black: "oklch(0 0 0)",
		white: "oklch(1 0 0)",
		paper: "var(--color-paper)",
		ink: "var(--color-ink)",
	}),
);

/**
 * What an arbitrary value reads as before its utility decides. It is the split
 * the utility parser makes — a type hint, then the value, with the `(--x)`
 * shorthand rewritten to `var(--x)` — reduced to the one question every
 * dual-mode family asks:
 *
 * - `"color"`: hinted `color` (`[color:…]`, `(color:--x)`), or unhinted and
 *   reading as a color (a hex, a color function, a CSS color name);
 * - `"var"`: an unhinted custom property, `[var(--x)]` or `(--x)`. Only its
 *   utility can say what that is;
 * - `"other"`: hinted as any other type (`[length:…]`, `(length:--x)`), or
 *   unhinted and shaped like no color (`[3px]`, `[calc(…)]`).
 */
export type ArbitraryValueKind = "color" | "var" | "other";

/** Null for a named value (`red-500`, `2`): `parts` is the class value's split, which leaves the `/modifier` aside. */
export function arbitraryValueKind(parts: ArbitraryParts | null): ArbitraryValueKind | null {
	if (parts === null) return null;
	if (parts.hint !== null) return parts.hint === "color" ? "color" : "other";
	if (isCallTo(parts.written, "var")) return "var";
	return readsAsColor(parts.written) ? "color" : "other";
}

/**
 * Whether a class value is a colour: an arbitrary one hinted or read as one
 * ({@link arbitraryValueKind} of `parts`, the value's split), else a named one
 * — a special colour, a palette name and stop, or a colour the theme names
 * (`colorNames`). The theme is asked last, and only for a name its shape does
 * not already decide, so asking it is how a reader learns the answer depended
 * on the theme (merge/published.ts, RI-2004).
 */
export function isColorValue(
	value: string,
	parts: ArbitraryParts | null,
	colorNames?: ReadonlySet<string>,
): boolean {
	// An arbitrary value is a color when hinted as one, or when it reads as one
	// unhinted — which is what the generators test.
	const kind = arbitraryValueKind(parts);
	if (kind !== null) return kind === "color";
	// A named value's `/modifier` comes off with the same bracket-aware split the
	// arbitrary spelling and the engine use, so `red-500/50` is the `red-500` both
	// layers resolve.
	const baseValue = beforeModifier(value);
	if (SPECIAL_COLORS[baseValue] !== undefined) return true;
	// Color shade: e.g., "red-500", "blue-50", "deep-blue-500"
	if (splitColorStop(baseValue) !== null) return true;
	// Theme color names registered at compile time — covers flat custom colors
	// (@color { accent: … }) whose bare form matches no shade/special pattern.
	return colorNames?.has(baseValue) === true;
}
