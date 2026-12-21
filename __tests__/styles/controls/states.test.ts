/**
 * The named states of the controls (src/styles/controls/states.css): each a
 * variant spelled once, which every control and a skin's own classes apply
 * by name, so a state a part answers is decided in one place.
 */

import { describe, expect, it } from "vitest";
import { nestedRules, ownDeclarations } from "../../helpers/engine/compiled-css.js";
import {
	CHOSEN,
	compiled,
	namedState,
	PRESSABLE,
	paintOf,
	part,
	REFUSED,
	SHARED,
	topRule,
} from "./reader.js";

/** The button looks, each of which reads the refusal. */
const LOOKS = ["trigger-control", "primary-control", "tertiary-control", "transparent-control"];

describe("the named states", () => {
	// The one place the suites spell a state's selector out: every other test
	// reads REFUSED, PRESSABLE and CHOSEN off the variants themselves.
	it("put a skin's or an app's class under the refusal every button look reads", async () => {
		expect(REFUSED).toBe('&:is(:disabled, [data-disabled], [aria-disabled="true"])');
		for (const look of LOOKS) {
			expect(nestedRules(await part(look)).has(REFUSED), look).toBe(true);
		}
		expect(await namedState("hover:pressable")).toBe(
			'&:hover:not(:disabled, [data-disabled], [aria-disabled="true"])',
		);
		const transparent = nestedRules(await part("transparent-control"));
		expect(transparent.has(await namedState("hover:pressable"))).toBe(true);
		expect(transparent.has(await namedState("active:pressable"))).toBe(true);
	});

	it("are spelled once, by the variant that names them, and every look applies them", async () => {
		// The list the refusal reads, as `refused` writes it inside `:is()`.
		const list = REFUSED.slice("&:is(".length, -1);
		expect(SHARED.customUtilities.filter(({ body }) => body.includes(list))).toEqual([]);
		const trigger = nestedRules(await part("trigger-control"));
		expect(trigger.has(`&:hover${PRESSABLE}`)).toBe(true);
		expect(trigger.has(REFUSED)).toBe(true);
	});

	it("reach a part of a skin as they reach a utility of the theme", async () => {
		const root = await compiled(".part { @a refused:control-disabled; }");
		expect(ownDeclarations(topRule(root, `.part${REFUSED.slice(1)}`))).toEqual(
			await paintOf("control-disabled"),
		);
	});

	it("name the chosen one of a set as the parts write it, pressed or checked", async () => {
		const probe = topRule(
			await compiled("@utility probe { @a chosen:block; }\n.part { @a probe; }"),
		);
		expect([...nestedRules(probe).keys()]).toEqual([CHOSEN]);
	});
});
