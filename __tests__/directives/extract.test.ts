/**
 * The directives in a stylesheet, as `extractDirectives` reads them
 * (directives/extract.ts) through the one recognizer (directives/at-rules.ts):
 * which at-rules are directives, where each ends, what its prelude and body
 * are, and what the parser reports with the span of what it is about.
 *
 * The stripper and the Vite pre-pass walk the same recognizer, so a few cases
 * here read a stylesheet through all of them: a comment is a comment to every
 * reader, or a reader's walker is a bug a user can see.
 */

import { describe, expect, it } from "vitest";
import { extractDirectives, MAX_DIRECTIVE_INPUT_SIZE } from "../../src/directives/extract.js";
import { stripRIDirectives } from "../../src/directives/strip.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { codesOf, hearing, withCode } from "../helpers/kit/diagnostics.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";
import { spanned } from "../helpers/kit/spans.js";
import { ownEntries } from "./kit.js";

/** What the parser extracts from `css`, and every diagnostic it reported, in order. */
function extracted(css: string) {
	const {
		value: directives,
		found: diagnostics,
		...said
	} = hearing((report) => extractDirectives(css, report));
	return { directives, diagnostics, ...said };
}

describe("a directive", () => {
	it.each([
		[BRAND_COLOR, { type: "color", body: "brand: 0.18 330;" }],
		['@font { sans: "Inter" from google; }', { type: "font", body: 'sans: "Inter" from google;' }],
		["@preflight;", { type: "preflight", body: "" }],
		["@preflight off;", { type: "preflight", modifier: "off", body: "" }],
		["@preflight { core: on; forms: off; }", { type: "preflight", body: "core: on; forms: off;" }],
		[
			"@rounded squircle { sm: 0.125rem; }",
			{ type: "rounded", modifier: "squircle", body: "sm: 0.125rem;" },
		],
		["@rounded squircle(2.0) { sm: 0.125rem; }", { type: "rounded", modifier: "squircle(2.0)" }],
		["@rounded squircle;", { type: "rounded", modifier: "squircle", body: "" }],
		["@utility card { background: var(--color-surface); }", { type: "utility", modifier: "card" }],
		[
			"@custom hocus (&:hover, &:focus) { &:hover, &:focus { @slot; } }",
			{ type: "custom", modifier: "hocus (&:hover, &:focus)" },
		],
		['@source "./src/**/*.ts";', { type: "source", modifier: '"./src/**/*.ts"', body: "" }],
		["@cascade utilities;", { type: "cascade", modifier: "utilities", body: "" }],
		[
			"@cascade {\n\torder: base, components, utilities;\n\tutilities: utilities;\n\tbase: base;\n}",
			{ type: "cascade", body: expect.stringContaining("order: base, components, utilities") },
		],
	])("is read from %j", (css, expected) => {
		const { directives, codes } = extracted(css);
		expect(codes).toEqual([]);
		expect(directives).toEqual([expect.objectContaining(expected)]);
	});

	it("is read in source order, one after another", () => {
		const { directives, codes } = extracted(
			`${BRAND_COLOR}\n@text { huge: 5rem, 1; }\n@breakpoint { tablet: 50rem; }\n@cascade utilities;`,
		);
		expect(codes).toEqual([]);
		expect(directives.map((d) => d.type)).toEqual(["color", "text", "breakpoint", "cascade"]);
	});

	it("keeps every slot of an @font block in its body", () => {
		const [font] = extracted(
			'@font {\n\tsans: "Inter" from google;\n\tserif: "Merriweather" from google;\n\tmono: "Fira Code" from google;\n}',
		).directives;
		expect(font.type).toBe("font");
		for (const slot of ["sans:", "serif:", "mono:"]) expect(font.body, slot).toContain(slot);
	});

	it("hands the editor every directive's body trimmed as CSS", () => {
		// `ParsedDirective.body` is what the editor API returns. Every body is CSS
		// text, so each keeps the no-break space CSS reads as part of a token.
		const { directives, codes } = extracted(
			"@utility nb {\n\t\u00a0color: red;\u00a0\n}\n@color {\n\t\u00a0brand: 0.5 250;\u00a0\n}",
		);
		expect(codes).toEqual([]);
		expect(directives.map(({ body }) => body)).toEqual([
			"\u00a0color: red;\u00a0",
			"\u00a0brand: 0.5 250;\u00a0",
		]);
	});

	it("is none of CSS's own at-rules, even one whose name starts with a directive's", () => {
		const { directives, codes } = extracted(
			[
				'@import "something";',
				"@media (min-width: 640px) { .foo { color: red; } }",
				"@supports (display: grid) { .bar { display: grid; } }",
				"@keyframes spin { from { transform: rotate(0); } }",
				'@font-face { font-family: "Custom"; src: url("c.woff2"); }',
				"@font-feature-values Font One { @styleset { nice-style: 12; } }",
				"@font-palette-values --p { font-family: x; }",
				"@custom-media --narrow (max-width: 40rem);",
				BRAND_COLOR,
			].join("\n"),
		);
		expect(codes).toEqual([]);
		expect(directives.map((d) => d.type)).toEqual(["color"]);
	});

	// A real cascade layer had its rules read as theme entries and thrown away.
	// The two shapes RI once claimed are reported (removed-spellings.test.ts);
	// none of the three is a directive.
	it.each([
		"@layer utilities;",
		"@layer { order: base, utilities; }",
		"@layer widgets { .card { color: red; } }",
	])("is never @layer, the standard at-rule: %s", (css) => {
		expect(extracted(css).directives).toEqual([]);
	});

	it("is not one inside a comment", () => {
		const { directives } = extracted(`/* @color { ignored: 0.1 100; } */\n${BRAND_COLOR}`);
		expect(directives.map((d) => d.body)).toEqual(["brand: 0.18 330;"]);
	});

	it("is not one behind an escaped @ in a selector", () => {
		expect(extracted(".\\@color\\:red { color: red; }").directives).toEqual([]);
		expect(
			extracted(`.\\@color\\:red { color: red; }\n${BRAND_COLOR}`).directives.map((d) => d.type),
		).toEqual(["color"]);
	});

	it("is read from nothing past the size limit, which is reported once", () => {
		const oversized = `${BRAND_COLOR}\n${"a".repeat(MAX_DIRECTIVE_INPUT_SIZE + 1)}`;
		const { directives, diagnostics, codes } = extracted(oversized);
		expect(directives).toEqual([]);
		expect(codes).toEqual(["RI-1019"]);
		expect(withCode(diagnostics, "RI-1019")).toEqual([
			expect.stringContaining("CSS input exceeds 5 MB limit"),
		]);
	});
});

