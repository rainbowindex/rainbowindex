/**
 * `@custom` (directives/custom.ts): a variant named by its prelude, written as
 * an inline selector list or as one block around `@slot`.
 */

import { describe, expect, it } from "vitest";
import { parseCustomVariantDirective } from "../../src/directives/custom.js";
import { hearing } from "../helpers/diagnostics.js";
import { readTheme, themeOf } from "../helpers/theme.js";

/** `@custom <prelude> { <body> }` as its parser reads it, and what it reported. */
function variantOf(body: string, prelude: string | undefined = "v") {
	const {
		value: parsed,
		warnings,
		codes,
	} = hearing((report) => parseCustomVariantDirective(body, prelude, report));
	return { parsed, warnings, codes };
}

describe("an @custom variant", () => {
	it("reads an inline selector list from its prelude", () => {
		expect(variantOf("", "hocus (&:hover, &:focus)")).toMatchObject({
			parsed: { kind: "selector", name: "hocus", selector: "&:hover, &:focus" },
			codes: [],
		});
	});

	it("is refused without a name, and says so (RI-1017)", () => {
		// It used to be dropped without a word: a directive the author can see in
		// the file and the theme does not hold. (This test passed `undefined` to
		// `variantOf`, whose default prelude then named the variant `v`.)
		const read = hearing((report) =>
			parseCustomVariantDirective("&:hover { @slot; }", undefined, report),
		);
		expect(read.value).toBeNull();
		expect(read.codes).toEqual(["RI-1017"]);
	});

	it.each([
		["a name alone", "", "hocus"],
		["empty parentheses", "", "hocus ( )"],
		["an empty block", " /* nothing yet */ ", "hocus"],
	])("is refused with %s, which holds no selector (RI-1052)", (_label, body, prelude) => {
		expect(variantOf(body, prelude)).toMatchObject({
			parsed: null,
			warnings: ['[RI-1052] @custom "hocus" has no selector. The variant was skipped.'],
		});
	});

	it("refuses a name with a capital (RI-1017)", () => {
		const { parsed, codes } = variantOf("&:hover { @slot; }", "Hocus");
		expect(parsed).toBeNull();
		expect(codes).toEqual(["RI-1017"]);
	});

	it("says what it drops in a stylesheet, too", () => {
		const { theme, codes } = readTheme(
			"@custom hocus;\n@custom focusy ( );\n@custom { &:hover { @slot; } }",
		);
		expect(theme.customVariants).toEqual([]);
		expect(codes).toEqual(["RI-1052", "RI-1052", "RI-1017"]);
	});

	it("is a custom variant of the theme", () => {
		expect(themeOf("@custom hocus (&:hover, &:focus);").customVariants).toEqual([
			{ kind: "selector", name: "hocus", selector: "&:hover, &:focus" },
		]);
	});
});

describe("an @custom block: one at-rule around one selector list", () => {
	it.each([
		["a selector", "&:hover { @slot; }", { kind: "selector", name: "v", selector: "&:hover" }],
		[
			"a selector list",
			"&:hover, &:focus { @slot; }",
			{ kind: "selector", name: "v", selector: "&:hover, &:focus" },
		],
		[
			"an at-rule",
			"@media (any-hover: hover) { @slot; }",
			{ kind: "at-rule", name: "v", atRule: "@media (any-hover: hover)" },
		],
		[
			"an at-rule around a selector",
			"@media (any-hover: hover) {\n\t&:hover { @slot; }\n}",
			{ kind: "at-rule", name: "v", selector: "&:hover", atRule: "@media (any-hover: hover)" },
		],
		[
			"several slots, which are one selector list",
			"&:hover { @slot; }\n&:focus { @slot; }",
			{ kind: "selector", name: "v", selector: "&:hover, &:focus" },
		],
		[
			"several slots under an at-rule",
			"@supports (display: grid) { &:hover { @slot } &:focus { @slot } }",
			{
				kind: "at-rule",
				name: "v",
				selector: "&:hover, &:focus",
				atRule: "@supports (display: grid)",
			},
		],
	])("reads %s", (_label, body, expected) => {
		expect(variantOf(body)).toEqual({ parsed: expected, warnings: [], codes: [] });
	});

	it.each([
		["two at-rules", "@media print { @supports (display: grid) { &:hover { @slot; } } }"],
		["no @slot at all", "color: red;"],
		["a block that is not a slot", "&:hover { color: red; }"],
		["a selector list with a part that has no &", ".dark { @slot; } &:focus { @slot; }"],
		["text after the block", "&:hover { @slot; } color: red;"],
		["a bare @slot with nothing around it", "@slot;"],
	])("refuses %s (RI-1052)", (_label, body) => {
		expect(variantOf(body)).toMatchObject({ parsed: null, codes: ["RI-1052"] });
	});

	it("counts the at-rule against the selector limit (RI-1016)", () => {
		const { parsed, codes } = variantOf(
			`@media (min-width: 1px) {\n\t&:is(${".x".repeat(1_000)}) { @slot; }\n}`,
		);
		expect(parsed).toBeNull();
		expect(codes).toEqual(["RI-1016"]);
	});
});

describe("an @custom selector list", () => {
	it.each([
		["the inline form", "", "v (.a, .b)"],
		["one slot", ".a, .b { @slot; }", "v"],
		["one slot under an at-rule", "@media print { .a, .b { @slot; } }", "v"],
		["a list with one part written against &", "", "v (&.a, .b)"],
	])("is refused in %s when a part has no & (RI-1052)", (_label, body, prelude) => {
		// A part with no `&` follows the element, so a suffix lands on the
		// first part alone: `(.a, .b)` would compile `v:p-4` to
		// `.v\:p-4.a, .b`, styling every `.b` on the page. Several slots were
		// already refused for it; every form is, now, in the one judge.
		expect(variantOf(body, prelude)).toMatchObject({ parsed: null, codes: ["RI-1052"] });
	});

	it.each([
		["the inline form", "", "v (&.a, &.b)"],
		["one compound with no &", "", "v (.a)"],
		["a list inside :is()", "", "v (:is(.a, .b))"],
		["an at-rule with a comma", "", "v (@media print, screen)"],
	])("is read in %s when every part says where the rule goes", (_label, body, prelude) => {
		expect(variantOf(body, prelude).codes).toEqual([]);
	});
});
