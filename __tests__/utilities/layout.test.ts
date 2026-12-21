/**
 * The layout family (utilities/layout.ts): display, position, flex and grid
 * placement, columns and aspect ratios, box and table models, alignment,
 * interactivity, scrolling and containment. Each row is a class and every
 * declaration it sets, read the way the compiler reads it.
 */

import { describe } from "vitest";
import { ANCHORS } from "../../src/utilities/anchors.js";
import { INTERACTION } from "../../src/utilities/interaction.js";
import { LAYOUT } from "../../src/utilities/layout.js";
import { spacing } from "../helpers/fixtures/emitted.js";
import { emits, everyStatic } from "../helpers/engine/emits.js";
import { withFixtures } from "../helpers/engine/theme.js";

describe("every static the family's table lists", () => {
	everyStatic({
		...LAYOUT.statics,
		...INTERACTION.statics,
		...ANCHORS.statics,
	});
});

describe("display and position", () => {
	emits([
		["flex", { display: "flex" }],
		["grid", { display: "grid" }],
		["hidden", { display: "none" }],
		["block", { display: "block" }],
		["inline-flex", { display: "inline-flex" }],
		["relative", { position: "relative" }],
		["absolute", { position: "absolute" }],
		["sticky", { position: "sticky" }],
	]);

	// sr-only hides the element from sight and keeps it for a screen reader;
	// not-sr-only undoes each declaration.
	emits([
		[
			"sr-only",
			{
				position: "absolute",
				width: "1px",
				height: "1px",
				padding: "0",
				margin: "-1px",
				overflow: "hidden",
				"clip-path": "inset(50%)",
				"white-space": "nowrap",
				"border-width": "0",
			},
		],
		[
			"not-sr-only",
			{
				position: "static",
				width: "auto",
				height: "auto",
				padding: "0",
				margin: "0",
				overflow: "visible",
				"clip-path": "none",
				"white-space": "normal",
				"border-width": "0",
			},
		],
	]);
});

describe("flex", () => {
	emits([
		["flex-1", { flex: "1" }],
		["flex-3", { flex: "3" }],
		["flex-1/2", { flex: "50%" }],
		["flex-auto", { flex: "auto" }],
		["flex-initial", { flex: "0 auto" }],
		["flex-none", { flex: "none" }],
		["flex-[var(--f)]", { flex: "var(--f)" }],
		["flex-[2_2_0%]", { flex: "2 2 0%" }],
		["grow", { "flex-grow": "1" }],
		["grow-0", { "flex-grow": "0" }],
		["grow-3", { "flex-grow": "3" }],
		["grow-[2]", { "flex-grow": "2" }],
		["shrink", { "flex-shrink": "1" }],
		["shrink-0", { "flex-shrink": "0" }],
		["shrink-3", { "flex-shrink": "3" }],
	]);

	// `basis-*` reads the spacing grammar, `px` included, as every other spacing
	// consumer does — and refuses what that grammar refuses.
	emits([
		["basis-auto", { "flex-basis": "auto" }],
		["basis-full", { "flex-basis": "100%" }],
		["basis-4", { "flex-basis": spacing("4") }],
		["basis-1/2", { "flex-basis": "50%" }],
		["basis-px", { "flex-basis": "1px" }],
		["basis-auto-ish", null],
		["basis-1.2.3", null],
		["basis--4", null],
		["basis-nope", null],
	]);
});