describe("a directive's span", () => {
	it("covers the at-rule from its @ to just past its block or semicolon", () => {
		const css = "a { }\n@color { x: 0.1 10; }\n@preflight off;\n";
		const [color, preflight] = extracted(css).directives;
		expect(spanned(css, color.span)).toBe("@color { x: 0.1 10; }");
		expect(spanned(css, preflight.span)).toBe("@preflight off;");
	});
});

describe("a quote or a comment in a directive's prelude", () => {
	it("keeps a brace-expansion glob in @source whole", () => {
		const { directives, codes } = extracted('@source "src/**/*.{ts,tsx}";');
		expect(codes).toEqual([]);
		expect(directives).toEqual([
			expect.objectContaining({ type: "source", modifier: '"src/**/*.{ts,tsx}"', body: "" }),
		]);
	});

	it.each([
		['@source "src/**/*.{ts,tsx}";', '"src/**/*.{ts,tsx}"'],
		['@source "src/a;b/**/*.ts";', '"src/a;b/**/*.ts"'],
	])("ends %s where its quote closes, and reads the next directive whole", (first, modifier) => {
		const { directives } = extracted(`${first}\n${BRAND_COLOR}`);
		expect(directives).toEqual([
			expect.objectContaining({ type: "source", modifier }),
			expect.objectContaining({ type: "color", body: "brand: 0.18 330;" }),
		]);
	});

	it("does not open the body at a quoted `{`", () => {
		const [color] = extracted('@color "da{rk" { brand: 0.18 330; }').directives;
		expect(color).toMatchObject({ modifier: '"da{rk"', body: "brand: 0.18 330;" });
	});

	it("does not open the body at a `{` inside a comment", () => {
		const { directives, codes } = extracted("@rounded /* { */ bevel;");
		expect(codes).toEqual([]);
		expect(directives).toEqual([
			expect.objectContaining({ type: "rounded", modifier: "bevel", body: "" }),
		]);
	});

	it("drops a comment once, so every reader of the modifier sees it without", () => {
		// A reader that compared the raw text used to see `dark /* class strategy
		// */` where it looked for `dark`.
		const css =
			'@custom hocus /* variant */ {\n\t/* wrap */\n\t&:hover {\n\t\t/* slot marker */\n\t\t@slot;\n\t}\n}\n@source /* root */ "./src/**/*.tsx";\n@rounded /* shape */ superellipse(2.5);';
		const { directives, codes } = extracted(css);
		expect(codes).toEqual([]);
		expect(directives.map((d) => d.modifier)).toEqual([
			"hocus",
			'"./src/**/*.tsx"',
			"superellipse(2.5)",
		]);
		const theme = themeOf(css);
		expect(theme.customVariants).toEqual([
			{ kind: "selector", name: "hocus", selector: "&:hover" },
		]);
		expect(theme.sources).toEqual([{ kind: "glob", pattern: "./src/**/*.tsx", negated: false }]);
		expect(theme.corner?.shape).toEqual({ superellipse: 2.5 });
	});

	it("reads a prelude that holds only a comment as no modifier", () => {
		// `@shadow /* elevation scale */ { … }` used to keep the comment as its
		// modifier, and warn RI-1034 that @shadow takes none.
		const css = "@shadow /* elevation scale */ { card: 0 1px red; }";
		expect(extracted(css).directives).toEqual([
			{
				type: "shadow",
				body: "card: 0 1px red;",
				bodyStart: css.indexOf("card"),
				span: [0, css.length],
			},
		]);
		expect(readTheme(css).codes).toEqual([]);
	});

	it("reads each directive's modifier with a comment beside it as without", () => {
		const theme = themeOf(`
			@color dark /* class strategy */ { variant: selector(.dark); }
			@fluid text /* headings */ { min: 20rem; max: 90rem; }
			@cascade /* wrap */ app;
			@register --a /* angle */, --b { syntax: "*"; }
		`);
		expect(theme.darkConfig.variant).toEqual({ kind: "selector", selector: ".dark" });
		expect(theme.familyFluid.text).toMatchObject({ min: "20rem", max: "90rem" });
		expect(theme.layer).toEqual({ mode: "one", name: "app" });
		expect(theme.registeredProperties.map((r) => r.name)).toEqual(["--a", "--b"]);
	});
});

