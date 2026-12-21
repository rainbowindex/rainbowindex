/**
 * The compile loop (engine/index.ts): a class list in, one rule per class that
 * resolves, in cascade order, with what the classes read — colour stops, the
 * `@keyframes` and `@property` blocks — carried beside the rules, and every
 * problem reported on the result it belongs to.
 */

import { describe, expect, it } from "vitest";
import { createCompiler } from "../../src/engine/index.js";
import { collapse } from "../helpers/engine/compiled-css.js";
import { lowered } from "../helpers/kit/css-parse.js";
import { codesOf, throwsDiagnostic, withCode } from "../helpers/kit/diagnostics.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { withFixtures } from "../helpers/engine/theme.js";

/** The fixture palettes and scales: the colours and breakpoints the classes below read. */
const theme = withFixtures(["colors", "scales"]);

describe("a class compiles to one rule", () => {
	it.each<[string, string[], string[]?]>([
		["flex", [".flex", "display: flex"]],
		["p-4", ["padding", "calc(4 * var(--spacing))"]],
		["text-error-500", ["color", "var(--color-error-500)"]],
		["p-4!", ["!important"]],
		["p-[13px]", ["13px"]],
		// The physical infix writes the physical property, not the logical one.
		["pl-physical-4", ["padding-left"], ["padding-inline"]],
		["rounded-tl-physical-4", ["border-top-left-radius"], ["border-start-start-radius"]],
		// One of each family of variant.
		["hover:text-error-500", [":hover"]],
		["sm:flex", ["@media (min-width:"]],
		["dark:bg-black", ["prefers-color-scheme: dark"]],
		["data-[state=open]:flex", ["[data-state=open]"]],
		["aria-disabled:opacity-50", ['[aria-disabled="true"]']],
		["has-[input:focus]:border-info-500", [":has(input:focus)"]],
		["not-disabled:opacity-100", [":not(:disabled)"]],
		["not-disabled:hover:bg-theme-600", [":not(:disabled)", ":hover"]],
		["group-hover:underline", [".group:hover"]],
		["group-focus:opacity-100", [".group:focus"]],
		["@sm:flex", ["@container"]],
		["@sidebar/sm:p-4", ["@container sidebar"]],
		["starting:opacity-0", ["@starting-style"]],
		["portrait:flex", ["orientation: portrait"]],
		["before:content-none", ["::before"]],
		["placeholder:text-storm-400", ["::placeholder"]],
	])("%s", (cls, present, absent = []) => {
		const { rules, codes } = compileClasses([cls], theme);
		expect(codes).toEqual([]);
		expect(rules).toHaveLength(1);
		for (const text of present) expect(rules[0].css).toContain(text);
		for (const text of absent) expect(rules[0].css).not.toContain(text);
	});

	it("once, however often the class is listed", () => {
		expect(compileClasses(["flex", "flex", "flex"], theme).rules).toHaveLength(1);
	});

	it("for every class of a list", () => {
		const classes = [
			"flex",
			"items-center",
			"justify-between",
			"p-4",
			"gap-2",
			"bg-white",
			"text-black",
			"rounded-4",
			"shadow-none",
		];
		const { rules, codes } = compileClasses(classes, theme);
		expect(codes).toEqual([]);
		expect(rules).toHaveLength(classes.length);
	});
});

describe("a class that compiles to no rule", () => {
	it.each([
		"nonexistent-utility",
		// A misspelling: an unknown utility is silent (RI-1001 is reserved, never said).
		"fex",
		// A token from markup that only looks like a class.
		"lessons[activeIndex-1]",
	])("%s, which no utility answers, says nothing", (cls) => {
		const { rules, codes } = compileClasses([cls], theme);
		expect(rules).toEqual([]);
		expect(codes).toEqual([]);
	});

	it("is reported for a variant nothing answers, with RI-1004", () => {
		const result = compileClasses(["group-xyz:flex"], theme);
		expect(result.rules).toEqual([]);
		expect(result.codes).toEqual(["RI-1004"]);
		expect(withCode(result, "RI-1004")).toEqual([expect.stringContaining('"group-xyz"')]);
	});
});

describe("the order of the rules", () => {
	it("is the cascade order, whatever order the classes came in", () => {
		// Layout, then spacing, then colour.
		const order = [".flex", ".p-4", ".text-error-500"];
		expect(compileClasses(["text-error-500", "flex", "p-4"], theme).selectors).toEqual(order);
		expect(compileClasses(["p-4", "text-error-500", "flex"], theme).selectors).toEqual(order);
	});
});