describe("grid", () => {
	emits([
		["grid-cols-3", { "grid-template-columns": "repeat(3, minmax(0, 1fr))" }],
		["grid-cols-none", { "grid-template-columns": "none" }],
		["grid-cols-[200px_minmax(0,1fr)]", { "grid-template-columns": "200px minmax(0,1fr)" }],
		["grid-rows-subgrid", { "grid-template-rows": "subgrid" }],
		// `repeat()` needs a count of at least one, and Tailwind refuses these too.
		["grid-cols-0", null],
		["grid-rows-0", null],
		["col-3", { "grid-column": "3" }],
		["col-auto", { "grid-column": "auto" }],
		["col-span-2", { "grid-column": "span 2 / span 2" }],
		["col-span-full", { "grid-column": "1 / -1" }],
		["col-span-[var(--s)]", { "grid-column": "span var(--s) / span var(--s)" }],
		["col-start-auto", { "grid-column-start": "auto" }],
		["col-start-[var(--s)]", { "grid-column-start": "var(--s)" }],
		["col-end-4", { "grid-column-end": "4" }],
		["row-3", { "grid-row": "3" }],
		["row-auto", { "grid-row": "auto" }],
		["row-span-full", { "grid-row": "1 / -1" }],
		["row-span-[2]", { "grid-row": "span 2 / span 2" }],
		["row-start-2", { "grid-row-start": "2" }],
		["row-end-auto", { "grid-row-end": "auto" }],
		["auto-cols-fr", { "grid-auto-columns": "minmax(0, 1fr)" }],
		["auto-rows-max", { "grid-auto-rows": "max-content" }],
		["grid-flow-row-dense", { "grid-auto-flow": "row dense" }],
	]);

	// A negative grid line counts from the end, written `calc(N * -1)`.
	emits([
		["-col-start-3", { "grid-column-start": "calc(3 * -1)" }],
		["-row-3", { "grid-row": "calc(3 * -1)" }],
	]);
});

describe("order and z-index", () => {
	emits([
		["order-first", { order: "-9999" }],
		["order-last", { order: "9999" }],
		["order-none", { order: "0" }],
		["order-7", { order: "7" }],
		["-order-[var(--order)]", { order: "calc(var(--order) * -1)" }],
		["z-10", { "z-index": "10" }],
		["-z-10", { "z-index": "-10" }],
		["z-auto", { "z-index": "auto" }],
		["-z-[var(--layer)]", { "z-index": "calc(var(--layer) * -1)" }],
	]);
});

describe("columns, aspect ratio and breaks", () => {
	emits([
		["columns-3", { columns: "3" }],
		["columns-auto", { columns: "auto" }],
		["columns-3xs", { columns: "16rem" }],
		["columns-2xs", { columns: "18rem" }],
		["columns-xs", { columns: "20rem" }],
		["columns-md", { columns: "28rem" }],
		["columns-7xl", { columns: "80rem" }],
		["columns-[3]", { columns: "3" }],
		["columns-[16rem]", { columns: "16rem" }],
		["columns-(--c)", { columns: "var(--c)" }],
		["aspect-video", { "aspect-ratio": "16 / 9" }],
		["aspect-16/9", { "aspect-ratio": "16 / 9" }],
		["aspect-4/3", { "aspect-ratio": "4 / 3" }],
		["aspect-3/2", { "aspect-ratio": "3 / 2" }],
		["aspect-[4/3]", { "aspect-ratio": "4/3" }],
		["aspect-(--r)", { "aspect-ratio": "var(--r)" }],
		["break-before-page", { "break-before": "page" }],
		["break-after-left", { "break-after": "left" }],
		["break-inside-avoid-column", { "break-inside": "avoid-column" }],
	]);
});

describe("containers", () => {
	emits([
		["@container", { "container-type": "inline-size" }],
		["@container/sidebar", { "container-type": "inline-size", "container-name": "sidebar" }],
		// A container name is a CSS ident, which no digit begins and no `;` is in.
		["@container/1sidebar", null],
		["@container/foo;bar", null],
	]);
});

describe("box and table models", () => {
	emits([
		["box-border", { "box-sizing": "border-box" }],
		["box-content", { "box-sizing": "content-box" }],
		["table-auto", { "table-layout": "auto" }],
		["table-fixed", { "table-layout": "fixed" }],
		["caption-top", { "caption-side": "top" }],
		["caption-bottom", { "caption-side": "bottom" }],
		["field-sizing-content", { "field-sizing": "content" }],
		["field-sizing-fixed", { "field-sizing": "fixed" }],
		["float-right", { float: "right" }],
		["float-left", { float: "left" }],
		["float-start", { float: "inline-start" }],
		["float-end", { float: "inline-end" }],
		["float-none", { float: "none" }],
		["clear-left", { clear: "left" }],
		["clear-right", { clear: "right" }],
		["clear-both", { clear: "both" }],
		["clear-start", { clear: "inline-start" }],
		["clear-end", { clear: "inline-end" }],
		["clear-none", { clear: "none" }],
	]);
});