describe("`//` in a stylesheet", () => {
	it.each([
		// CSS has no line comments, so `//` is one only where a statement could
		// start. Inside `url(…)`, or after a URL scheme's `:` in a value, it is
		// content, and a directive later on the same line used to be skipped with
		// the rest of it.
		[`.a { background: url(https://cdn.x/y.png); } ${BRAND_COLOR}`],
		[`.a { background: url(//cdn.x/y.png); } ${BRAND_COLOR}`],
		[`:root { --docs-origin: https://example.com; } ${BRAND_COLOR}`],
	])("is content in %j", (css) => {
		const { directives, codes } = extracted(css);
		expect(codes).toEqual([]);
		expect(directives.map((d) => d.body)).toEqual(["brand: 0.18 330;"]);
	});

	it.each([
		[`// @color { ignored: 0.1 100; }\n${BRAND_COLOR}`],
		[`.a { color: red; } // @color { ignored: 0.1 100; }\n${BRAND_COLOR}`],
		[`/* note */ // @color { ignored: 0.1 100; }\n${BRAND_COLOR}`],
		[`${BRAND_COLOR} // @color { ignored: 0.1 100; }`],
		[`:root { --origin: https://example.com; }\n// @color { gone: 0.1 10; }\n${BRAND_COLOR}`],
	])("is a line comment after a statement or a comment, reported, in %j", (css) => {
		const { directives, codes } = extracted(css);
		expect(directives.map((d) => d.body)).toEqual(["brand: 0.18 330;"]);
		expect(codes).toEqual(["RI-1011"]);
	});

	it("takes the rest of its line, a directive on it included", () => {
		const { directives, codes } = extracted(`// ${BRAND_COLOR}`);
		expect(directives).toEqual([]);
		expect(codes).toEqual(["RI-1011"]);
	});
});

describe("the line a diagnostic names", () => {
	// The counter read only a line feed, so a file saved with CR line breaks
	// was one long line 1 to every message that names a line.
	it.each([
		["a line feed", "\n"],
		["a carriage return", "\r"],
		["a CR LF pair, which is one break", "\r\n"],
		["a form feed", "\f"],
	])("counts %s as CSS ends a line", (_break, nl) => {
		const { warnings } = extracted(
			`.a { color: red; }${nl}${nl}// a note${nl}@spacing { base: 1px; }`,
		);
		expect(warnings).toEqual([expect.stringContaining("Line 3: single-line comment")]);
	});
});

