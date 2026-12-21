/**
 * The engine's shadow colour slots (src/utilities/effects/shadow-slots.ts): the alpha slot
 * beside each, and what a `/alpha` does to a value that reads one.
 */

import { describe, expect, it } from "vitest";
import { mixColorAlpha } from "../../../src/theme/color/color-mix.js";
import { alphaSlotOf, withSlotAlpha } from "../../../src/utilities/color-slots.js";
import {
	MULTIPLIED_COLOR_SLOTS,
	withAlphaSlotFactor,
} from "../../../src/utilities/effects/shadow-slots.js";
import { bakedAlpha } from "../../helpers/fixtures/emitted.js";

/** The alpha slot a colour class multiplies `--ri-shadow-color` by. */
const SHADOW_ALPHA = ["--ri-shadow-alpha"];

/**
 * The inverse operation: a `/alpha` modifier on a shadow retints the slot the
 * value reads through. It works on any value, whether the slot was inserted
 * above or written into an `@utility` body by hand, which is how the preset's
 * `@utility` shadow sizes accept the modifier without anything knowing their
 * names.
 *
 * Each row: what it is about, the value, the alpha, and what the modifier
 * makes of them — null where there is no slot to retint, so the caller refuses
 * the class rather than emitting a body with the modifier silently dropped.
 */
const RETINTS: ReadonlyArray<
	readonly [
		why: string,
		value: string,
		alpha: string,
		retinted: { value: string; alphaSlots: string[] } | null,
	]
> = [
	[
		"every colour slot's fallback is tinted, not just the first",
		"0 1px 2px var(--ri-shadow-color, #f00), 0 2px 4px var(--ri-shadow-color, #00f)",
		"50%",
		{
			value: `0 1px 2px ${bakedAlpha("#f00", "50%")}, 0 2px 4px ${bakedAlpha("#00f", "50%")}`,
			alphaSlots: SHADOW_ALPHA,
		},
	],
	// The baked colour is the one the size ships with, so that is what the alpha
	// replaces. A colour class beside it takes the same alpha the other way,
	// through the named alpha slot, so the two multiply — which is what Tailwind
	// does and what RI used to diverge from by wrapping the whole `var()`.
	[
		"the fallback is tinted, and the slot a colour class multiplies by named",
		"0 1px 2px var(--ri-shadow-color, red)",
		"var(--o)",
		{
			value: `0 1px 2px ${bakedAlpha("red", "var(--o)")}`,
			alphaSlots: SHADOW_ALPHA,
		},
	],
	// Nothing to tint, but the alpha still reaches a colour class through the
	// slot, so the class is not refused.
	[
		"a slot with no baked colour is left, and its alpha slot still named",
		"0 1px 2px var(--ri-shadow-color)",
		"50%",
		{ value: "0 1px 2px var(--ri-shadow-color)", alphaSlots: SHADOW_ALPHA },
	],
	[
		"a var() that is not a slot is walked into, to the slot nested in it",
		"0 1px 2px var(--a, var(--ri-shadow-color, red))",
		"50%",
		{
			value: `0 1px 2px var(--a, ${bakedAlpha("red", "50%")})`,
			alphaSlots: SHADOW_ALPHA,
		},
	],
	// An author's own slot in an `@utility` body follows the same `--…-color`
	// convention, but no colour class reads an alpha slot for it — so tinting
	// only the baked fallback would lose the alpha the moment another class
	// wrote the slot, and the alpha slot beside it would be a declaration
	// nothing ever reads. `glow/50 glow-green` is green at 50% because of this.
	[
		"the whole var() of a slot nothing multiplies is tinted, and no alpha slot named",
		"0 0 8px var(--my-glow-color, red)",
		"50%",
		{ value: "0 0 8px oklab(from var(--my-glow-color, red) l a b / 50%)", alphaSlots: [] },
	],
	// With no fallback either: still the whole var(), because the slot is the
	// only place a colour can come from.
	[
		"the whole var() of such a slot with no fallback is tinted",
		"0 0 8px var(--my-glow-color)",
		"50%",
		{ value: "0 0 8px oklab(from var(--my-glow-color) l a b / 50%)", alphaSlots: [] },
	],
	["`none` has no slot", "none", "50%", null],
	["bare offsets have no slot", "1rem 2rem", "50%", null],
	["a var() that is not a slot has none", "var(--not-a-slot, red)", "50%", null],
	// An unclosed var() is not a slot either, and must not hang the scan.
	["an unclosed var() is no slot", "0 1px 2px var(--ri-shadow-color", "50%", null],
];

describe("a `/alpha` on the engine's slots", () => {
	it.each(RETINTS)("%s: %s", (_why, value, alpha, retinted) => {
		expect(withSlotAlpha(value, alpha, MULTIPLIED_COLOR_SLOTS)).toEqual(retinted);
	});
});

describe("alphaSlotOf / withAlphaSlotFactor", () => {
	it.each([
		["--ri-shadow-color", "--ri-shadow-alpha"],
		["--ri-inset-shadow-color", "--ri-inset-shadow-alpha"],
		["--ri-text-shadow-color", "--ri-text-shadow-alpha"],
		["--ri-drop-shadow-color", "--ri-drop-shadow-alpha"],
	])("names %s's alpha slot %s, by convention", (colorSlot, alphaSlot) => {
		expect(alphaSlotOf(colorSlot)).toBe(alphaSlot);
	});

	it("multiplies a colour by the slot, defaulting the slot to 100%", () => {
		expect(withAlphaSlotFactor("var(--color-red-500)", "--ri-shadow-alpha")).toBe(
			"color-mix(in oklab, var(--color-red-500) var(--ri-shadow-alpha, 100%), transparent)",
		);
		// The theme's one mix of a colour with an alpha, which every reader writes.
		expect(withAlphaSlotFactor("red", "--ri-shadow-alpha")).toBe(
			mixColorAlpha("red", "var(--ri-shadow-alpha, 100%)"),
		);
	});

	// `color-mix(in oklab, inherit 100%, transparent)` is not `inherit`, it is
	// invalid — so `shadow-inherit` writes the keyword, as it does in Tailwind.
	it.each(["initial", "inherit", "unset", "revert", "revert-layer", "INHERIT"])(
		"leaves the CSS-wide keyword %s alone",
		(keyword) => {
			expect(withAlphaSlotFactor(keyword, "--ri-shadow-alpha")).toBe(keyword);
		},
	);

	it("multiplies a colour that merely mentions a keyword", () => {
		expect(withAlphaSlotFactor("currentColor", "--ri-shadow-alpha")).toContain("color-mix(");
	});
});
