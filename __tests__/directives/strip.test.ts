/**
 * The stylesheet the browser reads (directives/strip.ts): the user's own CSS
 * with every directive, `@reference` and activating import taken out — and
 * nothing else. The stripper reads the stylesheet with the lexer, so a
 * terminator inside a quoted value ends nothing, and a directive named in a
 * comment or a string is text.
 */

import { describe, expect, it } from "vitest";
import { hasOwnCSSRules, isStrippedAtRule, stripRIDirectives } from "../../src/directives/strip.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";

describe("stripRIDirectives", () => {
	const css = [
		'@import "rainbowindex";',
		'@import "./tokens.css";',
		'@reference "../app.css";',
		BRAND_COLOR,
		"@font-face { font-family: X; src: url(x.woff2); }",
		"@preflight off;",
		".card { @apply p-4; }",
		"@media (x) { @spacing { base: 1rem; } h1 { margin: 0; } }",
	].join("\n");

	it("strips the directives, the reference and the activating import, and keeps the rest", () => {
		const stripped = stripRIDirectives(css);
		expect(stripped).not.toContain("@color");
		expect(stripped).not.toContain("@preflight");
		expect(stripped).not.toContain("@spacing");
		expect(stripped).not.toContain("@reference");
		expect(stripped).not.toContain('"rainbowindex"');
		expect(stripped).toContain('@import "./tokens.css";');
		expect(stripped).toContain("@font-face");
		expect(stripped).toContain(".card { @apply p-4; }");
		expect(stripped).toContain("h1 { margin: 0; }");
	});

	it.each([
		['@import "rainbowindex"', ""],
		['.a { color: red }\n@reference "../app.css"', ".a { color: red }"],
	])("strips an at-rule that names a target and ends with the text: %j", (written, stripped) => {
		// Activation reads the target however the rule ends, so the output must not carry it.
		expect(stripRIDirectives(written)).toBe(stripped);
	});

	it("keeps an import of something else, however it ends", () => {
		expect(stripRIDirectives('@import "./tokens.css"')).toBe('@import "./tokens.css"');
	});

	it("leaves a directive's name in prose alone", () => {
		expect(stripRIDirectives("see @color for the palette")).toBe("see @color for the palette");
	});
});

describe("hasOwnCSSRules", () => {
	it("tells a token file from a stylesheet", () => {
		expect(hasOwnCSSRules(`@import "rainbowindex";\n${BRAND_COLOR}`)).toBe(false);
		expect(hasOwnCSSRules(`${BRAND_COLOR}\nh1 { margin: 0; }`)).toBe(true);
		expect(hasOwnCSSRules(`${BRAND_COLOR}\n.card { @apply p-4; }`)).toBe(true);
	});

	it("reads a `{` in a comment or a string as no rule", () => {
		// The stripper keeps comments, since its output is the stylesheet a
		// browser reads, and a `{` was looked for in the text: a token file with a
		// usage comment counted as a stylesheet of its own.
		expect(hasOwnCSSRules(`${BRAND_COLOR}\n/* Usage: .card { @apply bg-brand-500; } */`)).toBe(
			false,
		);
		expect(hasOwnCSSRules(`/* { */\n${BRAND_COLOR}\n@import url("a{b.css");`)).toBe(false);
		expect(hasOwnCSSRules(`/* tokens */\n${BRAND_COLOR}\nh1 { margin: 0; }`)).toBe(true);
	});
});

