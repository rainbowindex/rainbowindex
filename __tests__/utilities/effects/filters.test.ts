/**
 * The filter and backdrop-filter chains — blur, the chain members, drop-shadow
 * and the whole-property spellings — and the mix-blend statics:
 * src/utilities/effects/filters.ts.
 */

import { describe, expect, it } from "vitest";
import { FILTERS } from "../../../src/utilities/effects/filters.js";
import { declsOf } from "../../helpers/engine/resolve.js";
import {
	BACKDROP_CHAIN as BACKDROP,
	FILTER_CHAIN as FILTER,
	shadowColor,
} from "../../helpers/fixtures/emitted.js";
import { emits, everyStatic } from "../../helpers/engine/emits.js";
import { readTheme, themeOf } from "../../helpers/engine/theme.js";

const blurs = themeOf("@blur { xs: 2px; DEFAULT: 8px; md: 12px; }");

describe("every static the family's table lists", () => {
	everyStatic(FILTERS.statics ?? {});
});

describe("filter chain members", () => {
	// Each member sets its slot, then composes the chain.
	const members: readonly (readonly [cls: string, slot: string, value: string])[] = [
		["brightness-150", "--ri-brightness", "brightness(150%)"],
		["contrast-125", "--ri-contrast", "contrast(125%)"],
		["saturate-200", "--ri-saturate", "saturate(200%)"],
		["grayscale-50", "--ri-grayscale", "grayscale(50%)"],
		["grayscale", "--ri-grayscale", "grayscale(100%)"],
		["invert-50", "--ri-invert", "invert(50%)"],
		["sepia-50", "--ri-sepia", "sepia(50%)"],
		["hue-rotate-45", "--ri-hue-rotate", "hue-rotate(45deg)"],
		["blur-xs", "--ri-blur", "blur(2px)"],
		["blur-md", "--ri-blur", "blur(12px)"],
		["blur-[3px]", "--ri-blur", "blur(3px)"],
		[
			"drop-shadow-[0_1px_2px_red]",
			"--ri-drop-shadow",
			"drop-shadow(0 1px 2px var(--ri-drop-shadow-color, red))",
		],
		[
			"drop-shadow-[0_2px_4px_rgb(0_0_0_/_0.2)]",
			"--ri-drop-shadow",
			"drop-shadow(0 2px 4px var(--ri-drop-shadow-color, rgb(0 0 0 / 0.2)))",
		],
	];
	emits(
		members.map(([cls, slot, value]) => [cls, { [slot]: value, filter: FILTER }] as const),
		blurs,
	);

	const backdrops: readonly (readonly [cls: string, slot: string, value: string])[] = [
		["backdrop-brightness-150", "--ri-backdrop-brightness", "brightness(150%)"],
		["backdrop-opacity-50", "--ri-backdrop-opacity", "opacity(50%)"],
		["backdrop-grayscale", "--ri-backdrop-grayscale", "grayscale(100%)"],
		["backdrop-invert-0", "--ri-backdrop-invert", "invert(0%)"],
		["backdrop-hue-rotate-90", "--ri-backdrop-hue-rotate", "hue-rotate(90deg)"],
		["backdrop-blur", "--ri-backdrop-blur", "blur(8px)"],
		["backdrop-blur-xs", "--ri-backdrop-blur", "blur(2px)"],
		["backdrop-blur-[6px]", "--ri-backdrop-blur", "blur(6px)"],
	];
	emits(
		backdrops.map(
			([cls, slot, value]) => [cls, { [slot]: value, "backdrop-filter": BACKDROP }] as const,
		),
		blurs,
	);

	// Under the shipped theme:
	emits([
		// A colour sets the drop shadow's colour slot only, multiplied by its alpha slot.
		[
			"drop-shadow-[#f00]",
			{
				"--ri-drop-shadow-color": shadowColor("#f00", "--ri-drop-shadow-alpha"),
			},
		],
		["drop-shadow-inherit", { "--ri-drop-shadow-color": "inherit" }],
		// No drop-shadow or blur scale ships: a named size needs its token.
		["drop-shadow-md", null],
		["blur-md", null],
	]);
});

describe("a *-none filter clears its slot", () => {
	// A computed filter that is not `none` makes the element the containing
	// block of its `position: fixed` descendants and a stacking context, so a
	// reset writes nothing into its slot rather than an identity function such
	// as `blur(0)`, and leaves a sibling member (`backdrop-invert`) in the chain.
	// The shipped theme names no `none` blur, so the reset is what answers.
	emits([
		["blur-none", { "--ri-blur": "initial", filter: FILTER }],
		["drop-shadow-none", { "--ri-drop-shadow": "initial", filter: FILTER }],
		["backdrop-blur-none", { "--ri-backdrop-blur": "initial", "backdrop-filter": BACKDROP }],
	]);

	it("lets a theme blur named none replace the reset, on both sides", () => {
		// Theme-first, as every named scale resolves; RI-1124 warns at definition.
		const { theme, codes } = readTheme("@blur { none: 7px; }");
		expect(codes).toEqual(["RI-1124"]);
		expect(declsOf("blur-none", theme)).toEqual({ "--ri-blur": "blur(7px)", filter: FILTER });
		expect(declsOf("backdrop-blur-none", theme)).toEqual({
			"--ri-backdrop-blur": "blur(7px)",
			"backdrop-filter": BACKDROP,
		});
	});
});

describe("the whole-property spellings", () => {
	emits([
		// The bare enablers write the chain with no member of their own, which is
		// what makes a v3-era `filter blur-sm` string work.
		["filter", { filter: FILTER }],
		["backdrop-filter", { "backdrop-filter": BACKDROP }],
		// The resets and the arbitrary values replace the property outright.
		["filter-none", { filter: "none" }],
		["filter-[blur(1px)]", { filter: "blur(1px)" }],
		["filter-[var(--c)]", { filter: "var(--c)" }],
		["backdrop-filter-none", { "backdrop-filter": "none" }],
		["backdrop-filter-[blur(2px)]", { "backdrop-filter": "blur(2px)" }],
	]);
});

describe("mix-blend statics", () => {
	emits([
		["mix-blend-screen", { "mix-blend-mode": "screen" }],
		["mix-blend-plus-darker", { "mix-blend-mode": "plus-darker" }],
		["mix-blend-plus-lighter", { "mix-blend-mode": "plus-lighter" }],
	]);
});
