/**
 * Layout utilities — display, flex, grid, box alignment, position, overflow,
 * visibility, z-index, aspect-ratio, columns, object-fit and border spacing.
 * The `content-*` keywords here are `align-content`; `content-none` and
 * `content-[…]`, the generated `content` property, are typography's.
 */

import { RATIO_RE } from "../vocabulary/value-types.js";
import { BARE_VALUE } from "./build.js";
import { multi } from "./result.js";
import { axes, fallbackSlots } from "./slots.js";
import { counts, sampled } from "./samples.js";
import type { Ladder } from "./ladder.js";
import { CONTAINER_WIDTHS } from "./sizing.js";
import { staticTable } from "./static-table.js";
import { type Family, ladderRows } from "./roots/types.js";
import { POSITIONS } from "./values.js";

// ---------------------------------------------------------------------------
// Static utilities
// ---------------------------------------------------------------------------

/** The `align-*` / `justify-*` / `place-*` keywords a box-alignment family
 *  takes, and the value each writes. */
const FLEX_START_END = {
	start: "flex-start",
	end: "flex-end",
	"end-safe": "safe flex-end",
	center: "center",
	"center-safe": "safe center",
};
const START_END = {
	start: "start",
	end: "end",
	"end-safe": "safe end",
	center: "center",
	"center-safe": "safe center",
};
const DISTRIBUTED = { between: "space-between", around: "space-around", evenly: "space-evenly" };

