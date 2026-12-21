/**
 * The primitives a control is built from (src/styles/controls/primitives.css):
 * the focus rings, the native reset, the ink of a refusal, the edges and the
 * chosen pair of forced colours, the paint transition, the give of a press and
 * the icon's edge. Each is checked against the classes and states it applies,
 * compiled on their own, so a theme that redraws one of those still passes.
 */

import { describe, expect, it } from "vitest";
import {
	nestedRules,
	normal,
	ownDeclarations,
	readRules,
	underReducedMotion,
} from "../../helpers/engine/compiled-css.js";
import {
	compiled,
	forcedOf,
	forcedStatesOf,
	PRESSABLE,
	paintOf,
	part,
	REFUSED,
	state,
	statesOf,
	topRule,
} from "./reader.js";

describe("focus-ring-inset", () => {
	it("rings keyboard focus 2px inside the part's own edge", async () => {
		const ring = await part("focus-ring-inset");
		expect(statesOf(ring)).toEqual([
			["&:focus-visible", { ...(await paintOf("focus-ring")), "outline-offset": "-2px" }],
		]);
	});
});

describe("focus-ring-outer", () => {
	it("rings keyboard focus on the part's own edge, which a skin no longer binds itself", async () => {
		const ring = await part("focus-ring-outer");
		expect(statesOf(ring)).toEqual([["&:focus-visible", await paintOf("focus-ring")]]);
		// Forced colours keep the system's Highlight, as `focus-ring` does.
		expect(forcedOf(nestedRules(ring).rule("&:focus-visible"))).toEqual({
			"outline-color": "Highlight",
		});
	});
});

describe("forced-chosen", () => {
	it("pairs the part in forced colours, and keeps the pair under the pointer and a press", async () => {
		const rule = await part("forced-chosen");
		expect(ownDeclarations(rule)).toEqual({});
		const PAIR = { "background-color": "Highlight", color: "HighlightText" };
		// The pair on the part, and under each pointer state of a part that takes
		// a press, which outweighs a skin's hover or press rule for the part.
		expect(forcedOf(rule)).toEqual(PAIR);
		expect(forcedStatesOf(rule)).toEqual([
			[`&:hover${PRESSABLE}`, PAIR],
			[`&:active${PRESSABLE}`, PAIR],
		]);
	});

	it("leaves a part that refuses to its refusal, under the pointer too", async () => {
		// A chosen segment that refuses is drawn by `forced-chosen-disabled`, at
		// the weight of the refusal and the choice; an arm that matched it under
		// the pointer would tie it, and win by standing later.
		const selectors: string[] = [];
		(await part("forced-chosen")).walkRules((arm) => {
			selectors.push(normal(arm.selector));
		});
		expect(selectors.length).toBeGreaterThan(0);
		expect(selectors.every((selector) => selector.endsWith(PRESSABLE))).toBe(true);
	});
});

describe("forced-chosen-disabled", () => {
	it("greys a chosen thing that refuses in forced colours, on the page, with an edge of its own", async () => {
		// The page under it, its words in the grey of a refusal, and a 1px edge
		// in that grey, which the things beside it that are not chosen lack.
		const rule = await part("forced-chosen-disabled");
		expect(ownDeclarations(rule)).toEqual({});
		expect(forcedOf(rule)).toEqual({
			"background-color": "Canvas",
			color: "GrayText",
			...(await paintOf("inset-ring inset-ring-[GrayText]")),
		});
	});
});

describe("native-reset", () => {
	it("takes a native element's own paint away, and measures the box from its border", async () => {
		expect(await paintOf("native-reset")).toEqual({
			all: "unset",
			"box-sizing": "border-box",
			"border-width": "0",
			"border-style": "solid",
		});
	});

	it("stays in the base layer a skin applies it in, under every class an app writes", async () => {
		const root = await compiled('@layer base { [data-ui="part"] { @a native-reset; } }');
		const reset = readRules(root).filter(({ selector }) => selector === '[data-ui="part"]');
		expect(reset.map(({ wrappers, own }) => [wrappers, own.all])).toEqual([
			[["@layer base"], "unset"],
		]);
	});
});

describe("icon-edge", () => {
	const EDGE = "calc(var(--edge-inset) - var(--icon-offset))";

	it("brings an icon at either edge, or alone, closer than words, by what the box states", async () => {
		const rule = await part("icon-edge");
		expect(ownDeclarations(rule)).toEqual({});
		expect(statesOf(rule)).toEqual([
			[
				'&[data-icon="start"], &:where(:not([data-icon]):has(> svg:first-child:not(:last-child)))',
				{ "padding-inline-start": EDGE },
			],
			[
				'&[data-icon="end"], &:where(:not([data-icon]):has(> svg:last-child:not(:first-child)))',
				{ "padding-inline-end": EDGE },
			],
			[
				'&[data-icon="only"], &:where(:not([data-icon]):has(> svg:only-child))',
				{ "padding-inline": EDGE },
			],
		]);
	});
});

describe("the forced-colours palette", () => {
	it("keeps an edge in the colour of text, inside the box, on a part only a fill or a lift sets apart", async () => {
		const rule = await part("forced-edge");
		expect(ownDeclarations(rule)).toEqual({});
		expect(statesOf(rule)).toEqual([]);
		expect(forcedOf(rule)).toEqual({ outline: "1px solid CanvasText", "outline-offset": "-1px" });
	});

	it("greys the ink of a refusal in the palette's own grey", async () => {
		const rule = await part("control-disabled");
		expect(ownDeclarations(rule)).toEqual({
			color: "var(--color-disabled-foreground)",
			cursor: "not-allowed",
		});
		expect(forcedOf(rule)).toEqual({ color: "GrayText" });
		// And so does every state that applies it.
		const trigger = nestedRules(await part("trigger-control"));
		expect(forcedOf(trigger.rule(REFUSED))).toEqual({ color: "GrayText" });
	});
});

describe("paint-transition", () => {
	it("times paint and the press in one list a part can extend", async () => {
		const paint = await paintOf("paint-transition");
		expect(paint.transition).toBe("var(--paint-transition)");
		expect(paint["--paint-transition"]).toMatch(/background-color var\(--duration-fast\)/);
		expect(paint["--paint-transition"]).toMatch(/scale var\(--duration-normal\)/);
	});
});

describe("press-give", () => {
	it("gives under a press, and not for a person who asked for less motion, by either trigger", async () => {
		const root = await compiled(".part { @a press-give; }");
		expect(state(topRule(root), `&:active${PRESSABLE}`)).toEqual({
			scale: "var(--press-scale, 0.97)",
		});
		// The rules that turn the give off, by what turns them on: the system's
		// query, or the app's attribute.
		const still = readRules(root).flatMap(({ node, own }) => {
			const trigger = underReducedMotion(node);
			return trigger !== null && own["--press-scale"] === "1" ? [trigger] : [];
		});
		expect(still.sort()).toEqual(["attribute", "media"]);
	});
});
