/**
 * A class's output as a tree, and the walks over it (cascade/tree.ts): `!`,
 * a custom body's `var(--value)` and `/alpha`, and the cascade key all read a
 * result through them, and none may write through to a result a cache holds.
 */

import { describe, expect, it } from "vitest";
import { withAlpha, withValue } from "../../src/utilities/custom-suffix.js";
import { forEachDeclaration, mapDeclarations } from "../../src/cascade/tree.js";
import type { DeclarationTree, UtilityResult } from "../../src/utilities/result.js";

/** A result with one nested block under another, frozen so a write through it throws. */
function frozenTree(): UtilityResult {
	return Object.freeze({
		declarations: Object.freeze([{ property: "color", value: "var(--value)" }]),
		nested: Object.freeze([
			Object.freeze({
				selector: "&:hover",
				declarations: Object.freeze([
					{ property: "text-shadow", value: "0 1px var(--ri-text-shadow-color, rgb(0 0 0 / 0.1))" },
				]),
				nested: Object.freeze([
					Object.freeze({
						selector: "@media (width >= 40rem)",
						declarations: Object.freeze([{ property: "margin", value: "var(--value)" }]),
						nested: Object.freeze([]),
					}),
				]),
			}),
		]),
	}) as unknown as UtilityResult;
}

describe("forEachDeclaration", () => {
	it("visits a level's own declarations first, then each nested block's, in order", () => {
		const seen: string[] = [];
		forEachDeclaration(frozenTree(), ({ property }) => seen.push(property));
		expect(seen).toEqual(["color", "text-shadow", "margin"]);
	});
});

describe("mapDeclarations", () => {
	it("rewrites every declaration into a copy, and leaves the tree it read alone", () => {
		const tree = frozenTree();
		const marked = mapDeclarations(tree, (d) => ({ ...d, important: true }));
		const flags: unknown[] = [];
		forEachDeclaration(marked, (d) => flags.push(d.important));
		expect(flags).toEqual([true, true, true]);
		expect(marked.nested[0].selector).toBe("&:hover");
		expect(marked.nested[0].nested[0].selector).toBe("@media (width >= 40rem)");
		// The frozen original would have thrown on a write; it still reads unmarked.
		expect(tree.declarations[0].important).toBeUndefined();
	});

	it("keeps the other fields of a result", () => {
		const result: UtilityResult = {
			declarations: [{ property: "margin-inline-start", value: "1rem" }],
			nested: [],
			nestedSelector: ":where(& > :not(:last-child))",
		};
		const mapped = mapDeclarations(result, (d) => d);
		expect(mapped).toEqual(result);
		expect(mapped.declarations).not.toBe(result.declarations);
	});
});

describe("a custom body's value and alpha", () => {
	const level = (): DeclarationTree => {
		const tree = frozenTree();
		return { declarations: tree.declarations, nested: tree.nested };
	};

	it("substitutes the suffix at every level, as a copy", () => {
		const substituted = withValue(level(), "2rem");
		const values: string[] = [];
		forEachDeclaration(substituted, ({ value }) => values.push(value));
		expect(values).toEqual(["2rem", "0 1px var(--ri-text-shadow-color, rgb(0 0 0 / 0.1))", "2rem"]);
	});

	it("tints the colour slot in the block that reads it, and declares its alpha slot there", () => {
		const tinted = withAlpha(level(), "50%");
		expect(tinted).not.toBeNull();
		expect(tinted?.declarations).toEqual(level().declarations);
		const hover = tinted?.nested[0];
		expect(hover?.declarations[0]).toEqual({ property: "--ri-text-shadow-alpha", value: "50%" });
		expect(hover?.declarations[1].value).not.toBe(level().nested[0].declarations[0].value);
	});

	it("takes no alpha where no colour slot is read", () => {
		expect(
			withAlpha({ declarations: [{ property: "color", value: "red" }], nested: [] }, "50%"),
		).toBeNull();
	});
});