describe("object fit and position", () => {
	emits([
		["object-cover", { "object-fit": "cover" }],
		["object-contain", { "object-fit": "contain" }],
		["object-scale-down", { "object-fit": "scale-down" }],
		["object-top-left", { "object-position": "top left" }],
		["object-top-right", { "object-position": "top right" }],
		["object-bottom-left", { "object-position": "bottom left" }],
		["object-bottom-right", { "object-position": "bottom right" }],
		["object-center", { "object-position": "center" }],
		["object-[center_bottom]", { "object-position": "center bottom" }],
		["object-(--p)", { "object-position": "var(--p)" }],
		// The v3 corner spellings are gone: the vertical word comes first.
		["object-left-top", null],
		["object-right-bottom", null],
	]);
});

describe("alignment", () => {
	emits([
		["items-center", { "align-items": "center" }],
		["justify-between", { "justify-content": "space-between" }],
		["items-center-safe", { "align-items": "safe center" }],
		["items-end-safe", { "align-items": "safe flex-end" }],
		["items-baseline-last", { "align-items": "last baseline" }],
		["justify-center-safe", { "justify-content": "safe center" }],
		["justify-end-safe", { "justify-content": "safe flex-end" }],
		["justify-normal", { "justify-content": "normal" }],
		["justify-baseline", { "justify-content": "baseline" }],
		["content-center-safe", { "align-content": "safe center" }],
		["content-normal", { "align-content": "normal" }],
		["self-center-safe", { "align-self": "safe center" }],
		["self-baseline-last", { "align-self": "last baseline" }],
		["place-content-center", { "place-content": "center" }],
		["place-items-center", { "place-items": "center" }],
		["place-self-center", { "place-self": "center" }],
		["place-content-center-safe", { "place-content": "safe center" }],
	]);
});

describe("overflow and interactivity", () => {
	emits([
		["overflow-hidden", { overflow: "hidden" }],
		["select-none", { "user-select": "none" }],
		["pointer-events-none", { "pointer-events": "none" }],
		["touch-pan-x", { "touch-action": "pan-x" }],
		["touch-pinch-zoom", { "touch-action": "pinch-zoom" }],
		["accent-auto", { "accent-color": "auto" }],
		["caret-transparent", { "caret-color": "transparent" }],
		["forced-color-adjust-auto", { "forced-color-adjust": "auto" }],
		["forced-color-adjust-none", { "forced-color-adjust": "none" }],
		["scheme-dark", { "color-scheme": "dark" }],
		["scheme-light-dark", { "color-scheme": "light dark" }],
		["scheme-only-light", { "color-scheme": "only light" }],
		["backface-hidden", { "backface-visibility": "hidden" }],
		["backface-visible", { "backface-visibility": "visible" }],
		["cursor-pointer", { cursor: "pointer" }],
		["cursor-zoom-in", { cursor: "zoom-in" }],
		["cursor-zoom-out", { cursor: "zoom-out" }],
		["cursor-copy", { cursor: "copy" }],
		["cursor-alias", { cursor: "alias" }],
		["cursor-no-drop", { cursor: "no-drop" }],
		["cursor-col-resize", { cursor: "col-resize" }],
		["cursor-nesw-resize", { cursor: "nesw-resize" }],
	]);
});

describe("scrolling and containment", () => {
	emits([
		["scrollbar-auto", { "scrollbar-width": "auto" }],
		["scrollbar-thin", { "scrollbar-width": "thin" }],
		["scrollbar-none", { "scrollbar-width": "none" }],
		["scrollbar-gutter-auto", { "scrollbar-gutter": "auto" }],
		["scrollbar-gutter-stable", { "scrollbar-gutter": "stable" }],
		["scrollbar-gutter-both", { "scrollbar-gutter": "stable both-edges" }],
		["snap-none", { "scroll-snap-type": "none" }],
		["snap-align-none", { "scroll-snap-align": "none" }],
		["snap-start", { "scroll-snap-align": "start" }],
		["snap-center", { "scroll-snap-align": "center" }],
		["snap-end", { "scroll-snap-align": "end" }],
		["snap-always", { "scroll-snap-stop": "always" }],
		["snap-normal", { "scroll-snap-stop": "normal" }],
		["snap-mandatory", { "--ri-snap-strictness": "mandatory" }],
		["snap-proximity", { "--ri-snap-strictness": "proximity" }],
		// The axis reads the strictness a sibling class sets, proximity by default.
		["snap-x", { "scroll-snap-type": "x var(--ri-snap-strictness, proximity)" }],
		["contain-none", { contain: "none" }],
		["contain-content", { contain: "content" }],
		["contain-layout", { contain: "layout" }],
		["contain-strict", { contain: "strict" }],
		["contain-size", { contain: "size" }],
		["contain-inline-size", { contain: "inline-size" }],
		["contain-paint", { contain: "paint" }],
		["contain-style", { contain: "style" }],
	]);
});

