/**
 * The compile loop's cost grows with the number of distinct classes it
 * compiles, and no faster: a guard against a step that is quadratic in the
 * class list.
 *
 * Every class here is distinct — its own arbitrary value — and every timed run
 * compiles against a theme object of its own, so the per-(theme, class) memo
 * (engine/class-entry.ts) serves none of them: what is timed is the work of
 * compiling each class, not of looking it up.
 */

import { describe, expect, it } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { expectLinear } from "../helpers/kit/linear.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { themeOf } from "../helpers/engine/theme.js";

/** No breakpoint ships, so the theme declares the one the responsive classes name. */
const theme = themeOf("@breakpoint { sm: 40rem; }");

/**
 * `n` distinct classes of each kind a list is made of — a spacing, a variant on
 * one, a responsive one and a colour — each with its own value.
 */
const classes = (n: number): string[] =>
	Array.from({ length: n }, (_, i) => [
		`p-[${i + 1}px]`,
		`hover:m-[${i + 1}px]`,
		`sm:rounded-[${i + 1}px]`,
		`bg-[#${(i + 1).toString(16).padStart(6, "0")}]`,
	]).flat();

describe("the compile loop's cost", () => {
	it("is timed over classes that each compile to a rule", () => {
		const { rules, codes } = compileClasses(classes(50), theme);
		expect(codes).toEqual([]);
		expect(rules).toHaveLength(200);
	});

	it("grows linearly with the number of distinct classes", () => {
		expectLinear(
			"compiling n distinct classes",
			classes,
			(list) => createCompiler().compile(list, { ...theme }),
			250,
		);
	});
});
