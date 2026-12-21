/**
 * Typography utilities — leading, tracking, alignment, wrapping, transforms,
 * decoration, lists, line clamps, the generated `content` property, and a
 * font's style, smoothing, numeric variants and stretch keywords. The readings
 * of `text-fluid-*` (text-size.ts), and of `font-*` and a numeric
 * `font-stretch-*` (font.ts), are their modules'; their rows are registered
 * here. The `content-*` alignment keywords are layout's (`align-content`).
 */

import { multi, type UtilityResult } from "./result.js";
import { optionalSlots, writeSlot } from "./slots.js";
import type { Ladder } from "./ladder.js";
import { FONT_STRETCH, resolveFont } from "./font.js";
import { resolveTextFluid } from "./text-size.js";
import { type Family, ladderRows } from "./roots/types.js";
import { staticTable } from "./static-table.js";
import { CLAMP_SAMPLES, sampled } from "./samples.js";

// ---------------------------------------------------------------------------
// Static utilities
// ---------------------------------------------------------------------------

/**
 * The axes of `font-variant-numeric` a class sets, each a slot of its own, and
 * the classes that set it — each class writes its own name. Two classes of one
 * axis replace each other (`lining-nums oldstyle-nums`), two of different axes
 * compose (`ordinal tabular-nums`).
 */
const NUMERIC_AXES: Readonly<Record<string, readonly string[]>> = {
	"--ri-ordinal": ["ordinal"],
	"--ri-slashed-zero": ["slashed-zero"],
	"--ri-numeric-figure": ["lining-nums", "oldstyle-nums"],
	"--ri-numeric-spacing": ["proportional-nums", "tabular-nums"],
	"--ri-numeric-fraction": ["diagonal-fractions", "stacked-fractions"],
};

/** `font-variant-numeric`, one slot per axis a class can set. */
const FONT_VARIANT_NUMERIC = optionalSlots("font-variant-numeric", Object.keys(NUMERIC_AXES));

/** Every font-variant-numeric class, writing its axis's slot. */
const FONT_VARIANT_NUMERIC_STATICS: Readonly<Record<string, UtilityResult>> = Object.fromEntries(
	Object.entries(NUMERIC_AXES).flatMap(([slot, names]) =>
		names.map((name) => [name, writeSlot(FONT_VARIANT_NUMERIC, slot, name)]),
	),
);

/** `line-clamp-none`: undoes the box a count sets up, rather than setting a count. */
const LINE_CLAMP_NONE = multi(
	["overflow", "visible"],
	["display", "block"],
	["-webkit-box-orient", "horizontal"],
	["-webkit-line-clamp", "unset"],
);

const TYPOGRAPHY_STATICS = staticTable(
	[
		{
			root: "text",
			property: "text-align",
			values: ["left", "center", "right", "justify", "start", "end"],
		},
		{ root: "text", property: "text-wrap", values: ["wrap", "nowrap", "balance", "pretty"] },
		{ root: "", property: "text-transform", values: ["uppercase", "lowercase", "capitalize"] },
		{ root: "normal", property: "text-transform", values: { case: "none" } },
		{ root: "text", property: "text-overflow", values: ["clip", "ellipsis"] },
		{ root: "hyphens", property: "hyphens", values: ["none", "manual", "auto"] },
		{ root: "wrap", property: "overflow-wrap", values: ["normal", "break-word", "anywhere"] },
		{ root: "normal", property: "font-variant-numeric", values: { nums: "normal" } },
		{
			root: "font-stretch",
			property: "font-stretch",
			values: [
				"normal",
				"ultra-condensed",
				"extra-condensed",
				"condensed",
				"semi-condensed",
				"semi-expanded",
				"expanded",
				"extra-expanded",
				"ultra-expanded",
			],
		},
		{ root: "list-image", property: "list-style-image", values: ["none"] },
		{
			root: "",
			property: "text-decoration-line",
			values: {
				underline: "underline",
				overline: "overline",
				"line-through": "line-through",
				"no-underline": "none",
			},
		},
		{
			root: "decoration",
			property: "text-decoration-style",
			values: ["solid", "dashed", "dotted", "double", "wavy"],
		},
		{ root: "decoration", property: "text-decoration-thickness", values: ["auto", "from-font"] },
		{
			root: "whitespace",
			property: "white-space",
			values: ["normal", "nowrap", "pre", "pre-line", "pre-wrap", "break-spaces"],
		},
		{ root: "break", property: "overflow-wrap", values: { words: "break-word" } },
		{ root: "break", property: "word-break", values: { all: "break-all", keep: "keep-all" } },
		{ root: "", property: "font-style", values: { italic: "italic", "not-italic": "normal" } },
		{
			root: "align",
			property: "vertical-align",
			values: ["baseline", "top", "middle", "bottom", "text-top", "text-bottom", "sub", "super"],
		},
		{ root: "list", property: "list-style-type", values: ["none", "disc", "decimal"] },
		{ root: "list", property: "list-style-position", values: ["inside", "outside"] },
		{ root: "content", property: "content", values: ["none"] },
	],
	{
		"line-clamp-none": LINE_CLAMP_NONE,
		truncate: multi(
			["overflow", "hidden"],
			["text-overflow", "ellipsis"],
			["white-space", "nowrap"],
		),
		// Font variant numeric — all combine via the composed slot vars
		...FONT_VARIANT_NUMERIC_STATICS,
		// Word break. `break-normal` resets overflow-wrap too: the preflight gives
		// the body `overflow-wrap: break-word`, which inherits, so resetting
		// word-break alone never restored normal wrapping nor undid a `break-words`
		// on an ancestor.
		"break-normal": multi(["overflow-wrap", "normal"], ["word-break", "normal"]),
		antialiased: multi(
			["-webkit-font-smoothing", "antialiased"],
			["-moz-osx-font-smoothing", "grayscale"],
		),
		"subpixel-antialiased": multi(
			["-webkit-font-smoothing", "auto"],
			["-moz-osx-font-smoothing", "auto"],
		),
	},
);