/** The layout keyword classes, then the few of several declarations. */
const LAYOUT_STATICS = staticTable(
	[
		{
			root: "",
			property: "display",
			values: {
				block: "block",
				"inline-block": "inline-block",
				inline: "inline",
				flex: "flex",
				"inline-flex": "inline-flex",
				grid: "grid",
				"inline-grid": "inline-grid",
				contents: "contents",
				hidden: "none",
				table: "table",
				"inline-table": "inline-table",
				"table-row": "table-row",
				"table-cell": "table-cell",
				"table-caption": "table-caption",
				"table-column": "table-column",
				"table-column-group": "table-column-group",
				"table-footer-group": "table-footer-group",
				"table-header-group": "table-header-group",
				"table-row-group": "table-row-group",
				"flow-root": "flow-root",
				"list-item": "list-item",
			},
		},
		{
			root: "",
			property: "position",
			values: ["static", "relative", "absolute", "fixed", "sticky"],
		},
		{
			root: "flex",
			property: "flex-direction",
			values: {
				row: "row",
				"row-reverse": "row-reverse",
				col: "column",
				"col-reverse": "column-reverse",
			},
		},
		{ root: "flex", property: "flex-wrap", values: ["wrap", "wrap-reverse", "nowrap"] },
		// flex-1 is dynamic (flex-<number> → flex: 1); auto/initial/none stay static.
		{ root: "flex", property: "flex", values: { auto: "auto", initial: "0 auto", none: "none" } },
		{
			root: "items",
			property: "align-items",
			values: {
				...FLEX_START_END,
				baseline: "baseline",
				"baseline-last": "last baseline",
				stretch: "stretch",
			},
		},
		{
			root: "justify",
			property: "justify-content",
			values: {
				normal: "normal",
				...FLEX_START_END,
				...DISTRIBUTED,
				stretch: "stretch",
				baseline: "baseline",
			},
		},
		{
			root: "justify-items",
			property: "justify-items",
			values: { normal: "normal", ...START_END, stretch: "stretch" },
		},
		{
			root: "content",
			property: "align-content",
			values: {
				normal: "normal",
				...FLEX_START_END,
				...DISTRIBUTED,
				baseline: "baseline",
				stretch: "stretch",
			},
		},
		{
			root: "self",
			property: "align-self",
			values: {
				auto: "auto",
				...FLEX_START_END,
				stretch: "stretch",
				baseline: "baseline",
				"baseline-last": "last baseline",
			},
		},
		{
			root: "justify-self",
			property: "justify-self",
			values: { auto: "auto", ...START_END, stretch: "stretch" },
		},
		{
			root: "place-content",
			property: "place-content",
			values: {
				normal: "normal",
				...START_END,
				...DISTRIBUTED,
				baseline: "baseline",
				stretch: "stretch",
			},
		},
		{
			root: "place-items",
			property: "place-items",
			values: { ...START_END, baseline: "baseline", stretch: "stretch" },
		},
		{
			root: "place-self",
			property: "place-self",
			values: { auto: "auto", ...START_END, stretch: "stretch" },
		},
		...["overflow", "overflow-x", "overflow-y"].map((root) => ({
			root,
			property: root,
			values: ["auto", "hidden", "clip", "visible", "scroll"],
		})),
		...[
			["overscroll", "overscroll-behavior"],
			["overscroll-x", "overscroll-behavior-x"],
			["overscroll-y", "overscroll-behavior-y"],
		].map(([root, property]) => ({ root, property, values: ["auto", "contain", "none"] })),
		{
			root: "",
			property: "visibility",
			values: { visible: "visible", invisible: "hidden", collapse: "collapse" },
		},
		// Border collapse (table layout)
		{
			root: "border",
			property: "border-collapse",
			values: { collapse: "collapse", separate: "separate" },
		},
		{ root: "", property: "isolation", values: ["isolate"] },
		{ root: "isolation", property: "isolation", values: ["auto"] },
		{
			root: "float",
			property: "float",
			values: {
				right: "right",
				left: "left",
				start: "inline-start",
				end: "inline-end",
				none: "none",
			},
		},
		{
			root: "clear",
			property: "clear",
			values: {
				"": "both",
				left: "left",
				right: "right",
				both: "both",
				start: "inline-start",
				end: "inline-end",
				none: "none",
			},
		},
		{
			root: "box",
			property: "box-sizing",
			values: { border: "border-box", content: "content-box" },
		},
		{ root: "table", property: "table-layout", values: ["auto", "fixed"] },
		{ root: "caption", property: "caption-side", values: ["top", "bottom"] },
		{ root: "field-sizing", property: "field-sizing", values: ["content", "fixed"] },
		{ root: "basis", property: "flex-basis", values: { auto: "auto", full: "100%" } },
		{
			root: "aspect",
			property: "aspect-ratio",
			values: { auto: "auto", square: "1 / 1", video: "16 / 9" },
		},
		{
			root: "object",
			property: "object-fit",
			values: ["contain", "cover", "fill", "none", "scale-down"],
		},
		// Object position (v4 corner naming: top/bottom precede left/right)
		{ root: "object", property: "object-position", values: POSITIONS },
		// Grid auto-flow, which no value reaches but these five.
		{
			root: "grid-flow",
			property: "grid-auto-flow",
			values: {
				row: "row",
				col: "column",
				dense: "dense",
				"row-dense": "row dense",
				"col-dense": "column dense",
			},
		},
	],
	{
		"box-decoration-clone": multi(
			["-webkit-box-decoration-break", "clone"],
			["box-decoration-break", "clone"],
		),
		"box-decoration-slice": multi(
			["-webkit-box-decoration-break", "slice"],
			["box-decoration-break", "slice"],
		),
		"sr-only": multi(
			["position", "absolute"],
			["width", "1px"],
			["height", "1px"],
			["padding", "0"],
			["margin", "-1px"],
			["overflow", "hidden"],
			["clip-path", "inset(50%)"],
			["white-space", "nowrap"],
			["border-width", "0"],
		),
		"not-sr-only": multi(
			["position", "static"],
			["width", "auto"],
			["height", "auto"],
			["padding", "0"],
			["margin", "0"],
			["overflow", "visible"],
			["clip-path", "none"],
			["white-space", "normal"],
			// border-width:0 isn't in the spec, but it makes not-sr-only cover every
			// property sr-only sets so `ri("sr-only not-sr-only")` fully reverts.
			["border-width", "0"],
		),
	},
);

// ---------------------------------------------------------------------------
// Ladders
// ---------------------------------------------------------------------------

/** A grid line (col/row start, end, or the line itself): `auto`, a number or an
 *  arbitrary value, each but `auto` negated by the class's sign. A start or an
 *  end is every integer, sampled by the lines a twelve-track grid has. */
const gridLine = (property: string, lines?: number): Ladder => ({
	property,
	keywords: { auto: "auto" },
	int: "",
	negate: "calc",
	...(lines === undefined ? {} : sampled(counts(lines))),
});