/**
 * `scrollbar-color` and `border-spacing` are composed from one slot per part:
 * each class writes its slot, then the whole shorthand reading every slot with
 * a fallback for the ones no class wrote, so `scrollbar-thumb-*` or
 * `border-spacing-x-*` alone is still a valid declaration. The slot comes
 * first, as `box-decoration-break`'s prefixed spelling comes before the
 * standard one.
 */
describe("declarations a class writes in order", () => {
	const SCROLLBAR_COLOR =
		"var(--ri-scrollbar-thumb, currentColor) var(--ri-scrollbar-track, transparent)";
	const BORDER_SPACING = "var(--ri-border-spacing-x, 0) var(--ri-border-spacing-y, 0)";
	const colors = withFixtures(["colors"]);

	emits(
		[
			[
				"border-spacing-2",
				{
					"--ri-border-spacing-x": spacing("2"),
					"--ri-border-spacing-y": spacing("2"),
					"border-spacing": BORDER_SPACING,
				},
			],
			[
				"border-spacing-x-2",
				{ "--ri-border-spacing-x": spacing("2"), "border-spacing": BORDER_SPACING },
			],
			[
				"border-spacing-y-[3px]",
				{ "--ri-border-spacing-y": "3px", "border-spacing": BORDER_SPACING },
			],
			[
				"border-spacing-x-(--c)",
				{ "--ri-border-spacing-x": "var(--c)", "border-spacing": BORDER_SPACING },
			],
			[
				"border-spacing-x-[var(--c)]",
				{ "--ri-border-spacing-x": "var(--c)", "border-spacing": BORDER_SPACING },
			],
			[
				"scrollbar-thumb-[#f00]",
				{ "--ri-scrollbar-thumb": "#f00", "scrollbar-color": SCROLLBAR_COLOR },
			],
			[
				"scrollbar-thumb-error-500",
				{ "--ri-scrollbar-thumb": "var(--color-error-500)", "scrollbar-color": SCROLLBAR_COLOR },
			],
			[
				"scrollbar-track-transparent",
				{ "--ri-scrollbar-track": "transparent", "scrollbar-color": SCROLLBAR_COLOR },
			],
			[
				"box-decoration-clone",
				{ "-webkit-box-decoration-break": "clone", "box-decoration-break": "clone" },
			],
			[
				"box-decoration-slice",
				{ "-webkit-box-decoration-break": "slice", "box-decoration-break": "slice" },
			],
		],
		colors,
	);

	// A thumb and a track have no value of their own, so they take every
	// spelling of a colour and decline a value hinted as anything else — the
	// parser takes a recognised hint off the value, so the family has to read it
	// rather than see a bare `var(--x)`.
	const thumbs: readonly (readonly [string, Record<string, string> | null])[] = [
		["scrollbar-thumb-[red]", { "--ri-scrollbar-thumb": "red" }],
		["scrollbar-thumb-[color:var(--x)]", { "--ri-scrollbar-thumb": "var(--x)" }],
		["scrollbar-thumb-(color:--x)", { "--ri-scrollbar-thumb": "var(--x)" }],
		["scrollbar-thumb-(--x)", { "--ri-scrollbar-thumb": "var(--x)" }],
		["scrollbar-track-error-500", { "--ri-scrollbar-track": "var(--color-error-500)" }],
		["scrollbar-thumb-[length:var(--x)]", null],
		["scrollbar-track-[length:var(--x)]", null],
		["scrollbar-thumb-(length:--x)", null],
		["scrollbar-thumb-[3px]", null],
		["scrollbar-thumb-[50%]", null],
	];
	emits(
		thumbs.map(
			([cls, slot]) =>
				[cls, slot === null ? null : { ...slot, "scrollbar-color": SCROLLBAR_COLOR }] as const,
		),
		colors,
	);
});
