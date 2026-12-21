/**
 * The fields (src/styles/controls/fields.css): the field controls bind each
 * state utility to the attribute a native control or the headless part
 * writes, in nested rules under the selector that applied them.
 *
 * Each binding is checked against the state utility it applies, compiled on
 * its own, so the test holds the selectors to the paint without restating the
 * paint: a theme that redraws `field-hover` redraws the hover of every field,
 * and this still passes.
 */

import { describe, expect, it } from "vitest";
import { nestedAtRule, nestedRules, ownDeclarations } from "../../helpers/engine/compiled-css.js";
import { expectStatesInOrder, paintOf, part, state, statesOf } from "./reader.js";

const READ_WRITE = "&:hover:where(:read-write, button:enabled)";
const FOCUS = '&:is(:focus-visible, [data-state="open"])';
const INVALID = '&[aria-invalid="true"]';
// A field's box holds its hover while its list is open, and rings only for
// keyboard focus with the list shut: the open list marks where the keys are.
const HELD = '&:is(:hover:where(:read-write, button:enabled), [data-state="open"])';
const FOCUSED = '&:focus-visible:where(:not([data-state="open"]))';

describe("field-control", () => {
	it("binds each field state to the attribute a native control writes", async () => {
		const rule = await part("field-control");
		expect(ownDeclarations(rule)).toMatchObject(await paintOf("field-box"));
		const bound: [string, string][] = [
			[HELD, "field-hover"],
			[FOCUSED, "field-focus"],
			[INVALID, "field-invalid"],
			[`${INVALID}${HELD.slice(1)}`, "field-invalid-hover"],
			[`${INVALID}${FOCUSED.slice(1)}`, "field-invalid-focus"],
			["&:disabled", "field-disabled"],
		];
		for (const [selector, utility] of bound) {
			expect(state(rule, selector), selector).toMatchObject(await paintOf(utility));
		}
		// The critical and the grey come after the states they replace.
		expectStatesInOrder(rule, [FOCUSED, INVALID, "&:disabled"]);
	});

	it("gives the placeholder the quiet ink of the state", async () => {
		const rule = await part("field-control");
		expect(state(rule, "&::placeholder")).toEqual({ color: "var(--field-quiet-ink)" });
		const ink = (selector: string) => state(rule, selector)["--field-quiet-ink"];
		expect(ink(INVALID)).toBe("var(--color-critical-placeholder-foreground)");
		expect(ink("&:disabled")).toBe("var(--color-disabled-foreground)");
		expect(await paintOf("field-quiet-ink")).toEqual({
			color: "var(--field-quiet-ink, var(--color-tertiary-foreground))",
		});
	});
});

describe("field-host", () => {
	it("reads a host's states from the field inside it, and only from a field", async () => {
		const rule = await part("field-host");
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
		for (const [selector, utility] of bound) {
			expect(state(rule, selector), selector).toMatchObject(await paintOf(utility));
		}
		expect(nestedRules(rule).has("& :is(input, textarea)::placeholder")).toBe(true);
	});
});

describe("the looks with no box", () => {
	it("draws a ghost field with no box until focus, and rings it in critical while invalid", async () => {
		const ghost = await part("field-ghost");
		expect(state(ghost, FOCUSED)).toMatchObject(
			await paintOf("bg-transparent inset-ring-transparent ring-1 ring-accent-border-focus"),
		);
		expect(state(ghost, `${INVALID}${FOCUSED.slice(1)}`)).toMatchObject(
			await paintOf("ring-critical-border-subtle"),
		);
		expect(state(ghost, "&:disabled")).toEqual(await paintOf("bg-transparent"));

		const inline = await part("field-inline");
		expect(state(inline, `${READ_WRITE}, ${FOCUS}`)).toEqual(await paintOf("bg-transparent-hover"));
	});
});

describe("field-size", () => {
	it("sizes a field from `data-size` on it or on the field it holds, in variables", async () => {
		const rule = await part("field-size");
		expect(ownDeclarations(rule)).toMatchObject({
			"--field-height": "var(--control-height-lg)",
			height: "var(--field-height)",
			"padding-inline": "var(--field-inline-start) var(--field-inline-end)",
		});
		// The field a box holds is its `input` or `textarea` at any depth, as
		// `field-host` reads it, so a field inside a group of its own still sizes
		// the box; under `:where()`, so either way a size weighs one attribute.
		const height = (size: string) =>
			state(
				rule,
				`&:is([data-size="${size}"], :has(:where(input, textarea)[data-size="${size}"]))`,
			)["--field-height"];
		expect([height("sm"), height("md"), height("xl")]).toEqual([
			"var(--control-height-sm)",
			"var(--control-height-md)",
			"var(--control-height-xl)",
		]);

		// A finger gets the touch height at the default size, and leaves the
		// sizes asked for, on the box or on its field.
		const coarse = statesOf(nestedAtRule(rule, "(pointer: coarse)"));
		expect(coarse).toHaveLength(1);
		const [[unsized, touch]] = coarse;
		expect(unsized).toMatch(/^&:not\(\[data-size="sm"\]/);
		expect(unsized).toContain(
			':has(:where(input, textarea):is([data-size="sm"], [data-size="md"], [data-size="xl"]))',
		);
		expect(touch).toEqual({ "--field-height": "var(--touch-height)" });
	});
});
