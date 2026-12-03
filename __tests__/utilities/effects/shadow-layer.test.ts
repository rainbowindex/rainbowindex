import { describe, expect, it } from "vitest";
import { withShadowColorSlotLayers } from "../../../src/utilities/effects/shadow-layer.js";

const SLOT = "--ri-shadow-color";
/** How every family but drop-shadow joins the layers back together. */
const slot = (value: string) => withShadowColorSlotLayers(value, SLOT).join(", ");

/**
 * The expectations here are Tailwind v4.3.3's: each was checked against its own
 * `replaceShadowColors` by compiling the same value as a theme token and
 * reading back what it emitted, a check made by hand that no harness in this
 * repository repeats. Where this deliberately differs, the row says so.
 *
 * Each row: what it is about, the value, and the value with every layer's
 * colour slotted, as every family but drop-shadow joins the layers back.
 */
const LAYERS: ReadonlyArray<readonly [why: string, value: string, slotted: string]> = [
	[
		"a var() whose name only starts like the slot is a colour like any other",
		"0 1px 2px var(--ri-shadow-color-extra, red)",
		"0 1px 2px var(--ri-shadow-color, var(--ri-shadow-color-extra, red))",
	],
	[
		"the colour of each layer is wrapped, the geometry left alone",
		"0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
		"0 4px 6px -1px var(--ri-shadow-color, rgb(0 0 0 / 0.1)), 0 2px 4px -2px var(--ri-shadow-color, rgb(0 0 0 / 0.1))",
	],
	// currentColor is what the browser would have used, so the fallback keeps
	// the uncoloured rendering byte-identical.
	[
		"a layer that names no colour gets the slot appended",
		"0 1px 2px",
		"0 1px 2px var(--ri-shadow-color, currentColor)",
	],
	[
		"an inset layer that names no colour gets the slot appended",
		"inset 0 1px 2px",
		"inset 0 1px 2px var(--ri-shadow-color, currentColor)",
	],
	["a hex colour", "0 1px 2px #f00", "0 1px 2px var(--ri-shadow-color, #f00)"],
	[
		"a colour function",
		"inset 0 2px 4px oklch(0.5 0.1 20)",
		"inset 0 2px 4px var(--ri-shadow-color, oklch(0.5 0.1 20))",
	],
	[
		"a color-mix()",
		"0 1px 2px color-mix(in oklab, red 50%, transparent)",
		"0 1px 2px var(--ri-shadow-color, color-mix(in oklab, red 50%, transparent))",
	],
	[
		"a var() in the colour position",
		"0 1px 2px var(--color-red-500)",
		"0 1px 2px var(--ri-shadow-color, var(--color-red-500))",
	],
	["currentColor", "0 1px 2px currentColor", "0 1px 2px var(--ri-shadow-color, currentColor)"],
	[
		"a trailing `inset` stays after the colour it wrapped",
		"0 1px 2px #000 inset",
		"0 1px 2px var(--ri-shadow-color, #000) inset",
	],
	// Fewer than two lengths means there is no colour position to fill. This is
	// the rule that keeps `@shadow` aliases and `shadow-(--x)` working: wrapping
	// a bare var() would turn a whole shadow into a colour.
	["a bare var() is no shadow layer", "var(--shadow-md)", "var(--shadow-md)"],
	["`none` is no shadow layer", "none", "none"],
	["a CSS-wide keyword is no shadow layer", "inherit", "inherit"],
	["nothing is no shadow layer", "", ""],
	// Two non-length tokens after the offsets: which one is the colour is not
	// decidable, so neither is touched.
	["a layer whose shape cannot be read is left", "0 0 var(--x) var(--y)", "0 0 var(--x) var(--y)"],
	[
		"each layer is read on its own",
		"0 1px 2px rgb(0 0 0 / 0.1), 0 0 0 1px",
		"0 1px 2px var(--ri-shadow-color, rgb(0 0 0 / 0.1)), 0 0 0 1px var(--ri-shadow-color, currentColor)",
	],
	// The alias survives untouched, which is what keeps its `--shadow-md`
	// reference alive for token pruning.
	[
		"an alias layer beside a literal one",
		"var(--shadow-md), 0 0 4px #f00",
		"var(--shadow-md), 0 0 4px var(--ri-shadow-color, #f00)",
	],
	// A no-break space (U+00A0) is part of the token beside it to CSS, so
	// `2px`, the space and `#000` are one token, which is not a colour this
	// recognises; the slot is appended as for a layer that names no colour.
	[
		"only CSS whitespace is a token boundary",
		"0 1px 2px\u00a0#000",
		"0 1px 2px\u00a0#000 var(--ri-shadow-color, currentColor)",
	],
	// `@shadow { x: 0 1px 2px !important; }` keeps the bang in the stored value.
	// Left in place it scored as the layer's colour and produced
	// `var(--ri-shadow-color, !important)`.
	[
		"a trailing !important is hoisted, not read as the colour",
		"0 1px 2px !important",
		"0 1px 2px var(--ri-shadow-color, currentColor) !important",
	],
	[
		"a trailing !important after a colour is hoisted",
		"0 1px 2px #f00 !important",
		"0 1px 2px var(--ri-shadow-color, #f00) !important",
	],
	// `0 1px` is a complete shadow — x and y, no blur — so it takes the slot.
	["a two-offset layer is geometry", "0 1px", "0 1px var(--ri-shadow-color, currentColor)"],
	// A math function is a length, not a colour candidate. Counting it as one
	// would leave two offsets and one "value", and the calc would be wrapped as
	// though it were the colour.
	[
		"a calc() offset is geometry",
		"0 calc(1px + 2px) 3px",
		"0 calc(1px + 2px) 3px var(--ri-shadow-color, currentColor)",
	],
	[
		"a clamp() offset is geometry",
		"0 clamp(1px, 2vw, 3px) 4px",
		"0 clamp(1px, 2vw, 3px) 4px var(--ri-shadow-color, currentColor)",
	],
	[
		"min() and max() offsets are geometry",
		"min(1px, 2px) max(1px, 2px)",
		"min(1px, 2px) max(1px, 2px) var(--ri-shadow-color, currentColor)",
	],
	// A math function that returns a number holds no offset position, so a layer
	// with one offset beside it is not a shadow this reads.
	["a sin() is no offset", "0 sin(1)", "0 sin(1)"],
	// A `#hex` or a colour function ends the search where it stands. Without
	// that, these fall through to "one leftover token is the colour", which two
	// leftover tokens defeat — so the layer would be left alone and the colour
	// would silently not be slottable. The inputs are malformed CSS; what is
	// pinned is that recognition beats counting.
	[
		"a recognised hex wins over the positional fallback",
		"0 1px 2px #f00 var(--x)",
		"0 1px 2px var(--ri-shadow-color, #f00) var(--x)",
	],
	[
		"a recognised colour function wins over the positional fallback",
		"0 1px 2px rgb(0 0 0 / 0.1) var(--x)",
		"0 1px 2px var(--ri-shadow-color, rgb(0 0 0 / 0.1)) var(--x)",
	],
	// Tailwind slots both of these by carrying the 148 CSS named colours.
	// Neither is a valid box-shadow — one offset, and two colours — so neither
	// renders either way, and the table is not worth its weight.
	["a single offset is left, where Tailwind guesses", "1px red", "1px red"],
	["two colours are left, where Tailwind guesses", "0 1px 2px red blue", "0 1px 2px red blue"],
];