// ---------------------------------------------------------------------------
// Ladders
// ---------------------------------------------------------------------------

const TYPOGRAPHY_LADDERS = {
	// A bare number is a spacing multiple, as it is everywhere else on the scale:
	// `leading-6` and `text-sm/6` both mean 6 × the spacing base. It is offered
	// the integers: a `leading-px` is a rule, but not one worth a completion.
	leading: { property: "line-height", scale: "leading", spacing: true, kinds: ["leading", "int"] },
	tracking: { property: "letter-spacing", scale: "tracking", negate: "calc" },
	indent: { property: "text-indent", spacing: true, negate: "calc" },
	tab: { property: "tab-size", int: "" },
	align: { property: "vertical-align" },
	content: { property: "content" },
	list: { property: "list-style-type" },
	"list-image": { property: "list-style-image" },
	"font-features": { property: "font-feature-settings" },
	"underline-offset": {
		property: "text-underline-offset",
		keywords: { auto: "auto" },
		int: "px",
		negate: "calc",
	},
} as const satisfies Record<string, Ladder>;

/**
 * `decoration-{n}`: the thickness half of a root it shares with the colour. An
 * arbitrary thickness is a length, a percentage or a bare number; every other
 * value, a custom property included, is the colour's, as the root's row says
 * (roots/contested.ts).
 */
export const DECORATION_THICKNESS: Ladder = { property: "text-decoration-thickness", int: "px" };

/** The four declarations a line clamp writes, for a count or for `none`. */
function lineClamp(clamp: string): UtilityResult {
	return multi(
		["overflow", "hidden"],
		["display", "-webkit-box"],
		["-webkit-box-orient", "vertical"],
		["-webkit-line-clamp", clamp],
	);
}

/** A clamp's line count, `line-clamp-{n}` or `line-clamp-[v]`: an integer, or a
 *  bracket. The counts are offered as samples and the number template. */
const LINE_CLAMP: Ladder = { property: lineClamp, int: "", ...sampled(CLAMP_SAMPLES) };

/**
 * The typography roots and statics. `text` and `decoration`, which share their
 * names with a colour, are in the contested section (roots/contested.ts).
 */
export const TYPOGRAPHY: Family = {
	rows: [
		{ roots: ["text-fluid"], resolvers: [resolveTextFluid], kinds: ["text-size"] },
		// Every number from 1 to 1000 is a weight.
		{ roots: ["font"], resolvers: [resolveFont], kinds: ["font-slot", "weight"] },
		...ladderRows({
			"font-stretch": FONT_STRETCH,
			"line-clamp": LINE_CLAMP,
			...TYPOGRAPHY_LADDERS,
		}),
	],
	statics: TYPOGRAPHY_STATICS,
	support: [{ id: "font-variant-numeric", registrations: FONT_VARIANT_NUMERIC.slots }],
};