describe("a directive whose quoted text holds a terminator", () => {
	it.each([
		["a statement whose value holds a semicolon", '@source "a;b";', ""],
		["… with a rule after it", '@source "a;b";\n.keep { color: red; }', ".keep { color: red; }"],
		[
			"a block whose prelude holds a brace",
			'@font "a{b" { weight: 400; }\n.keep { color: red; }',
			".keep { color: red; }",
		],
		[
			"a block whose prelude holds a semicolon",
			'@font "a;b" { weight: 400; }\n.keep { color: red; }',
			".keep { color: red; }",
		],
		[
			"a statement whose value holds a brace",
			'@source "src/**/*.{ts,tsx}";\n.keep { color: red; }',
			".keep { color: red; }",
		],
		["a quoted value left open, to the end of the text", '@source "a;b', ""],
		["… holding a brace", '@source "src/**/*.{ts', ""],
		[
			"a malformed quoted-brace prelude, without the rule after it",
			'@font "a{b"; .keep { color: red; }',
			".keep { color: red; }",
		],
	])("strips %s", (_case, css, expected) => {
		expect(stripRIDirectives(css)).toBe(expected);
	});

	it("leaves directive-shaped text inside a declaration's string untouched", () => {
		const css = `.x { content: "@source 'a;b';"; }`;
		expect(stripRIDirectives(css)).toBe(css);
	});

	it("strips the same text the same way every time it is asked", () => {
		// The patterns are compiled once and shared, so no call may leave one
		// in a state the next call reads.
		const css = '@source "a;b";\n@animate spin { to { transform: rotate(1turn); } }\n.k { x: y; }';
		expect(stripRIDirectives(css)).toBe(".k { x: y; }");
		expect(stripRIDirectives(css)).toBe(".k { x: y; }");
	});
});

/**
 * The strip patterns run forward to the next `{` or `;`, so a directive name
 * written inside a comment matches text well past the comment — usually the
 * real directive that follows it. Skipping that false match resumed the scan
 * after the swallowed opener, which left every directive from there on in the
 * output as invalid CSS. Any comment that documents the theme by naming
 * `@color` or `@font` was enough, and `rainbowindex/tailwind.css` opens with
 * exactly such a header.
 */
describe("a directive named inside a comment", () => {
	it("does not hide the block directive after it", () => {
		expect(stripRIDirectives(`/* palette via @color */\n${BRAND_COLOR.trimEnd()}`)).toBe(
			"/* palette via @color */",
		);
	});

	it("does not hide any of the directives after it", () => {
		const css = [
			"/* uses @color, @text and @shadow */",
			BRAND_COLOR.trimEnd(),
			"@text { body: 1rem, 1.5; }",
			"@shadow { card: 0 1px 2px oklch(0 0 0 / 0.1); }",
			".keep { color: red; }",
		].join("\n");
		// The whole string, because the comment itself names every directive: a
		// `toContain` would pass on the output that kept them.
		expect(stripRIDirectives(css)).toBe(
			"/* uses @color, @text and @shadow */\n\n\n\n.keep { color: red; }",
		);
	});

	it("does not hide the statement directive after it", () => {
		expect(stripRIDirectives('/* see @source */\n@source "src/**/*.tsx";\n.k { x: y; }')).toBe(
			"/* see @source */\n\n.k { x: y; }",
		);
	});

	it("does not hide the activating import after it", () => {
		expect(
			stripRIDirectives('/* start with @import "rainbowindex" */\n@import "rainbowindex";'),
		).toBe('/* start with @import "rainbowindex" */');
	});

	it("is kept as written when it is all there is", () => {
		const css = "/* @color and @text are directives */\n.k { x: y; }";
		expect(stripRIDirectives(css)).toBe(css);
	});

	it("is not shielded by a directive name in a declaration's string either", () => {
		const css = `.x { content: "@color"; }\n${BRAND_COLOR}`;
		expect(stripRIDirectives(css)).toBe('.x { content: "@color"; }');
	});
});

/**
 * The case of an at-rule's name (css/at-rules.ts): the activating `@import` is
 * taken out in any case, a directive only as written.
 */
describe("an at-rule's name, in another case", () => {
	it("takes out an @IMPORT of the package, as it takes out an @import", () => {
		expect(stripRIDirectives('@IMPORT "rainbowindex";\n.a{}')).toBe(".a{}");
	});

	it("names @IMPORT a stripped at-rule, and @Color none", () => {
		expect(isStrippedAtRule("IMPORT")).toBe(true);
		expect(isStrippedAtRule("import")).toBe(true);
		expect(isStrippedAtRule("color")).toBe(true);
		expect(isStrippedAtRule("Color")).toBe(false);
	});
});
