/**
 * How CSS is written (src/css/print.ts): a declaration, a block, a body
 * indented under its prelude, and an at-rule wrapped around rules already
 * printed. A built stylesheet indents two spaces a level, and one written for
 * its author to keep, one tab.
 */

import { describe, expect, it } from "vitest";
import {
	declarationText,
	printBlock,
	printDeclaration,
	printTokenBlock,
	printTokenDeclaration,
	SOURCE_INDENT,
	wrapBlock,
} from "../../src/css/print.js";

describe("a declaration", () => {
	it("is `name: value`, with ` !important` when it is, and a `;` where a block holds it", () => {
		expect(declarationText("color", "red")).toBe("color: red");
		expect(declarationText("color", "red", true)).toBe("color: red !important");
		expect(printDeclaration("color", "red")).toBe("color: red;");
		expect(printDeclaration("color", "red", true)).toBe("color: red !important;");
		expect(printTokenDeclaration(["--a", "1px"])).toBe("--a: 1px;");
	});
});

describe("a block", () => {
	it("puts each of its body on a line of its own, a nested block indented a level further", () => {
		expect(printBlock(".a", ["color: red;", ".b {\n  x: y;\n}"])).toBe(
			".a {\n  color: red;\n  .b {\n    x: y;\n  }\n}",
		);
	});

	it("keeps a blank line blank, CSS whitespace and all, and indents a line a no-break space holds", () => {
		expect(printBlock(".a", "x: y;\n\t\nz: w;\n\u00a0")).toBe(
			".a {\n  x: y;\n\n  z: w;\n  \u00a0\n}",
		);
	});

	it("indents a tab a level in a stylesheet its author keeps, and ends its opening line with a comment", () => {
		expect(SOURCE_INDENT).toBe("\t");
		expect(printBlock("key", "x: y;", { indent: SOURCE_INDENT, comment: "/* why */" })).toBe(
			"key { /* why */\n\tx: y;\n}",
		);
		expect(printBlock("key", "x: y;", { comment: "" })).toBe("key {\n  x: y;\n}");
	});

	it("writes a token layer one declaration a line", () => {
		expect(
			printTokenBlock(":root", [
				["--a", "1"],
				["--b", "2"],
			]),
		).toBe(":root {\n  --a: 1;\n  --b: 2;\n}");
	});
});

describe("an at-rule wrapped around printed rules", () => {
	it("leaves what it wraps as it stands, unindented", () => {
		expect(wrapBlock("@media print", ".a {\n  x: y;\n}")).toBe(
			"@media print {\n.a {\n  x: y;\n}\n}",
		);
	});
});
