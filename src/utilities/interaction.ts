/**
 * What an element does under a person and a page: cursor, pointer events,
 * selection, touch, resize, appearance, scroll and snap, scrollbars and their
 * colours, colour scheme, the placeholder's colour, page breaks, containment,
 * backface visibility and `will-change`.
 */

import type { ColorTarget } from "./color.js";
import { fallbackSlots, writeSlot } from "./slots.js";
import { staticTable } from "./static-table.js";
import { colorReading, type Family, type RootRow } from "./roots/types.js";

const BREAK_VALUES = ["auto", "avoid", "all", "avoid-page", "page", "left", "right", "column"];
const BREAK_INSIDE_VALUES = ["auto", "avoid", "avoid-page", "avoid-column"];

const INTERACTION_STATICS = staticTable([
	{
		root: "cursor",
		property: "cursor",
		values: [
			"auto",
			"default",
			"pointer",
			"wait",
			"text",
			"move",
			"help",
			"not-allowed",
			"none",
			"grab",
			"grabbing",
			"crosshair",
			"context-menu",
			"cell",
			"vertical-text",
			"alias",
			"copy",
			"no-drop",
			"progress",
			"all-scroll",
			"col-resize",
			"row-resize",
			"n-resize",
			"e-resize",
			"s-resize",
			"w-resize",
			"ne-resize",
			"nw-resize",
			"se-resize",
			"sw-resize",
			"ew-resize",
			"ns-resize",
			"nesw-resize",
			"nwse-resize",
			"zoom-in",
			"zoom-out",
		],
	},
	{ root: "pointer-events", property: "pointer-events", values: ["none", "auto"] },
	{ root: "select", property: "user-select", values: ["none", "text", "all", "auto"] },
	{
		root: "touch",
		property: "touch-action",
		values: [
			"auto",
			"none",
			"manipulation",
			"pan-x",
			"pan-left",
			"pan-right",
			"pan-y",
			"pan-up",
			"pan-down",
			"pinch-zoom",
		],
	},
	{ root: "accent", property: "accent-color", values: ["auto"] },
	{ root: "break-before", property: "break-before", values: BREAK_VALUES },
	{ root: "break-after", property: "break-after", values: BREAK_VALUES },
	{ root: "break-inside", property: "break-inside", values: BREAK_INSIDE_VALUES },
	{ root: "forced-color-adjust", property: "forced-color-adjust", values: ["auto", "none"] },
	{
		root: "scheme",
		property: "color-scheme",
		values: {
			normal: "normal",
			dark: "dark",
			light: "light",
			"light-dark": "light dark",
			"only-dark": "only dark",
			"only-light": "only light",
		},
	},
	{ root: "backface", property: "backface-visibility", values: ["hidden", "visible"] },
	{
		root: "snap",
		property: "scroll-snap-type",
		values: {
			none: "none",
			x: "x var(--ri-snap-strictness, proximity)",
			y: "y var(--ri-snap-strictness, proximity)",
			both: "both var(--ri-snap-strictness, proximity)",
		},
	},
	{ root: "snap", property: "--ri-snap-strictness", values: ["mandatory", "proximity"] },
	{
		root: "snap",
		property: "scroll-snap-align",
		values: { "align-none": "none", start: "start", center: "center", end: "end" },
	},
	{ root: "snap", property: "scroll-snap-stop", values: ["normal", "always"] },
	{
		root: "contain",
		property: "contain",
		values: ["none", "content", "strict", "size", "inline-size", "layout", "paint", "style"],
	},
	{ root: "scroll", property: "scroll-behavior", values: ["auto", "smooth"] },
	{ root: "scrollbar", property: "scrollbar-width", values: ["auto", "thin", "none"] },
	{
		root: "scrollbar-gutter",
		property: "scrollbar-gutter",
		values: { auto: "auto", stable: "stable", both: "stable both-edges" },
	},
	{
		root: "resize",
		property: "resize",
		values: { none: "none", x: "horizontal", y: "vertical", "": "both" },
	},
	{ root: "appearance", property: "appearance", values: ["none", "auto"] },
	{
		root: "will-change",
		property: "will-change",
		values: {
			auto: "auto",
			scroll: "scroll-position",
			contents: "contents",
			transform: "transform",
		},
	},
]);

/** The `scrollbar-color` both slots feed. Fallbacks keep the declaration valid
 *  when only one slot is set; both must be colors — `auto` is invalid in the
 *  two-value form. */
const SCROLLBAR_COLOR = fallbackSlots("scrollbar-color", [
	["--ri-scrollbar-thumb", "currentColor"],
	["--ri-scrollbar-track", "transparent"],
]);

/**
 * `scrollbar-thumb-*` / `scrollbar-track-*`, each its row's colour, bound to its
 * slot: composable scrollbar-color. Each sets its slot var and the shared
 * shorthand. Both are colour-only families: they have no value of their own,
 * so a hint for another type is no colour, and `scrollbar-thumb-[length:var(--x)]`
 * sets nothing.
 */
const scrollbarPart = (slot: string): ColorTarget => ({
	property: (color) => writeSlot(SCROLLBAR_COLOR, slot, color),
	own: "none",
});

const SCROLLBAR_COLORS: Readonly<Record<string, ColorTarget>> = Object.freeze({
	"scrollbar-thumb": scrollbarPart("--ri-scrollbar-thumb"),
	"scrollbar-track": scrollbarPart("--ri-scrollbar-track"),
});

/** The interaction roots and statics. */
export const INTERACTION: Family = {
	rows: [
		// A scrollbar part is a colour, written to its slot.
		...Object.entries(SCROLLBAR_COLORS).map(
			([root, color]): RootRow => ({ roots: [root], resolvers: [colorReading(color)] }),
		),
		// The input's placeholder text, not the input's own (color.ts, `colorInto`).
		{
			roots: ["placeholder"],
			resolvers: [colorReading({ property: "color", own: "none", under: "&::placeholder" })],
		},
	],
	statics: INTERACTION_STATICS,
};
