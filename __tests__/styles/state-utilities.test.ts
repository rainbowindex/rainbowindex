/**
 * The theme's utilities that carry their own states: a skin applies one to a
 * part, and the utility binds each state's paint to the attribute the headless
 * part writes, in nested rules under the selector that applied it.
 *
 * Each binding is checked against the state utility it applies, compiled on
 * its own, so the test holds the selectors to the paint without restating the
 * paint: a theme that redraws `field-hover` redraws the hover of every field,
 * and this still passes.
 */

import { dirname } from "node:path";
import type { AtRule, Root, Rule } from "postcss";
import { describe, expect, it } from "vitest";
import { runPostcss } from "../helpers/postcss.js";
import {
	nestedAtRule,
	nestedRules,
	normal,
	ownDeclarations,
	type PropertyValues,
	underReducedMotion,
} from "../helpers/compiled-css.js";
import { afterTheme, compileAfterTheme, controlsTheme } from "../helpers/theme-sheet.js";
import { THEME } from "../helpers/workspace.js";

/** `css` compiled after the theme. */
async function compile(css: string): Promise<Root> {
	return compileAfterTheme(THEME, css);
}

/** The top-level rule `.part` of a compiled sheet. */
function partRule(root: Root, selector = ".part"): Rule {
	let found: Rule | undefined;
	root.walkRules(selector, (rule) => {
		if (rule.parent?.type === "root") found = rule;
	});
	if (!found) throw new Error(`The sheet has no top-level ${selector}.`);
	return found;
}

/** What one or more utilities write on a part of their own. */
async function paintOf(classes: string): Promise<PropertyValues> {
	return ownDeclarations(partRule(await compile(`.part { @a ${classes}; }`)));
}

/** The selectors of `rule`'s nested rules, in the order the cascade sees them. */
function nestedOrder(rule: Rule): string[] {
	return [...nestedRules(rule).keys()];
}

/** The selector a state of the theme puts a class under, against `&`. */
async function stateOf(state: string): Promise<string> {
	const rule = partRule(
		await compile(`@utility probe { @a ${state}:block; }\n.part { @a probe; }`),
	);
	const [selector] = nestedRules(rule).keys();
	return selector ?? "";
}

/** The named states, read from the theme rather than spelled again: `&:is(…)` each. */
const REFUSED = await stateOf("refused");
const CHOSEN = await stateOf("chosen");
/** What a press needs, after the `&`: `:not(…)`. */
const PRESSABLE = (await stateOf("pressable")).slice(1);

/** The controls every theme imports, as the compiler reads their `@utility` blocks. */
const SHARED = controlsTheme();

/** The body of the shared utility `name`, as written. */
function utilityBody(name: string): string {
	const utility = SHARED.customUtilities.find((candidate) => candidate.name === name);
	if (utility === undefined) throw new Error(`The controls define no @utility ${name}.`);
	return utility.body;
}