describe("withShadowColorSlotLayers", () => {
	it.each(LAYERS)("%s: %s", (_why, value, slotted) => {
		expect(slot(value)).toBe(slotted);
	});

	it.each(LAYERS)("never wraps a slot twice: %s", (_why, _value, slotted) => {
		expect(slot(slotted)).toBe(slotted);
	});

	it("does not split on a comma inside a function, a string or a comment", () => {
		expect(withShadowColorSlotLayers("0 1px rgb(0, 0, 0), 0 2px red", SLOT)).toEqual([
			"0 1px var(--ri-shadow-color, rgb(0, 0, 0))",
			"0 2px var(--ri-shadow-color, red)",
		]);
		expect(withShadowColorSlotLayers("0 1px light-dark(red, blue)", SLOT)).toHaveLength(1);
		// The value is read by the lexer like any other, so a comma inside a
		// string or a comment is text too.
		expect(withShadowColorSlotLayers('0 1px 2px "a, b"', SLOT)).toHaveLength(1);
		expect(withShadowColorSlotLayers("0 1px 2px /* a, b */ #000", SLOT)).toEqual([
			"0 1px 2px /* a, b */ var(--ri-shadow-color, #000)",
		]);
	});

	it("returns layers separately for drop-shadow, which takes one shadow per call", () => {
		expect(
			withShadowColorSlotLayers("0 1px 1px #f00, 0 2px 2px", "--ri-drop-shadow-color"),
		).toEqual([
			"0 1px 1px var(--ri-drop-shadow-color, #f00)",
			"0 2px 2px var(--ri-drop-shadow-color, currentColor)",
		]);
	});
});