describe("one reading, whichever layer reads", () => {
	it("reads no directive in a string", () => {
		const css = '.x { content: "@color { brand: 0.1 20; }"; }';
		expect(extracted(css).directives).toEqual([]);
		expect(stripRIDirectives(css)).toBe(css);
	});

	it("does not close a directive's body at a `}` in a line comment", () => {
		// The body's end was found by a walker that did not read `//`, so the body
		// closed at the brace in the note and `card` was lost without a word.
		const css = "@shadow {\n\t// soft for now }\n\tcard: 0 1px 2px black;\n}";
		expect(ownEntries(themeOf(css), "shadows")).toEqual({ card: "0 1px 2px black" });
		expect(stripRIDirectives(css)).toBe("");
	});

	it("reads `//` in a directive's own text as a comment wherever it stands, outside parentheses", () => {
		const { theme, codes } = readTheme(
			"@color {\n\tbrand: 0.18 330 // primary\n\tlink: url(//cdn.x/y.png);\n}",
		);
		// `link` is read whole, `//` and all, and is no colour.
		expect(codes).toEqual(["RI-1101"]);
		expect(theme.colors.brand).toMatchObject({
			type: "generative",
			chroma: 0.18,
			hue: 330,
			parabolic: true,
		});
	});

	it("strips what the parser reads, and nothing it does not", () => {
		// A directive inside a `//` comment is not one to the parser, so it stays in
		// the stylesheet the browser reads — as the comment it is — rather than
		// being cut out of it and leaving a bare `//` to eat the rule after it. The
		// parser says what that comment is to CSS (RI-1011).
		const css = `// @color { ignored: 0.1 100; }\n.a { color: red; }\n${BRAND_COLOR}`;
		expect(extracted(css)).toMatchObject({
			directives: [{ body: "brand: 0.18 330;" }],
			codes: ["RI-1011"],
		});
		expect(stripRIDirectives(css)).toBe("// @color { ignored: 0.1 100; }\n.a { color: red; }");
	});

	it("takes the rest of the stylesheet into a directive that never closes, for the parser as for the stripper", () => {
		const css = "@color { a: 0.1 30;\n@shadow { soft: 0 1px red; }";
		// The parser used to walk on into the broken body and extract `@shadow`,
		// which the stripper and the Vite pre-pass, reading the same text, never
		// saw.
		expect(extracted(css)).toMatchObject({ directives: [], codes: ["RI-1012"] });
		expect(stripRIDirectives(css)).toBe("");
		expect(readTheme(css).codes).toEqual(["RI-1012"]);
	});
});

describe("a directive nested in a block at-rule", () => {
	// The enclosing at-rules used to be a hand list, so a directive nested in
	// `@scope` or `@starting-style` was extracted with nothing said about the
	// condition being ignored.
	it.each([
		"@media (min-width: 600px)",
		"@supports (display: grid)",
		"@scope (.card)",
		"@starting-style",
		"@layer base",
	])("is extracted from %s, and reported (RI-1036)", (atRule) => {
		const { directives, diagnostics, codes } = extracted(`${atRule} {\n\t${BRAND_COLOR}\n}`);
		expect(directives.map((d) => d.type)).toEqual(["color"]);
		expect(codes).toEqual(["RI-1036"]);
		expect(withCode(diagnostics, "RI-1036")).toEqual([
			expect.stringMatching(new RegExp(`@color.*nested inside ${atRule.split(" ")[0]}`)),
		]);
	});

	it.each([
		["@media (min-width: 600px) { .a { color: red; } }"],
		["@scope (.card) { .x { color: red; } }"],
	])("is not reported before or after %s has closed", (block) => {
		const { directives, codes } = extracted(`${BRAND_COLOR}\n${block}\n@text { huge: 5rem, 1; }`);
		expect(directives.map((d) => d.type)).toEqual(["color", "text"]);
		expect(codes).toEqual([]);
	});

	it("is reported at the at-rule it is about", () => {
		const css = "@media (x) {\n\t@spacing { base: 1rem; }\n}\n";
		const { diagnostics } = extracted(css);
		expect(codesOf(diagnostics)).toEqual(["RI-1036"]);
		expect(spanned(css, diagnostics[0].span)).toBe("@spacing");
		const [nested] = readTheme(css).diagnostics;
		expect(nested.code).toBe("RI-1036");
		expect(spanned(css, nested.span)).toBe("@spacing");
	});

	it("is reported once per at-rule, each with its own span, whatever its text", () => {
		// Two at-rules on one line raise the same RI-1036 text. The parser hands
		// each its own span, and the sink keeps both: one sentence at two places is
		// two problems (`Problems`), so an editor marks each at-rule.
		const css = "@media (x) { @spacing { base: 1rem; } @spacing { base: 2rem; } }";
		const { diagnostics } = extracted(css);
		expect(diagnostics).toHaveLength(2);
		expect(diagnostics[0].message).toBe(diagnostics[1].message);
		expect(diagnostics[0].span).not.toEqual(diagnostics[1].span);
		const nested = readTheme(css).diagnostics.filter((d) => d.code === "RI-1036");
		expect(nested.map(({ span }) => span)).toEqual(diagnostics.map(({ span }) => span));
	});
});