describe("the field utilities", () => {
	const READ_WRITE = "&:hover:where(:read-write, button:enabled)";
	const FOCUS = '&:is(:focus-visible, [data-state="open"])';
	const INVALID = '&[aria-invalid="true"]';
	// A field's box holds its hover while its list is open, and rings only for
	// keyboard focus with the list shut: the open list marks where the keys are.
	const HELD = '&:is(:hover:where(:read-write, button:enabled), [data-state="open"])';
	const FOCUSED = '&:focus-visible:where(:not([data-state="open"]))';

	it("binds each field state to the attribute a native control writes", async () => {
		const rule = partRule(await compile(".part { @a field-control; }"));
		expect(ownDeclarations(rule)).toMatchObject(await paintOf("field-box"));

		const states = nestedRules(rule);
		const bound: [string, string][] = [
			[HELD, "field-hover"],
			[FOCUSED, "field-focus"],
			[INVALID, "field-invalid"],
			[`${INVALID}${HELD.slice(1)}`, "field-invalid-hover"],
			[`${INVALID}${FOCUSED.slice(1)}`, "field-invalid-focus"],
			["&:disabled", "field-disabled"],
		];
		for (const [selector, state] of bound) {
			expect(ownDeclarations(states.rule(selector)), selector).toMatchObject(await paintOf(state));
		}
		// The critical and the grey come after the states they replace.
		const order = nestedOrder(rule);
		expect(order.indexOf("&:disabled")).toBeGreaterThan(order.indexOf(INVALID));
		expect(order.indexOf(INVALID)).toBeGreaterThan(order.indexOf(FOCUSED));
	});

	it("gives the placeholder the quiet ink of the state", async () => {
		const states = nestedRules(partRule(await compile(".part { @a field-control; }")));
		expect(ownDeclarations(states.rule("&::placeholder"))).toEqual({
			color: "var(--field-quiet-ink)",
		});
		const ink = (selector: string) => ownDeclarations(states.rule(selector))["--field-quiet-ink"];
		expect(ink(INVALID)).toBe("var(--color-critical-placeholder-foreground)");
		expect(ink("&:disabled")).toBe("var(--color-disabled-foreground)");
		expect(await paintOf("field-quiet-ink")).toEqual({
			color: "var(--field-quiet-ink, var(--color-tertiary-foreground))",
		});
	});

	it("reads a host's states from the field inside it, and only from a field", async () => {
		const rule = partRule(await compile(".part { @a field-host; }"));
		const states = nestedRules(rule);
		const FIELD_INVALID = '&:has(:is(input, textarea)[aria-invalid="true"])';
		const bound: [string, string][] = [
			["&:hover:where(:has(:read-write))", "field-hover"],
			['&:is(:has(:is(input, textarea):focus-visible), [data-state="open"])', "field-focus"],
			[FIELD_INVALID, "field-invalid"],
			[`${FIELD_INVALID}:hover:where(:has(:read-write))`, "field-invalid-hover"],
			[
				`${FIELD_INVALID}:is(:has(:is(input, textarea):focus-visible), [data-state="open"])`,
				"field-invalid-focus",
			],
			["&:is([data-disabled], :has(:is(input, textarea):disabled))", "field-disabled"],
		];
		for (const [selector, state] of bound) {
			expect(ownDeclarations(states.rule(selector)), selector).toMatchObject(await paintOf(state));
		}
		expect(states.has("& :is(input, textarea)::placeholder")).toBe(true);
	});

	it("draws a ghost field with no box until focus, and rings it in critical while invalid", async () => {
		const states = nestedRules(partRule(await compile(".part { @a field-ghost; }")));
		expect(ownDeclarations(states.rule(FOCUSED))).toMatchObject(
			await paintOf("bg-transparent inset-ring-transparent ring-1 ring-accent-border-focus"),
		);
		expect(ownDeclarations(states.rule(`${INVALID}${FOCUSED.slice(1)}`))).toMatchObject(
			await paintOf("ring-critical-border-subtle"),
		);
		expect(ownDeclarations(states.rule("&:disabled"))).toEqual(await paintOf("bg-transparent"));

		const inline = nestedRules(partRule(await compile(".part { @a field-inline; }")));
		expect(ownDeclarations(inline.rule(`${READ_WRITE}, ${FOCUS}`))).toEqual(
			await paintOf("bg-transparent-hover"),
		);
	});

	it("sizes a field from `data-size` on it or on the field it holds, in variables", async () => {
		const rule = partRule(await compile(".part { @a field-size; }"));
		expect(ownDeclarations(rule)).toMatchObject({
			"--field-height": "32px",
			height: "var(--field-height)",
			"padding-inline": "var(--field-inline-start) var(--field-inline-end)",
		});
		// The field a box holds is its `input` or `textarea` at any depth, as
		// `field-host` reads it, so a field inside a group of its own still sizes
		// the box; under `:where()`, so either way a size weighs one attribute.
		const sizes = nestedRules(rule);
		const height = (size: string) =>
			ownDeclarations(
				sizes.rule(
					`&:is([data-size="${size}"], :has(:where(input, textarea)[data-size="${size}"]))`,
				),
			)["--field-height"];
		expect([height("sm"), height("md"), height("xl")]).toEqual(["24px", "28px", "40px"]);

		// A finger gets 40px at the default size, and leaves the sizes asked for,
		// on the box or on its field.
		const coarse = nestedAtRule(rule, "(pointer: coarse)");
		const [unsized] = nestedRules(coarse).values();
		if (unsized === undefined) throw new Error("No rule under (pointer: coarse).");
		const unsizedSelector = normal(unsized.selector);
		expect(unsizedSelector).toMatch(/^&:not\(\[data-size="sm"\]/);
		expect(unsizedSelector).toContain(
			':has(:where(input, textarea):is([data-size="sm"], [data-size="md"], [data-size="xl"]))',
		);
		expect(ownDeclarations(unsized)).toEqual({ "--field-height": "40px" });
	});
});

describe("trigger-control", () => {
	it("holds the hover fill pressed and open, rings focus, greys a refusal, and keeps an edge in forced colours", async () => {
		const rule = partRule(await compile(".part { @a trigger-control; }"));
		expect(ownDeclarations(rule)).toMatchObject(await paintOf("action-control"));
		const states = nestedRules(rule);
		// A refusal is native, or marked on a control that keeps its focus, as
		// the other button looks read it.
		for (const held of [`&:hover${PRESSABLE}`, `&:active${PRESSABLE}`, "&[data-state=open]"]) {
			expect(ownDeclarations(states.rule(held)), held).toEqual({
				"background-color": "var(--color-component-on-container-strong-hover)",
			});
		}
		expect(ownDeclarations(states.rule("&:focus-visible"))).toEqual(await paintOf("focus-ring"));
		expect(ownDeclarations(states.rule(REFUSED))).toMatchObject({
			...(await paintOf("control-disabled")),
			"background-color": "var(--color-disabled)",
		});
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual({
			outline: "1px solid ButtonText",
			"outline-offset": "-1px",
		});
	});

	it("names its states rather than spelling them", () => {
		expect(utilityBody("trigger-control")).not.toContain("&:");
	});

	it("greys the forced-colours edge of a refusal, and keeps the focus ring over it", async () => {
		const rule = partRule(await compile(".part { @a trigger-control; }"));
		const forced = (rule.nodes ?? []).filter(
			(node): node is AtRule =>
				node.type === "atrule" && normal(node.params) === "(forced-colors: active)",
		);
		const greyed = forced.flatMap((media) => [...nestedRules(media).entries()]);
		expect(greyed.map(([selector, part]) => [selector, ownDeclarations(part)])).toContainEqual([
			REFUSED,
			{ "outline-color": "GrayText" },
		]);
		// The ring of a refused control that keeps its focus comes after the grey,
		// at the same weight, so it wins.
		const order = nestedOrder(rule);
		expect(order.indexOf("&:focus-visible")).toBeGreaterThan(order.indexOf(REFUSED));
	});
});

describe("focus-ring-inset", () => {
	it("rings keyboard focus 2px inside the part's own edge", async () => {
		const states = nestedRules(partRule(await compile(".part { @a focus-ring-inset; }")));
		expect([...states.keys()]).toEqual(["&:focus-visible"]);
		expect(ownDeclarations(states.rule("&:focus-visible"))).toEqual({
			...(await paintOf("focus-ring")),
			"outline-offset": "-2px",
		});
	});
});

describe("focus-ring-outer", () => {
	it("rings keyboard focus on the part's own edge, which a skin no longer binds itself", async () => {
		const states = nestedRules(partRule(await compile(".part { @a focus-ring-outer; }")));
		expect([...states.keys()]).toEqual(["&:focus-visible"]);
		const ring = states.rule("&:focus-visible");
		expect(ownDeclarations(ring)).toEqual(await paintOf("focus-ring"));
		// Forced colours keep the system's Highlight, as `focus-ring` does.
		expect(ownDeclarations(nestedAtRule(ring, "(forced-colors: active)"))).toEqual({
			"outline-color": "Highlight",
		});
	});
});

describe("disclosure-mark", () => {
	it("turns over while it, or the trigger it sits in, is open", async () => {
		const rule = partRule(await compile(".part { @a disclosure-mark; }"));
		expect(ownDeclarations(rule)).toEqual({
			...(await paintOf("flex-none size-4")),
			transition: "rotate var(--duration-normal) var(--ease-out)",
		});
		expect(
			ownDeclarations(nestedRules(rule).rule('&[data-state="open"], [data-state="open"] > &')),
		).toEqual(await paintOf("rotate-180"));
	});
});

describe("popup-surface", () => {
	it("draws a raised panel that rings its own focus inside its edge and keeps an edge in forced colours", async () => {
		const rule = partRule(await compile(".part { @a popup-surface; }"));
		expect(ownDeclarations(rule)).toMatchObject({
			...(await paintOf(
				"rounded-xl bg-component-on-sunken shadow-extra-large font-sans text-body-sm text-primary-foreground",
			)),
			"transform-origin": "var(--popper-transform-origin, center)",
		});
		const inset = nestedRules(partRule(await compile(".part { @a focus-ring-inset; }")));
		expect(ownDeclarations(nestedRules(rule).rule("&:focus-visible"))).toEqual(
			ownDeclarations(inset.rule("&:focus-visible")),
		);
		const edge = partRule(await compile(".part { @a forced-edge; }"));
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual(
			ownDeclarations(nestedAtRule(edge, "(forced-colors: active)")),
		);
	});
});

describe("modal-veil", () => {
	it("lays the overlay over the screen on the modal layer, in and out on the veil's timing", async () => {
		const rule = partRule(await compile(".part { @a modal-veil; }"));
		const own = ownDeclarations(rule);
		expect(own).toMatchObject(await paintOf("fixed inset-0 z-modal bg-overlay animate-overlay-in"));
		// The normal duration on the standard curve, unless the part sets its own,
		// in and out alike: an entrance that kept the animation's own timing
		// would arrive on one timing and leave on another.
		const DURATION = "var(--veil-duration, var(--duration-normal))";
		const EASE = "var(--veil-ease, var(--ease-standard))";
		expect(own["animation-duration"]).toBe(DURATION);
		expect(own["animation-timing-function"]).toBe(EASE);
		expect(own.transition.replace(/\s+/g, " ")).toBe(`opacity ${DURATION} ${EASE}`);
		expect(ownDeclarations(nestedRules(rule).rule('&[data-state="closed"]'))).toEqual(
			await paintOf("opacity-0"),
		);
	});
});

describe("the segmented control", () => {
	/** The rules nested directly in `rule`, in the order the cascade sees them, a repeated selector each time. */
	const inOrder = (rule: Rule) =>
		(rule.nodes ?? []).flatMap((node) =>
			node.type === "rule" ? [[normal(node.selector), node] as const] : [],
		);

	it("sets its segments in a grey track, on its middle line", async () => {
		expect(await paintOf("segmented-track")).toEqual(
			await paintOf("inline-flex items-center bg-component"),
		);
	});

	it("names the chosen one of a set as the parts write it, pressed or checked", async () => {
		const rule = partRule(
			await compile("@utility probe { @a chosen:block; }\n.part { @a probe; }"),
		);
		expect([...nestedRules(rule).keys()]).toEqual([CHOSEN]);
	});

	it("answers the pointer, the choice and a refusal on each segment, the grey over the choice", async () => {
		const rule = partRule(await compile(".part { @a segment-button; }"));
		expect(ownDeclarations(rule)).toMatchObject(
			await paintOf("bg-transparent text-secondary-foreground cursor-pointer select-none"),
		);
		// The choice and the refusal weigh one each, so the order decides: the
		// chosen chip and ink, then the grey of a refusal over them, then the
		// chosen pair of forced colours over the grey's. A chosen segment that
		// refuses is both, so it outweighs either: the muted fill, and the grey
		// of a refusal in forced colours over the chosen pair.
		const states = inOrder(rule);
		// The pointer leaves the chosen one as it is, so its forced colours hold
		// under the pointer too.
		expect(states.map(([selector]) => selector)).toEqual([
			`&:hover${PRESSABLE}:not(${CHOSEN.slice(1)})`,
			CHOSEN,
			REFUSED,
			`${REFUSED}${CHOSEN.slice(1)}`,
			CHOSEN,
		]);
		const [[, hover], [, chosen], [, refused], [, refusedChosen], [, forced]] = states;
		expect(ownDeclarations(hover)).toEqual(await paintOf("text-primary-foreground"));
		expect(ownDeclarations(chosen)).toEqual(await paintOf("choice-chip text-primary-foreground"));
		expect(ownDeclarations(refused)).toEqual(await paintOf("control-disabled"));
		expect(ownDeclarations(refusedChosen)).toEqual(await paintOf("choice-chip-disabled"));
		const greyPair = partRule(await compile(".part { @a forced-chosen-disabled; }"));
		expect(ownDeclarations(nestedAtRule(refusedChosen, "(forced-colors: active)"))).toEqual(
			ownDeclarations(nestedAtRule(greyPair, "(forced-colors: active)")),
		);
		expect(ownDeclarations(forced)).toEqual({ "forced-color-adjust": "none" });
		// The chosen pair, whole: its arms under the pointer and the press too.
		const pair = partRule(await compile(".part { @a forced-chosen; }"));
		const atRulesOf = (rule: Rule) =>
			(rule.nodes ?? []).flatMap((node) =>
				node.type === "atrule"
					? [
							{
								params: normal(node.params),
								own: ownDeclarations(node),
								arms: [...nestedRules(node)].map(([selector, arm]) => [
									selector,
									ownDeclarations(arm),
								]),
							},
						]
					: [],
			);
		expect(atRulesOf(forced)).toEqual(atRulesOf(pair));
	});

	it("keeps a chosen choice that refuses in the muted fill of a refusal, with no edge", async () => {
		// Every filled control of the theme refuses so: `primary-control` and
		// `tertiary-control` take `bg-disabled` too.
		expect(await paintOf("choice-chip-disabled")).toEqual(
			await paintOf("bg-disabled inset-ring-transparent"),
		);
	});

	it("greys a chosen thing that refuses in forced colours, on the page, with an edge of its own", async () => {
		// The page under it, its words in the grey of a refusal, and a 1px edge
		// in that grey, which the things beside it that are not chosen lack.
		const rule = partRule(await compile(".part { @a forced-chosen-disabled; }"));
		expect(ownDeclarations(rule)).toEqual({});
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual({
			"background-color": "Canvas",
			color: "GrayText",
			...(await paintOf("inset-ring inset-ring-[GrayText]")),
		});
	});
});

describe("forced-chosen", () => {
	it("pairs the part in forced colours, and keeps the pair under the pointer and a press", async () => {
		const rule = partRule(await compile(".part { @a forced-chosen; }"));
		expect(ownDeclarations(rule)).toEqual({});
		const PAIR = { "background-color": "Highlight", color: "HighlightText" };
		const forced = (rule.nodes ?? []).filter(
			(node): node is AtRule =>
				node.type === "atrule" && normal(node.params) === "(forced-colors: active)",
		);
		// The pair on the part, and under each pointer state of a part that takes
		// a press, which outweighs a skin's hover or press rule for the part.
		expect(forced.map(ownDeclarations)).toContainEqual(PAIR);
		const arms = forced.flatMap((media) =>
			[...nestedRules(media)].map(([selector, arm]) => [selector, ownDeclarations(arm)]),
		);
		expect(arms).toEqual([
			[`&:hover${PRESSABLE}`, PAIR],
			[`&:active${PRESSABLE}`, PAIR],
		]);
	});

	it("leaves a part that refuses to its refusal, under the pointer too", async () => {
		// A chosen segment that refuses is drawn by `forced-chosen-disabled`, at
		// the weight of the refusal and the choice; an arm that matched it under
		// the pointer would tie it, and win by standing later.
		const rule = partRule(await compile(".part { @a forced-chosen; }"));
		const selectors: string[] = [];
		rule.walkRules((arm) => {
			selectors.push(normal(arm.selector));
		});
		expect(selectors.every((selector) => selector.endsWith(PRESSABLE))).toBe(true);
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
		const root = await compile('@layer base { [data-ui="part"] { @a native-reset; } }');
		const reset: string[] = [];
		root.walkDecls("all", (decl) => {
			const rule = decl.parent;
			const layer = rule?.parent;
			if (layer?.type === "atrule") reset.push(`${layer.name} ${layer.params}`);
		});
		expect(reset).toEqual(["layer base"]);
	});
});

describe("icon-edge", () => {
	const EDGE = "calc(var(--edge-inset) - var(--icon-offset))";

	it("brings an icon at either edge, or alone, closer than words, by what the box states", async () => {
		const rule = partRule(await compile(".part { @a icon-edge; }"));
		expect(ownDeclarations(rule)).toEqual({});
		expect(
			[...nestedRules(rule)].map(([selector, edge]) => [selector, ownDeclarations(edge)]),
		).toEqual([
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

describe("modal-surface", () => {
	it("draws a modal window that rings its own focus inside its edge and keeps an edge in forced colours", async () => {
		const rule = partRule(await compile(".part { @a modal-surface; }"));
		expect(ownDeclarations(rule)).toEqual(
			await paintOf(
				"z-modal rounded-2xl bg-modal shadow-default font-sans text-body-sm text-primary-foreground",
			),
		);
		const inset = nestedRules(partRule(await compile(".part { @a focus-ring-inset; }")));
		expect(ownDeclarations(nestedRules(rule).rule("&:focus-visible"))).toEqual(
			ownDeclarations(inset.rule("&:focus-visible")),
		);
		const edge = partRule(await compile(".part { @a forced-edge; }"));
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual(
			ownDeclarations(nestedAtRule(edge, "(forced-colors: active)")),
		);
	});

	it("stands on the modal layer its veil does", async () => {
		expect((await paintOf("modal-surface"))["z-index"]).toBe(
			(await paintOf("modal-veil"))["z-index"],
		);
	});
});

describe("the data surface", () => {
	it("sets rows of data on the container, under a band laid over a part's own fill, which forced colours drop", async () => {
		expect(await paintOf("data-surface")).toEqual(await paintOf("rounded-lg bg-container"));
		// A layer, so a band that holds over rows paints the surface under it and
		// stays opaque, and one that does not lets the surface show through.
		const band = partRule(await compile(".part { @a data-band; }"));
		expect(ownDeclarations(band)).toEqual({
			"background-image": "linear-gradient(var(--color-component), var(--color-component))",
		});
		expect(ownDeclarations(nestedAtRule(band, "(forced-colors: active)"))).toEqual({
			"background-image": "none",
		});
	});

	it("tints a row of data for the pointer, focus and a choice, and deepens it for a press where a row takes one", async () => {
		// The row holds the tint for whatever covers it to lay over the row's
		// own fill, its stripe: it paints nothing itself.
		const row = partRule(await compile(".part { @a data-row; }"));
		expect(ownDeclarations(row)).toEqual({});
		expect(
			[...nestedRules(row)].map(([selector, rule]) => [selector, ownDeclarations(rule)]),
		).toEqual([
			[
				'&:is(:hover, :focus-within, [aria-selected="true"])',
				{ "--data-row-tint": "var(--color-transparent-hover)" },
			],
		]);
		const press = partRule(await compile(".part { @a data-row-press; }"));
		expect(ownDeclarations(press)).toEqual({});
		expect(
			[...nestedRules(press)].map(([selector, rule]) => [selector, ownDeclarations(rule)]),
		).toEqual([["&:active", { "--data-row-tint": "var(--color-component-hover)" }]]);
		// What covers the row paints the tint as a fill, which a part's own
		// transition times and forced colours paint as the page.
		expect(await paintOf("data-row-tint")).toEqual({
			"background-color": "var(--data-row-tint, transparent)",
		});
	});

	it("draws a chip's box from variables that a part with sizes sets", async () => {
		expect(await paintOf("chip-box")).toEqual({
			"--chip-height": "20px",
			"--chip-room": "6px",
			"--chip-corner": "var(--rounded-sm)",
			"block-size": "var(--chip-height)",
			"padding-inline": "var(--chip-room)",
			"border-radius": "var(--chip-corner)",
		});
	});
});

describe("the forced-colours palette", () => {
	it("keeps an edge in the colour of text, inside the box, on a part only a fill or a lift sets apart", async () => {
		const rule = partRule(await compile(".part { @a forced-edge; }"));
		expect(ownDeclarations(rule)).toEqual({});
		expect(nestedRules(rule).size).toBe(0);
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual({
			outline: "1px solid CanvasText",
			"outline-offset": "-1px",
		});
	});

	it("greys the ink of a refusal in the palette's own grey", async () => {
		const rule = partRule(await compile(".part { @a control-disabled; }"));
		expect(ownDeclarations(rule)).toEqual({
			color: "var(--color-disabled-foreground)",
			cursor: "not-allowed",
		});
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual({
			color: "GrayText",
		});
		// And so does every state that applies it.
		const trigger = nestedRules(partRule(await compile(".part { @a trigger-control; }")));
		expect(ownDeclarations(nestedAtRule(trigger.rule(REFUSED), "(forced-colors: active)"))).toEqual(
			{
				color: "GrayText",
			},
		);
	});
});

describe("choice-label", () => {
	it("names a choice in the secondary ink, and changes only the ink when the choice is made", async () => {
		const label = await paintOf("choice-label");
		expect(label).toMatchObject(
			await paintOf("font-sans text-body-sm font-medium text-secondary-foreground"),
		);
		expect(label.transition).toBe("color var(--duration-fast) var(--ease-standard)");
		expect(await paintOf("choice-label-checked")).toEqual(await paintOf("text-primary-foreground"));
	});
});

describe("option-indicator", () => {
	it("marks the chosen row 8px in from its end in the secondary ink, sized to its mark, and greys in a row that refuses", async () => {
		const rule = partRule(await compile(".part { @a option-indicator; }"));
		expect(ownDeclarations(rule)).toEqual(
			await paintOf(
				"absolute end-2 top-1/2 -translate-y-1/2 inline-flex items-center justify-center size-4 text-secondary-foreground",
			),
		);
		const states = nestedRules(rule);
		expect(ownDeclarations(states.rule("& > svg"))).toEqual(await paintOf("size-full"));
		// The row that refuses is the one `option-row` greys, the mark's own, and
		// the mark takes the grey of its words: in forced colours, `GrayText`.
		const refused = states.rule("[data-disabled] > &");
		expect(ownDeclarations(refused)).toEqual(await paintOf("control-disabled"));
		expect(ownDeclarations(nestedAtRule(refused, "(forced-colors: active)"))).toEqual({
			color: "GrayText",
		});
	});
});

describe("option-row", () => {
	it("fills the row a key would take, greys a refusal, and rings the mark in forced colours", async () => {
		const rule = partRule(await compile(".part { @a option-row; }"));
		const states = nestedRules(rule);
		expect(ownDeclarations(states.rule("&[data-active]"))).toEqual(
			await paintOf("bg-transparent-hover"),
		);
		expect(ownDeclarations(states.rule("&[data-disabled]"))).toEqual(
			await paintOf("control-disabled"),
		);
		// The mark is `popup-row-marked`, whose forced colours ride inside it.
		const forced = nestedAtRule(states.rule("&[data-active]"), "(forced-colors: active)");
		expect(ownDeclarations(forced)).toMatchObject({
			...(await paintOf("focus-ring")),
			"outline-offset": "-2px",
		});
		expect(ownDeclarations(nestedAtRule(rule, "(pointer: coarse)"))).toEqual(
			await paintOf("min-h-10"),
		);
	});
});

describe("the button looks", () => {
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
		const rule = partRule(await compile(`.part { @a ${look}; }`));
		expect(ownDeclarations(rule)).toMatchObject(await paintOf("paint-transition"));
		const states = nestedRules(rule);
		expect(ownDeclarations(states.rule(`&:hover${PRESSABLE}`))).toEqual(await paintOf(hover));
		expect(ownDeclarations(states.rule(`&:active${PRESSABLE}`))).toEqual(await paintOf(active));
		expect(ownDeclarations(states.rule(REFUSED))).toEqual(await paintOf(refused));
	});

	it("keeps the primary button's edge in forced colours, which drop its fill", async () => {
		const rule = partRule(await compile(".part { @a primary-control; }"));
		expect(ownDeclarations(rule)).toMatchObject(
			await paintOf("bg-inverted-solid text-on-inverted-foreground"),
		);
		expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)"))).toEqual({
			outline: "1px solid ButtonText",
			"outline-offset": "-1px",
		});
	});

	it.each(["primary-control", "tertiary-control", "transparent-control"])(
		"%s names its states rather than spelling them",
		(look) => {
			expect(utilityBody(look)).not.toContain("&:");
		},
	);

	it("sizes a control 24, 28 or 32px, with its corner and its mark", async () => {
		const heights = await Promise.all(
			["control-sm", "control-md", "control-lg"].map(async (size) => {
				const rule = partRule(await compile(`.part { @a ${size}; }`));
				expect(nestedRules(rule).has("& > svg"), size).toBe(true);
				return ownDeclarations(rule)["--control-size"];
			}),
		);
		expect(heights).toEqual([
			(await paintOf("h-6")).height,
			(await paintOf("h-7")).height,
			(await paintOf("h-8")).height,
		]);
	});

	it("states each size once, as `--control-size`, under a finger too, which a square control reads", async () => {
		const finger = (await paintOf("h-10")).height;
		for (const size of ["control-sm", "control-md", "control-lg"]) {
			const rule = partRule(await compile(`.part { @a ${size}; }`));
			expect(ownDeclarations(rule).height, size).toBe("var(--control-size)");
			if (size === "control-sm") continue;
			const coarse = ownDeclarations(nestedAtRule(rule, "(pointer: coarse)"));
			expect(coarse, size).toEqual({ "--control-size": finger });
		}
		expect(await paintOf("control-square")).toEqual({
			"inline-size": "var(--control-size)",
			padding: "0",
			flex: "none",
		});
	});

	it("keeps an edge in forced colours on every look that draws a box, and none on the transparent one", async () => {
		const edge = partRule(await compile(".part { @a forced-button-edge; }"));
		expect(ownDeclarations(edge)).toEqual({});
		const forced = ownDeclarations(nestedAtRule(edge, "(forced-colors: active)"));
		expect(forced).toEqual({ outline: "1px solid ButtonText", "outline-offset": "-1px" });
		for (const look of ["primary-control", "tertiary-control", "trigger-control"]) {
			const rule = partRule(await compile(`.part { @a ${look}; }`));
			expect(ownDeclarations(nestedAtRule(rule, "(forced-colors: active)")), look).toEqual(forced);
		}
		const transparent = partRule(await compile(".part { @a transparent-control; }"));
		const atRules = (transparent.nodes ?? []).flatMap((node) =>
			node.type === "atrule" ? [normal(node.params)] : [],
		);
		expect(atRules).not.toContain("(forced-colors: active)");
	});

	it("times paint and the press in one list a part can extend", async () => {
		const paint = await paintOf("paint-transition");
		expect(paint.transition).toBe("var(--paint-transition)");
		expect(paint["--paint-transition"]).toMatch(/background-color var\(--duration-fast\)/);
		expect(paint["--paint-transition"]).toMatch(/scale var\(--duration-normal\)/);
	});

	it("gives under a press, and not for a person who asked for less motion, by either trigger", async () => {
		const root = await compile(".part { @a press-give; }");
		const states = nestedRules(partRule(root));
		expect(ownDeclarations(states.rule(`&:active${PRESSABLE}`))).toEqual({
			scale: "var(--press-scale, 0.97)",
		});
		// The rules that turn the give off, by what turns them on: the system's
		// query, or the app's attribute.
		const still: string[] = [];
		root.walkRules((rule) => {
			const trigger = underReducedMotion(rule);
			if (trigger !== null && ownDeclarations(rule)["--press-scale"] === "1") still.push(trigger);
		});
		expect(still.sort()).toEqual(["attribute", "media"]);
	});
});

describe("loader-mark", () => {
	it("turns the mark over once and then one spoke of eight at a time", async () => {
		const root = await compile(".part { @a loader-mark; }");
		expect(ownDeclarations(partRule(root))).toEqual({
			...(await paintOf("animate-turn")),
			scale: "-1 1",
		});
		let keyframes = "";
		root.walkAtRules("keyframes", (rule) => {
			if (rule.params === "turn") keyframes = rule.toString();
		});
		expect(keyframes).toMatch(/rotate: 360deg/);
		const animations: string[] = [];
		root.walkDecls("--animate-turn", (decl) => {
			animations.push(decl.value);
		});
		expect(animations).toContain("turn 800ms steps(8) infinite");
	});
});

describe("the named states", () => {
	// The one place the suite spells a state's selector out: every other test
	// reads REFUSED, PRESSABLE and CHOSEN off the variants themselves.
	it("put a skin's or an app's class under the refusal every button look reads", async () => {
		const refused = REFUSED;
		expect(refused).toBe('&:is(:disabled, [data-disabled], [aria-disabled="true"])');
		for (const look of [
			"trigger-control",
			"primary-control",
			"tertiary-control",
			"transparent-control",
		]) {
			expect(nestedRules(partRule(await compile(`.part { @a ${look}; }`))).has(refused), look).toBe(
				true,
			);
		}
		expect(await stateOf("hover:pressable")).toBe(
			'&:hover:not(:disabled, [data-disabled], [aria-disabled="true"])',
		);
		const transparent = nestedRules(partRule(await compile(".part { @a transparent-control; }")));
		expect(transparent.has(await stateOf("hover:pressable"))).toBe(true);
		expect(transparent.has(await stateOf("active:pressable"))).toBe(true);
	});

	it("are spelled once, by the variant that names them, and every look applies them", async () => {
		// The list the refusal reads, as `refused` writes it inside `:is()`.
		const list = REFUSED.slice("&:is(".length, -1);
		expect(SHARED.customUtilities.filter(({ body }) => body.includes(list))).toEqual([]);
		const trigger = nestedRules(partRule(await compile(".part { @a trigger-control; }")));
		expect(trigger.has(`&:hover${PRESSABLE}`)).toBe(true);
		expect(trigger.has(REFUSED)).toBe(true);
	});

	it("reach a part of a skin as they reach a utility of the theme", async () => {
		const root = await compile(".part { @a refused:control-disabled; }");
		expect(ownDeclarations(partRule(root, `.part${REFUSED.slice(1)}`))).toEqual(
			await paintOf("control-disabled"),
		);
	});
});

describe("every utility of the theme", () => {
	// Read from the shared controls' own `@utility` blocks, so a utility added
	// there is checked by being added.
	const UTILITIES = SHARED.customUtilities.map(({ name }) => name);

	it("is read from the controls the theme imports", () => {
		expect(UTILITIES).toContain("field-control");
	});

	it.each(UTILITIES)("%s compiles with no warning", async (utility) => {
		// Its own compile, for the warnings: a colour a nested state reads must
		// not be measured as text for RI-1106, and every class it applies has to
		// resolve against the theme alone. The one warning, that no sources were
		// scanned (RI-1401), is this test's own setup, not the utility's.
		const run = await runPostcss(afterTheme(THEME, `.part { @a ${utility}; }`), {
			cwd: dirname(THEME),
			sources: [],
		});
		expect(run.codes, run.warnings.join("\n")).toEqual(["RI-1401"]);
	});
});
