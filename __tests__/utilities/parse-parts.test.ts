/**
 * The parse carries its value's arbitrary split (`ParsedUtility.parts`): the
 * hint wherever it was written, the value inside, the `/modifier`. The hint is
 * read once: the parser takes it off the value it keeps, so nothing past the
 * parser reads a second one. The engine's value predicates read the split, and
 * `ri()` takes the written value apart the same way (vocabulary/arbitrary.ts),
 * so neither hands a predicate a hint beside a value.
 */

import { describe, expect, it } from "vitest";
import { printDeclaration } from "../../src/css/print.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { riFor } from "../helpers/engine/merge.js";
import { compileClasses, ruleShape } from "../helpers/engine/rules.js";
import { shippedDefaults } from "../helpers/engine/theme.js";

/** `ri()` bound to the shipped defaults, so no merge here reads what another suite published. */
const ri = riFor();

describe("the parse's split of an arbitrary value", () => {
	it("holds the hint the parser took off, for both spellings", () => {
		expect(parseUtility("border-[length:1rem]").parts).toEqual({
			hint: "length",
			written: "1rem",
			modifier: null,
			empty: false,
		});
		expect(parseUtility("bg-(color:--x)/50").parts).toEqual({
			hint: "color",
			written: "var(--x)",
			modifier: "50",
			empty: false,
		});
	});

	it("holds the hint of a value behind a `/modifier`, and takes it off the value", () => {
		const parsed = parseUtility("bg-[color:red]/50");
		expect(parsed.value).toBe("[red]/50");
		expect(parsed.parts).toEqual({ hint: "color", written: "red", modifier: "50", empty: false });
	});

	it("is null for a named value", () => {
		expect(parseUtility("bg-red-500/50").parts).toBeNull();
		expect(parseUtility("flex").parts).toBeNull();
	});

	it("reads one hint: what follows it is the value, on both layers", () => {
		// `color` is the hint and `foo:bar` the colour, as written. The value was
		// once unwrapped a second time, which read `foo` as a hint naming no type:
		// the compiler emitted nothing while `ri()`, which reads one hint, claimed
		// the colour and dropped the `bg-white` beside it.
		const compiled = compileClasses(["bg-[color:foo:bar]"], shippedDefaults(), {
			authored: new Set(["bg-[color:foo:bar]"]),
		});
		expect(compiled.warnings).toEqual([]);
		expect(compiled.css).toContain("background-color: foo:bar");
		expect(ri("bg-white bg-[color:foo:bar]")).toBe("bg-[color:foo:bar]");
	});

	it("leaves the colons of an arbitrary property's value to the value", () => {
		expect(ruleShape("[--x:a:b]").declarations).toEqual([printDeclaration("--x", "a:b")]);
	});

	it("reads a hinted value one way in the compiler and in ri()", () => {
		expect(ruleShape("border-[length:var(--x)]").declarations).toEqual([
			printDeclaration("border-width", "var(--x)"),
		]);
		expect(ruleShape("border-[color:var(--x)]").declarations).toEqual([
			printDeclaration("border-color", "var(--x)"),
		]);
		// A width and a colour: ri() keeps both, as the two rules both apply.
		expect(ri("border-[length:var(--x)] border-[color:var(--x)]")).toBe(
			"border-[length:var(--x)] border-[color:var(--x)]",
		);
	});
});
