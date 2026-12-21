/**
 * Popups (src/styles/controls/popups.css): the surface of a panel and of a
 * modal window, the veil behind a modal, and the rows of a popup list with
 * their mark. Each is checked against the classes and primitives it applies,
 * compiled on their own.
 */

import { describe, expect, it } from "vitest";
import { nestedAtRule, nestedRules, ownDeclarations } from "../../helpers/engine/compiled-css.js";
import { forcedOf, paintOf, part, state } from "./reader.js";

/**
 * That `surface` rings its own focus as `focus-ring-inset` does, inside its
 * edge, and keeps the edge `forced-edge` keeps in forced colours.
 */
async function expectInsetRingAndForcedEdge(surface: string): Promise<void> {
	const rule = await part(surface);
	expect(state(rule, "&:focus-visible")).toEqual(
		state(await part("focus-ring-inset"), "&:focus-visible"),
	);
	expect(forcedOf(rule)).toEqual(forcedOf(await part("forced-edge")));
}

describe("popup-surface", () => {
	it("draws a raised panel that rings its own focus inside its edge and keeps an edge in forced colours", async () => {
		expect(await paintOf("popup-surface")).toMatchObject({
			...(await paintOf(
				"rounded-xl bg-component-on-sunken shadow-extra-large font-sans text-body-sm text-primary-foreground",
			)),
			"transform-origin": "var(--popper-transform-origin, center)",
		});
		await expectInsetRingAndForcedEdge("popup-surface");
	});
});

describe("modal-veil", () => {
	it("lays the overlay over the screen on the modal layer, in and out on the veil's timing", async () => {
		const rule = await part("modal-veil");
		const own = ownDeclarations(rule);
		expect(own).toMatchObject(await paintOf("fixed inset-0 z-modal bg-overlay animate-overlay-in"));
		// The normal duration on the standard curve, unless the part sets its own,
		// in and out alike: an entrance that kept the animation's own timing
		// would arrive on one timing and leave on another.
		const DURATION = "var(--veil-duration, var(--duration-normal))";
		const EASE = "var(--veil-ease, var(--ease-standard))";
		expect(own["animation-duration"]).toBe(DURATION);
		expect(own["animation-timing-function"]).toBe(EASE);
		expect(own.transition).toBe(`opacity ${DURATION} ${EASE}`);
		expect(state(rule, '&[data-state="closed"]')).toEqual(await paintOf("opacity-0"));
	});
});

describe("modal-surface", () => {
	it("draws a modal window that rings its own focus inside its edge and keeps an edge in forced colours", async () => {
		expect(await paintOf("modal-surface")).toEqual(
			await paintOf(
				"z-modal rounded-2xl bg-modal shadow-default font-sans text-body-sm text-primary-foreground",
			),
		);
		await expectInsetRingAndForcedEdge("modal-surface");
	});

	it("stands on the modal layer its veil does", async () => {
		expect((await paintOf("modal-surface"))["z-index"]).toBe(
			(await paintOf("modal-veil"))["z-index"],
		);
	});
});

describe("option-indicator", () => {
	it("marks the chosen row 8px in from its end in the secondary ink, sized to its mark, and greys in a row that refuses", async () => {
		const rule = await part("option-indicator");
		expect(ownDeclarations(rule)).toEqual(
			await paintOf(
				"absolute end-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-4 text-secondary-foreground",
			),
		);
		expect(state(rule, "& > svg")).toEqual(await paintOf("size-full"));
		// The row that refuses is the one `option-row` greys, the mark's own, and
		// the mark takes the grey of its words: in forced colours, `GrayText`.
		const refused = nestedRules(rule).rule("[data-disabled] > &");
		expect(ownDeclarations(refused)).toEqual(await paintOf("control-disabled"));
		expect(forcedOf(refused)).toEqual({ color: "GrayText" });
	});
});

describe("option-row", () => {
	it("fills the row a key would take, greys a refusal, and rings the mark in forced colours", async () => {
		const rule = await part("option-row");
		expect(state(rule, "&[data-active]")).toEqual(await paintOf("bg-transparent-hover"));
		expect(state(rule, "&[data-disabled]")).toEqual(await paintOf("control-disabled"));
		// The mark is `popup-row-marked`, whose forced colours ride inside it.
		expect(forcedOf(nestedRules(rule).rule("&[data-active]"))).toMatchObject({
			...(await paintOf("focus-ring")),
			"outline-offset": "-2px",
		});
		expect(ownDeclarations(nestedAtRule(rule, "(pointer: coarse)"))).toEqual({
			"min-height": "var(--touch-height)",
		});
	});
});