describe("a bare string", () => {
	it("is split at whitespace, not iterated per character", () => {
		const { selectors } = compileClasses("flex  p-4\n\thover:underline", theme);
		expect(selectors).toEqual([".flex", ".p-4", ".hover\\:underline:hover"]);
	});

	it("compiles to nothing when it is empty or only whitespace", () => {
		expect(compileClasses("", theme).rules).toEqual([]);
		expect(compileClasses("  \n\t ", theme).rules).toEqual([]);
	});
});

describe("CompilationResult", () => {
	// Assembly (compile/assembly.ts) places the rules, the `@keyframes` and the
	// `@property` blocks among the other sections itself, so each is carried
	// apart from the others rather than pre-rendered into one string.
	it("carries each class's rule", () => {
		const { css } = compileClasses(["flex", "p-4"], theme);
		expect(css).toContain(".flex");
		expect(css).toContain(".p-4");
	});

	it("carries the @keyframes the classes read", () => {
		const result = compileClasses(["animate-in", "fade-in", "zoom-in-95"], theme);
		expect(result.keyframes.some((k) => k.includes("@keyframes enter"))).toBe(true);
	});

	it("carries the @property blocks the classes read", () => {
		const result = compileClasses(["animate-in"], theme);
		expect(result.properties.some((p) => p.includes("@property --ri-enter-opacity"))).toBe(true);
	});

	it("records the colour stops the classes read, by their whole names", () => {
		const result = compileClasses(["text-error-500", "bg-info-200"], theme);
		expect(result.usedColorNames).toEqual(new Set(["error-500", "info-200"]));
	});

	it("carries nothing for no classes", () => {
		const result = compileClasses([], theme);
		expect(result.rules).toEqual([]);
		expect(result.keyframes).toEqual([]);
		expect(result.properties).toEqual([]);
	});
});

describe("a compiler", () => {
	it("refuses a class list it cannot iterate, and a theme that is not one (RI-2008, RI-2007)", () => {
		const compiler = createCompiler();
		expect(() => compiler.compile(null as never, theme)).toThrow(
			throwsDiagnostic("RI-2008", "compile() got a class list that isn't iterable"),
		);
		expect(() => compiler.compile(["flex"], null as never)).toThrow(
			throwsDiagnostic("RI-2007", "compile() got a theme that isn't an object"),
		);
	});

	it("reads every class as authored when the caller names none", () => {
		const compiler = createCompiler();
		expect(codesOf(compiler.compile(["p-[1px;2px]"], theme))).toEqual(["RI-1002"]);
		const authored = new Set(["flex"]);
		expect(codesOf(compiler.compile(["p-[1px;2px]"], theme, { authored }))).toEqual([]);
	});

	it("keeps what each call compiled and reported to that call's result", () => {
		// Two compilers against one theme share its per-class memo by design
		// (engine/class-entry.ts); a result holds its own classes and warnings only.
		const first = createCompiler().compile(["flex", "p-4"], theme);
		const second = createCompiler().compile(["grid", "m-8", "hovr:p-4"], theme);
		expect(first.rules.map((r) => r.selector).sort()).toEqual([".flex", ".p-4"]);
		expect(second.rules.map((r) => r.selector).sort()).toEqual([".grid", ".m-8"]);
		expect(first.diagnostics).toEqual([]);
		expect(codesOf(second)).toEqual(["RI-1004"]);
	});
});

describe("a class's child rules", () => {
	/** The emitted stylesheet with nesting flattened, as a browser resolves it, whitespace collapsed. */
	function flattened(classNames: string[]): string {
		const code = compileClasses(classNames, theme).css;
		// Chrome 100 predates CSS nesting, so lightningcss has to resolve `&`.
		return collapse(lowered(code, { chrome: 100 << 16 }));
	}

	it("add no specificity, so a class on the child wins", () => {
		// Bare, `.space-y-4 > :not(:last-child)` is (0,2,0) and beat the child's
		// own `mb-8`, `border-0` or `border-blue-500` at (0,1,0). Inside
		// `:where()` it is (0,0,0), as in Tailwind.
		const css = flattened([
			"space-y-4",
			"space-x-reverse",
			"divide-y-2",
			"divide-dashed",
			"divide-[red]",
		]);
		for (const cls of [
			"space-y-4",
			"space-x-reverse",
			"divide-y-2",
			"divide-dashed",
			"divide-\\[red\\]",
		]) {
			expect(css).toContain(`:where(.${cls} > :not(:last-child)) {`);
		}
		expect(css).not.toMatch(/(^|[ },])\.(space|divide)[^ ]* > :not/);
	});

	it("stay at zero specificity under a variant", () => {
		expect(flattened(["hover:space-x-2"])).toContain(
			":where(.hover\\:space-x-2:hover > :not(:last-child)) {",
		);
	});
});
