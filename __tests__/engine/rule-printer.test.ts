/**
 * How a class's rule is printed (engine/rule-printer.ts, on src/css/print.ts),
 * pinned here and in the golden fixtures, so a suite about what a class means
 * reads its rule by shape (`ruleShape`, helpers/engine/rules.ts) and a change of
 * layout touches only these.
 *
 * And which colours a class writes as text — what the RI-1106 contrast check
 * reads (theme/color/contrast.ts) — is read off the declarations the class's rule
 * prints. Each declaration ends where it ends in the rule: a `color:` reads its
 * own value, not the declarations printed after it.
 */

import { describe, expect, it } from "vitest";
import { compileClasses, compiledRuleText } from "../helpers/engine/rules.js";
import { themeText } from "../helpers/engine/shipped-styles.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";

describe("a class's rule, as printed", () => {
	it("is a block on its selector, a declaration a line, indented two spaces", () => {
		expect(compiledRuleText("[color:red]!")).toBe(
			".\\[color\\:red\\]\\! {\n  color: red !important;\n}",
		);
	});

	it("puts a pseudo-class variant on the selector", () => {
		expect(compiledRuleText("hover:flex")).toBe(".hover\\:flex:hover {\n  display: flex;\n}");
	});

	it("writes the at-rules a variant wraps around it flush around the rule", () => {
		expect(compiledRuleText("[@media(width>=123px)]:flex")).toBe(
			"@media(width>=123px) {\n.\\[\\@media\\(width\\>\\=123px\\)\\]\\:flex {\n  display: flex;\n}\n}",
		);
	});

	it("indents a block nested in the rule one level further", () => {
		expect(compileClasses(["zz"], "@utility zz { color: red; &:hover { color: blue; } }").css).toBe(
			".zz {\n  color: red;\n  &:hover {\n    color: blue;\n  }\n}",
		);
	});
});

describe("the colours a class writes as text", () => {
	it("are its `color:` declarations' alone", () => {
		const result = compileClasses(
			["zz"],
			"@color { ink2: 0.2 250; ring2: 0.2 30; fill2: 0.2 120; }\n@utility zz { color: var(--color-ink2-900); outline: 2px solid var(--color-ring2-500); &:hover { background-color: var(--color-fill2-100); } }",
		);
		expect([...result.usedTextColorNames]).toEqual(["ink2-900"]);
	});

	it("leave a class that writes `color` before a fill out of RI-1106 for that fill", async () => {
		const { codes } = await compileStylesheet(
			`${themeText()}\n@utility zz { color: red; &:focus-visible { outline: 2px solid var(--color-accent-border-focus); } }\n.part { @apply zz; }\n`,
		);
		expect(codes).not.toContain("RI-1106");
	});
});