/** A grid template (`grid-cols-*`, `grid-rows-*`): `none`, `subgrid`, a count
 *  of equal tracks — at least one, as `repeat()` requires — or an arbitrary
 *  template. Every integer, sampled by the counts a grid has. */
const gridTemplate = (property: string): Ladder => ({
	property,
	keywords: { none: "none", subgrid: "subgrid" },
	int: (n) => (Number(n) === 0 ? null : `repeat(${n}, minmax(0, 1fr))`),
	...sampled(counts(12)),
});

/** A grid span (`col-span-*`, `row-span-*`): the whole track, or a count. */
const gridSpan = (property: string): Ladder => ({
	property,
	keywords: { full: "1 / -1" },
	int: (n) => `span ${n} / span ${n}`,
	arbitrary: (n) => `span ${n} / span ${n}`,
	...sampled(counts(12)),
});

/** Auto track sizes (shared by auto-cols and auto-rows). */
const autoTrack = (property: string): Ladder => ({
	property,
	keywords: { auto: "auto", min: "min-content", max: "max-content", fr: "minmax(0, 1fr)" },
});

/** The slots `border-spacing-x-*` and `border-spacing-y-*` write. */
const BORDER_SPACING_X = "--ri-border-spacing-x";
const BORDER_SPACING_Y = "--ri-border-spacing-y";

/** The composed `border-spacing` both axes feed. */
const BORDER_SPACING = fallbackSlots("border-spacing", [
	[BORDER_SPACING_X, "0"],
	[BORDER_SPACING_Y, "0"],
]);

const LAYOUT_LADDERS = {
	// Named tokens from @z take precedence, so a project can override `auto`.
	z: { property: "z-index", scale: "z", keywords: { auto: "auto" }, int: "", negate: "sign" },
	// The keywords are fixed positions, not numbers a sign could flip.
	order: {
		property: "order",
		keywords: { first: "-9999", last: "9999", none: "0" },
		int: "",
		negate: "sign",
	},
	"grid-cols": gridTemplate("grid-template-columns"),
	"grid-rows": gridTemplate("grid-template-rows"),
	col: gridLine("grid-column"),
	"col-start": gridLine("grid-column-start", 13),
	"col-end": gridLine("grid-column-end", 13),
	"col-span": gridSpan("grid-column"),
	row: gridLine("grid-row"),
	"row-start": gridLine("grid-row-start", 13),
	"row-end": gridLine("grid-row-end", 13),
	"row-span": gridSpan("grid-row"),
	"auto-cols": autoTrack("grid-auto-columns"),
	"auto-rows": autoTrack("grid-auto-rows"),
	columns: { property: "columns", keywords: { auto: "auto", ...CONTAINER_WIDTHS }, int: "" },
	object: { property: "object-position" },
	// `spacingLookup` owns the whole spacing grammar, `px` included, so
	// `basis-px` is a rule like every other step.
	basis: { property: "flex-basis", keywords: CONTAINER_WIDTHS, fraction: true, spacing: true },
	flex: { property: "flex", fraction: true, decimal: "" },
	// Bare is 1: the item grows or shrinks; a number is its factor.
	grow: { property: "flex-grow", keywords: { [BARE_VALUE]: "1" }, decimal: "" },
	shrink: { property: "flex-shrink", keywords: { [BARE_VALUE]: "1" }, decimal: "" },
	// border-spacing — composable x/y via --ri-border-spacing-{x,y}; the bare
	// root sets both axes.
	...axes(
		"border-spacing",
		BORDER_SPACING,
		{ x: { slot: BORDER_SPACING_X }, y: { slot: BORDER_SPACING_Y } },
		{ spacing: true },
	),
	// `aspect-16/9`, or an arbitrary ratio; the named ratios are statics. A ratio
	// has no negative: the root does not negate, so the dispatch refuses
	// `-aspect-16/9` before this reads it.
	aspect: {
		property: "aspect-ratio",
		read: (value) => {
			const ratio = RATIO_RE.exec(value);
			return ratio === null ? null : `${ratio[1]} / ${ratio[2]}`;
		},
	},
} as const satisfies Record<string, Ladder>;

/**
 * The layout roots and statics. A grid line or span is every integer, sampled
 * on its ladder by the counts a grid has.
 */
export const LAYOUT: Family = { rows: ladderRows(LAYOUT_LADDERS), statics: LAYOUT_STATICS };
