/**
 * Buttons and triggers (src/styles/controls/buttons.css): the trigger built on
 * the action surface, the looks of a button, their sizes, and the mark of a
 * disclosure. Each look binds the pointer, the press and a refusal by the
 * named states, and each binding is checked against the classes it applies,
 * compiled on their own.
 */

import { describe, expect, it } from "vitest";
import { nestedAtRule, nestedRules, ownDeclarations } from "../../helpers/engine/compiled-css.js";
import {
	expectStatesInOrder,
	forcedBlocks,
	forcedOf,
	forcedStatesOf,
	PRESSABLE,
	paintOf,
	part,
	REFUSED,
	state,
	utilityBody,
} from "./reader.js";

/** The edge forced colours keep on a button that draws a box. */
const BUTTON_EDGE = { outline: "1px solid ButtonText", "outline-offset": "-1px" };

describe("trigger-control", () => {
	it("holds the hover fill pressed and open, rings focus, greys a refusal, and keeps an edge in forced colours", async () => {
		const rule = await part("trigger-control");
		expect(ownDeclarations(rule)).toMatchObject(await paintOf("action-control"));
		// A refusal is native, or marked on a control that keeps its focus, as
		// the other button looks read it.
		for (const held of [`&:hover${PRESSABLE}`, `&:active${PRESSABLE}`, "&[data-state=open]"]) {
			expect(state(rule, held), held).toEqual({
				"background-color": "var(--color-component-on-container-strong-hover)",
			});
		}
		expect(state(rule, "&:focus-visible")).toEqual(await paintOf("focus-ring"));
		expect(state(rule, REFUSED)).toMatchObject({
			...(await paintOf("control-disabled")),
			"background-color": "var(--color-disabled)",
		});
		expect(forcedOf(rule)).toEqual(BUTTON_EDGE);
	});

	it("names its states rather than spelling them", () => {
		expect(utilityBody("trigger-control")).not.toContain("&:");
	});

	it("greys the forced-colours edge of a refusal, and keeps the focus ring over it", async () => {
		const rule = await part("trigger-control");
		expect(forcedStatesOf(rule)).toContainEqual([REFUSED, { "outline-color": "GrayText" }]);
		// The ring of a refused control that keeps its focus comes after the grey,
		// at the same weight, so it wins.
		expectStatesInOrder(rule, [REFUSED, "&:focus-visible"]);
	});
});

describe("disclosure-mark", () => {
	it("turns over while it, or the trigger it sits in, is open", async () => {
		const rule = await part("disclosure-mark");
		expect(ownDeclarations(rule)).toEqual({
			...(await paintOf("flex-none size-4")),
			transition: "rotate var(--duration-normal) var(--ease-out)",
		});
		expect(state(rule, '&[data-state="open"], [data-state="open"] > &')).toEqual(
			await paintOf("rotate-180"),
		);
	});
});

describe("the button looks", () => {
	const LOOKS = ["primary-control", "tertiary-control", "transparent-control"];

	it.each([
		[
			"primary-control",
			"bg-inverted-solid-hover",
			"bg-inverted-solid-active",
			"control-disabled bg-disabled",
		],
		[
			"tertiary-control",
			"bg-component-hover",
			"bg-component-active",
			"control-disabled bg-disabled",
		],
		[
			"transparent-control",
			"bg-transparent-hover text-primary-foreground",
			"bg-transparent-active text-primary-foreground",
			"control-disabled",
		],
	])("%s answers the pointer, the press and a refusal", async (look, hover, active, refused) => {
		const rule = await part(look);
		expect(ownDeclarations(rule)).toMatchObject(await paintOf("paint-transition"));
		expect(state(rule, `&:hover${PRESSABLE}`)).toEqual(await paintOf(hover));
		expect(state(rule, `&:active${PRESSABLE}`)).toEqual(await paintOf(active));
		expect(state(rule, REFUSED)).toEqual(await paintOf(refused));
	});

	it("keeps the primary button's edge in forced colours, which drop its fill", async () => {
		const rule = await part("primary-control");
		expect(ownDeclarations(rule)).toMatchObject(
			await paintOf("bg-inverted-solid text-on-inverted-foreground"),
		);
		expect(forcedOf(rule)).toEqual(BUTTON_EDGE);
	});

	it.each(LOOKS)("%s names its states rather than spelling them", (look) => {
		expect(utilityBody(look)).not.toContain("&:");
	});

	it("keeps an edge in forced colours on every look that draws a box, and none on the transparent one", async () => {
		const edge = await part("forced-button-edge");
		expect(ownDeclarations(edge)).toEqual({});
		expect(forcedOf(edge)).toEqual(BUTTON_EDGE);
		for (const look of ["primary-control", "tertiary-control", "trigger-control"]) {
			expect(forcedOf(await part(look)), look).toEqual(BUTTON_EDGE);
		}
		expect(forcedBlocks(await part("transparent-control"))).toEqual([]);
	});
});

describe("the control sizes", () => {
	const SIZES = ["control-sm", "control-md", "control-lg"];

	it("sizes a control from the control heights, with its corner and its mark", async () => {
		const heights: string[] = [];
		for (const size of SIZES) {
			const rule = await part(size);
			expect(nestedRules(rule).has("& > svg"), size).toBe(true);
			heights.push(ownDeclarations(rule)["--control-size"]);
		}
		expect(heights).toEqual([
			"var(--control-height-sm)",
			"var(--control-height-md)",
			"var(--control-height-lg)",
		]);
	});

	it("states each size once, as `--control-size`, under a finger too, which a square control reads", async () => {
		for (const size of SIZES) {
			const rule = await part(size);
			expect(ownDeclarations(rule).height, size).toBe("var(--control-size)");
			if (size === "control-sm") continue;
			const coarse = ownDeclarations(nestedAtRule(rule, "(pointer: coarse)"));
			expect(coarse, size).toEqual({ "--control-size": "var(--touch-height)" });
		}
		expect(await paintOf("control-square")).toEqual({
			"inline-size": "var(--control-size)",
			padding: "0",
			flex: "none",
		});
	});
});
