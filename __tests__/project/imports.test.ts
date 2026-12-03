/**
 * `@import` inlining (src/project/imports.ts): what the analyzer reads of the
 * files a stylesheet imports. `inlineDirectiveImports` is pure, so every policy
 * decision — cycles, depth, the byte budget, conditions, comments, what is
 * left alone — is asserted here over an in-memory resolver. The Node resolver
 * is resolve-import.test.ts's, and the surfaces that inline through it are
 * imports-surfaces.test.ts's.
 */

import { describe, expect, it } from "vitest";
import {
	type InlineImportsOptions,
	type InlineImportsResult,
	inlineDirectiveImports,
} from "../../src/project/imports.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { unreadImportFix } from "../../src/project/unread-import.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { entry } from "../helpers/test-project.js";
import { codesOf, messagesOf } from "../helpers/diagnostics.js";
import { memoryTree } from "../helpers/memory-tree.js";

/**
 * Resolver over an in-memory file map; keys are the resolved identities. A
 * relative specifier resolves against the importing file's folder, as the Node
 * resolver does, so cycle keys stay comparable; a bare one under `/node_modules`.
 */
const mapResolver = (files: Readonly<Record<string, string>>): ImportResolver =>
	memoryTree(files).resolve;

/** A resolver a case asserts is never asked: the text holds nothing it must read. */
const NEVER: ImportResolver = () => {
	throw new Error("resolver must not be called");
};

/**
 * `css` inlined as `/index.css` — the entry every case is — over `files` (or a
 * resolver of the case's own), with `options` besides.
 */
function inline(
	css: string,
	files: Readonly<Record<string, string>> | ImportResolver = {},
	options: Omit<InlineImportsOptions, "resolve" | "from"> = {},
): InlineImportsResult {
	const resolve = typeof files === "function" ? files : mapResolver(files);
	return inlineDirectiveImports(css, { resolve, from: "/index.css", ...options });
}

describe("inlineDirectiveImports — what it replaces", () => {
	it("answers a text with no `@import` as itself, having read nothing and asked nothing", () => {
		const css = ".a {\n\tcolor: red;\n}\n";
		const result = inlineDirectiveImports(css, {
			resolve: () => {
				throw new Error("resolver must not be called");
			},
		});
		expect(result.css).toBe(css);
		expect(result).toEqual({
			css,
			diagnostics: [],
			files: [],
			resolved: [],
			unreadImports: [],
		});
	});

	it("leaves every unread import with its one warning above it, except past the byte budget", () => {
		const big = "x".repeat(60);
		const { unreadImports, diagnostics } = inline(
			'@import "./gone.css";\n@import "./big.css";\n@import "./after.css";',
			{ "/big.css": big, "/after.css": ".after {}" },
			{ maxBytes: 50 },
		);
		const warnings = messagesOf(diagnostics);
		expect(unreadImports.map(({ specifier }) => specifier)).toEqual([
			"./gone.css",
			"./big.css",
			"./after.css",
		]);
		// RI-1044 names every later import when it says the budget is spent.
		expect(codesOf(warnings)).toEqual(["RI-1041", "RI-1044"]);
	});

	it("inlines a relative import and reports the file", () => {
		const result = inline('@import "./tokens.css";\n.x { color: red; }', {
			"/tokens.css": BRAND_COLOR,
		});
		expect(result.css).toBe(`${BRAND_COLOR}\n.x { color: red; }`);
		expect(result.files).toEqual(["/tokens.css"]);
		expect(messagesOf(result)).toEqual([]);
	});

	it("resolves a bare specifier through the resolver", () => {
		const result = inline('@import "pkg/preset.css";', {
			"/node_modules/pkg/preset.css": "@spacing { base: 0.5rem; }",
		});
		expect(result.css).toBe("@spacing { base: 0.5rem; }");
	});

	it("inlines recursively, deepest content first in source order", () => {
		const result = inline('@import "./a.css";', {
			"/a.css": '@import "./b.css";\n@text { body: 1rem; }',
			"/b.css": BRAND_COLOR,
		});
		expect(result.css).toBe(`${BRAND_COLOR}\n@text { body: 1rem; }`);
		expect(result.files).toEqual(["/a.css", "/b.css"]);
	});

	it("returns the input unchanged when there is nothing to inline", () => {
		// Identity matters: analyzeProjectCSSMemo keys on the string, so a
		// rebuild with no imports must not mint a new theme object.
		const css = entry(".x { color: red; }");
		const result = inlineDirectiveImports(css, { resolve: mapResolver({}) });
		expect(result.css).toBe(css);
	});
});

describe("inlineDirectiveImports — what it leaves alone", () => {
	it("keeps the activating import at the entry and drops a nested one", () => {
		const result = inline(entry('@import "./preset.css";'), {
			"/preset.css": entry(BRAND_COLOR),
		});
		expect(result.css).toBe(entry(`\n${BRAND_COLOR}`));
		expect(messagesOf(result)).toEqual([]);
	});

	it("drops a nested `@reference`, and keeps the importing file's own", () => {
		// `@reference` names the theme a stylesheet that only applies classes
		// expands against, so a partial keeps one for the compile the bundler
		// gives it on its own. Inlined into the file importing it, it names
		// nothing — and left in the text it would make that file report RI-1617
		// for an at-rule it never wrote.
		const result = inlineDirectiveImports('@reference "./theme.css";\n@import "./card.css";', {
			resolve: mapResolver({
				"/card.css": '@reference "./theme.css";\n.card { @apply flex; }',
			}),
			from: "/Button.module.css",
		});
		expect(result.css).toBe('@reference "./theme.css";\n\n.card { @apply flex; }');
		expect(messagesOf(result)).toEqual([]);
	});

	it.each([
		['@import url("https://example.com/a.css");', "remote url()"],
		['@import "https://example.com/a.css";', "remote string"],
		['@import "//example.com/a.css";', "protocol-relative"],
	])("leaves %s untouched (%s)", (css) => {
		const result = inline(css, NEVER);
		expect(result.css).toBe(css);
		expect(messagesOf(result)).toEqual([]);
	});

	it("asks the resolver for a path from the root, and leaves one that names no file for the browser", () => {
		// Vite reads `/src/tokens.css` from its root, and webpack 5 from
		// `resolve.roots`, so a barrel whose tokens sit behind one reaches them. One
		// the resolver cannot open is the URL it is written as — `/site.css` served
		// from `public/` — so it is neither a warning nor a hole.
		const asked: string[] = [];
		const resolve: ImportResolver = (specifier) => {
			asked.push(specifier);
			return specifier === "/src/tokens.css"
				? { path: "/p/src/tokens.css", content: `/* note */\n${BRAND_COLOR}` }
				: null;
		};
		const read = inlineDirectiveImports('@import "/src/tokens.css";\n@import "/site.css";', {
			resolve,
			from: "/p/src/index.css",
		});
		expect(asked).toEqual(["/src/tokens.css", "/site.css"]);
		// The project's own file: inlined with its comments, as a relative import is.
		expect(read.css).toBe(`/* note */\n${BRAND_COLOR}\n@import "/site.css";`);
		expect(read.files).toEqual(["/p/src/tokens.css"]);
		expect(messagesOf(read)).toEqual([]);
		expect(read.unreadImports).toEqual([]);
	});

	it("does not mistake a block at-rule for an import statement", () => {
		const css = '@media screen { @import "./a.css"; }';
		// The inner import sits inside a block; findStatementEnd still ends it at
		// the `;`, so it is inlined — what must not happen is the outer @media
		// being consumed.
		const result = inline(css, { "/a.css": ".y { color: red; }" });
		expect(result.css).toBe("@media screen { .y { color: red; } }");
	});

	it("ignores an @import inside a comment or a string", () => {
		const css = '/* @import "./a.css"; */\n.x { content: "@import \\"./a.css\\";"; }';
		const result = inline(css, NEVER);
		expect(result.css).toBe(css);
	});

	it("does not end the statement on a semicolon inside url()", () => {
		const result = inline("@import url(./a;b.css);", { "/a;b.css": BRAND_COLOR });
		expect(result.css).toBe(BRAND_COLOR);
	});
});

describe("inlineDirectiveImports — a conditioned import", () => {
	// What a bundler does with one, and so what the compiler reads: postcss-import
	// inlines the file inside the at-rules the condition spells, media outermost
	// and layer innermost, and Vite resolves CSS imports with postcss-import.
	// Left in place, it would be a hole no bundler has.
	const TOKENS = BRAND_COLOR;

	it.each([
		['@import "./a.css" screen;', `@media screen {\n${TOKENS}\n}`],
		['@import "./a.css" layer(base);', `@layer base {\n${TOKENS}\n}`],
		['@import "./a.css" layer;', `@layer {\n${TOKENS}\n}`],
		['@import "./a.css" supports(display: grid);', `@supports (display: grid) {\n${TOKENS}\n}`],
		[
			'@import url("./a.css") supports(not (display: grid));',
			`@supports (not (display: grid)) {\n${TOKENS}\n}`,
		],
		[
			'@import "./a.css" layer(base) supports(display: grid) screen and (min-width: 40em);',
			`@media screen and (min-width: 40em) {\n@supports (display: grid) {\n@layer base {\n${TOKENS}\n}\n}\n}`,
		],
	])("inlines %s inside the at-rules its condition spells", (css, inlined) => {
		const result = inline(css, { "/a.css": TOKENS });
		expect(result.css).toBe(inlined);
		expect(messagesOf(result)).toEqual([]);
		expect(result.files).toEqual(["/a.css"]);
		expect(result.unreadImports).toEqual([]);
	});

	it("reads Tailwind's layer-order preamble and the import it orders", () => {
		// The pattern Tailwind documents for putting a theme in a layer.
		const result = inline(
			'@layer theme, base, components, utilities;\n@import "./theme.css" layer(theme);\nh1 { font-size: 2rem; }',
			{ "/theme.css": TOKENS },
		);
		expect(result.css).toBe(
			`@layer theme, base, components, utilities;\n@layer theme {\n${TOKENS}\n}\nh1 { font-size: 2rem; }`,
		);
		expect(result.unreadImports).toEqual([]);
	});

	it("still names an import it cannot open, condition or not", () => {
		const result = inline('@import "./gone.css" layer(base);');
		expect(result.css).toBe('@import "./gone.css" layer(base);');
		expect(codesOf(result)).toEqual(["RI-1041"]);
		expect(result.unreadImports).toEqual([{ specifier: "./gone.css", aliases: [] }]);
	});
});

describe("inlineDirectiveImports — a resource query or fragment", () => {
	// `./tokens.css?v=2` opens `./tokens.css` under webpack and Vite alike. The
	// resolver is handed the file; the text keeps nothing of the import, and a
	// warning names it as written.
	it.each([
		['@import "./a.css?v=2";', "./a.css"],
		['@import "./a.css#x";', "./a.css"],
		['@import url("./a.css?inline") layer(base);', "./a.css"],
		['@import "#theme/a.css";', "#theme/a.css"],
	])("hands the resolver the file %s names", (css, file) => {
		const asked: string[] = [];
		inlineDirectiveImports(css, {
			resolve: (specifier) => {
				asked.push(specifier);
				return null;
			},
			from: "/index.css",
		});
		expect(asked).toEqual([file]);
	});

	it("inlines the file and names the import as written when it cannot", () => {
		const read = inline('@import "./a.css?v=2";\nh1 { color: red; }', {
			"/a.css": BRAND_COLOR,
		});
		expect(read.css).toBe(`${BRAND_COLOR}\nh1 { color: red; }`);
		expect(read.files).toEqual(["/a.css"]);
		const missing = inline('@import "./b.css?v=2";');
		expect(missing.unreadImports).toEqual([{ specifier: "./b.css?v=2", aliases: [] }]);
		expect(messagesOf(missing)[0]).toContain('"./b.css?v=2"');
	});
});

describe("inlineDirectiveImports — comments in package imports", () => {
	// The rule: a package's stylesheet is consumed as CSS and its notes are
	// addressed to whoever opens the package, so they are dropped; the project's
	// own files keep theirs, because those are addressed to whoever reads the
	// build output. Documented in docs/preset-protocol.md.
	it("drops a package file's comments and keeps a relative file's", () => {
		const files = {
			"/node_modules/pkg/preset.css": `/* pkg note */\n${BRAND_COLOR}`,
			"/tokens.css": "/* my note */\n@color { accent: 0.2 200; }",
		};
		const result = inline('@import "pkg/preset.css";\n@import "./tokens.css";', files);
		expect(result.css).not.toContain("pkg note");
		expect(result.css).toContain("my note");
		// Stripping is only ever about comments — every directive still arrives.
		expect(result.css).toContain("brand: 0.18 330");
		expect(result.css).toContain("accent: 0.2 200");
	});

	it("strips through the package's own relative imports", () => {
		// `pkg/preset.css` importing `./colors.css` is still the package's file,
		// and a real design-system package is mostly those second-hop files.
		//
		// What carries this is the outermost boundary stripping the whole
		// assembled subtree, not the `inPackage` flag: judging each hop on its own
		// specifier gives the same bytes. The flag only stops the text being
		// re-stripped once per nesting level. See the note at the call site.
		const files = {
			"/node_modules/pkg/preset.css": '/* outer */\n@import "./colors.css";',
			"/node_modules/pkg/colors.css": `/* inner */\n${BRAND_COLOR}`,
		};
		const result = inline('@import "pkg/preset.css";', files);
		expect(result.css).not.toContain("outer");
		expect(result.css).not.toContain("inner");
		expect(result.css).toContain("brand: 0.18 330");
	});

	it("leaves the entry's own comments alone", () => {
		const result = inline('/* mine */\n@import "pkg/preset.css";', {
			"/node_modules/pkg/preset.css": "/* theirs */\n.a { color: red; }",
		});
		expect(result.css).toContain("mine");
		expect(result.css).not.toContain("theirs");
	});

	it("keeps a /*! banner, which is how a package ships a licence notice", () => {
		// The convention every minifier already implements. Without it the policy
		// would strip attribution notices, and the only advice left for a package
		// author would be "do not put your licence in your stylesheet".
		const files = {
			"/node_modules/pkg/preset.css": `/*! @scope/tokens v2 — MIT */\n/* internal note */\n${BRAND_COLOR}`,
		};
		const result = inline('@import "pkg/preset.css";', files);
		expect(result.css).toContain("/*! @scope/tokens v2 — MIT */");
		expect(result.css).not.toContain("internal note");
	});

	it("never strips a comment that is really a string, and never welds tokens", () => {
		const files = {
			"/node_modules/pkg/preset.css":
				'.a { content: "/* not a comment */"; border: 1px/* c */solid red; }',
		};
		const result = inline('@import "pkg/preset.css";', files);
		// The string is content, not commentary.
		expect(result.css).toContain('content: "/* not a comment */"');
		// A comment can stand where a separator is required, so dropping it
		// outright would produce `1pxsolid` — a value the browser discards.
		expect(result.css).toContain("border: 1px solid red");
	});
});

describe("inlineDirectiveImports — limits and failures", () => {
	it("warns RI-1041 and keeps an import it cannot resolve", () => {
		const result = inline('@import "./missing.css";');
		expect(result.css).toBe('@import "./missing.css";');
		expect(codesOf(result)).toEqual(["RI-1041"]);
		expect(messagesOf(result)[0]).toContain("./missing.css");
	});

	it("warns RI-1042 and drops the repeat on a cycle", () => {
		const result = inline('@import "./a.css";', {
			"/a.css": `${BRAND_COLOR}\n@import "./a.css";`,
		});
		expect(codesOf(result)).toEqual(["RI-1042"]);
		expect(result.css).toBe(`${BRAND_COLOR}\n`);
	});

	it("reads a file reached twice by different paths only once", () => {
		const result = inline('@import "./a.css";\n@import "./b.css";', {
			"/a.css": '@import "./shared.css";',
			"/b.css": '@import "./shared.css";',
			"/shared.css": BRAND_COLOR,
		});
		// Twice would duplicate the declarations in the CLI's emitted user CSS.
		expect(result.css).toBe(`${BRAND_COLOR}\n`);
		expect(result.files).toEqual(["/a.css", "/shared.css", "/b.css"]);
		expect(messagesOf(result)).toEqual([]);
	});

	it("reads a file imported under a condition and then without one in both places", () => {
		// What postcss-import writes, and so Vite: a repeat is a repeat of the
		// same file under the same conditions, so the unconditional import is not
		// a repeat of the print one, and `.a` applies outside print too.
		const read = inline('@import "./a.css" print;\n@import "./a.css";', {
			"/a.css": ".a { color: red; }",
		});
		expect(read.css).toBe("@media print {\n.a { color: red; }\n}\n.a { color: red; }");
		expect(read.files).toEqual(["/a.css"]);
		expect(messagesOf(read)).toEqual([]);
	});

	it("counts the conditions a partial carried a file under, as postcss-import does", () => {
		// `print.css` is imported for print and imports `base.css` itself; the
		// entry then imports `base.css` plainly. The first read lands inside the
		// print wrapper, so the second is a different import and is read too.
		const read = inline('@import "./print.css" print;\n@import "./base.css";', {
			"/print.css": '@import "./base.css";\n.noprint { display: none; }',
			"/base.css": ".base { color: red; }",
		});
		expect(read.css).toBe(
			"@media print {\n.base { color: red; }\n.noprint { display: none; }\n}\n.base { color: red; }",
		);
		expect(read.files).toEqual(["/print.css", "/base.css"]);
	});

	it("reads a file imported twice under the same condition once", () => {
		const read = inline(
			'@import "./a.css" layer(x);\n@import "./b.css" layer(x);\n@import "./a.css" layer( x );',
			{ "/a.css": ".a { color: red; }", "/b.css": '@import "./a.css";' },
		);
		// `b.css`'s own import of `a.css` lands in `layer(x)` too, spelled another
		// way, and so does the third import: one read.
		expect(read.css).toBe("@layer x {\n.a { color: red; }\n}\n@layer x {\n\n}\n");
	});

	it("warns RI-1043 past the depth cap and keeps the deepest import", () => {
		const result = inline(
			'@import "./l1.css";',
			{
				"/l1.css": '@import "./l2.css";',
				"/l2.css": '@import "./l3.css";',
				"/l3.css": BRAND_COLOR,
			},
			{ maxDepth: 2 },
		);
		expect(codesOf(result)).toEqual(["RI-1043"]);
		expect(result.css).toBe('@import "./l3.css";');
	});

	it("warns RI-1044 once the byte budget is spent and stops inlining", () => {
		const big = `.a { color: red; }${" ".repeat(200)}`;
		const result = inline(
			'@import "./a.css";\n@import "./b.css";',
			{ "/a.css": big, "/b.css": BRAND_COLOR },
			{ maxBytes: big.length + 1 },
		);
		expect(codesOf(result)).toEqual(["RI-1044"]);
		expect(result.css).toBe(`${big}\n@import "./b.css";`);
	});
});

describe("at-rule names, which CSS reads in any case", () => {
	const FILES = {
		"/a.css": "@color { a: 0.5 100; }",
		"/b.css": "@color { b: 0.5 100; }",
	};

	it.each(["@IMPORT", "@Import", "@iMpOrT"])("inlines %s as it inlines @import", (at) => {
		const out = inlineDirectiveImports(`${at} "./a.css";`, {
			resolve: mapResolver(FILES),
			from: "/entry.css",
		});
		expect(out.css).toBe("@color { a: 0.5 100; }");
		expect(out.files).toEqual(["/a.css"]);
	});

	it("reads every import of a stylesheet that mixes the two", () => {
		const out = inlineDirectiveImports('@import "./b.css";\n@IMPORT "./a.css";', {
			resolve: mapResolver(FILES),
			from: "/entry.css",
		});
		expect(out.files).toEqual(["/b.css", "/a.css"]);
	});

	it("says RI-1041 for an @IMPORT nothing answers, rather than nothing", () => {
		const out = inlineDirectiveImports('@IMPORT "./gone.css";', {
			resolve: mapResolver(FILES),
			from: "/entry.css",
		});
		expect(out.unreadImports).toEqual([{ specifier: "./gone.css", aliases: [] }]);
		expect(codesOf(out.diagnostics)).toEqual(["RI-1041"]);
	});

	it("drops a nested @reference, and keeps a nested @REFERENCE, which is no directive", () => {
		// A CSS at-rule is named in any case, a directive as written
		// (css/at-rules.ts): `@REFERENCE` is an unknown at-rule, left for the
		// browser to drop, not the directive the imported file's own compile reads.
		const inlined = (nested: string): string =>
			inlineDirectiveImports('@import "./a.css";', {
				resolve: mapResolver({ "/a.css": `${nested} "./x.css";\n.a { color: red; }` }),
				from: "/entry.css",
			}).css;
		expect(inlined("@reference")).toBe("\n.a { color: red; }");
		expect(inlined("@REFERENCE")).toBe('@REFERENCE "./x.css";\n.a { color: red; }');
	});
});

describe("an import's condition", () => {
	const inlined = (prelude: string): string =>
		inlineDirectiveImports(`@import ${prelude};`, {
			resolve: mapResolver({ "/a.css": ".a{}" }),
			from: "/entry.css",
		}).css;

	it("reads a media query that begins with `layer` as the one name it is", () => {
		expect(inlined('"./a.css" layer-x')).toBe("@media layer-x {\n.a{}\n}");
		expect(inlined('"./a.css" layers')).toBe("@media layers {\n.a{}\n}");
	});

	it("reads a media query that begins with `supports` as the one name it is", () => {
		expect(inlined('"./a.css" supports-x')).toBe("@media supports-x {\n.a{}\n}");
	});

	it("reads `layer` and `supports` in any case, with what they hold as written", () => {
		expect(inlined('"./a.css" LAYER(Base) SUPPORTS(display: grid) Screen')).toBe(
			"@media Screen {\n@supports (display: grid) {\n@layer Base {\n.a{}\n}\n}\n}",
		);
	});

	it("reads a bare `layer` as an anonymous one, and what follows it as the rest", () => {
		expect(inlined('"./a.css" layer')).toBe("@layer {\n.a{}\n}");
		expect(inlined('"./a.css" layer screen')).toBe("@media screen {\n@layer {\n.a{}\n}\n}");
	});

	it("reads `supports` with nested parens and a string as one group", () => {
		expect(inlined('"./a.css" supports(not (content: ")"))')).toBe(
			'@supports (not (content: ")")) {\n.a{}\n}',
		);
	});
});

describe("unreadImportFix — what a diagnostic says to do about an import no file answered", () => {
	const DECLARE =
		"declare the alias where the compiler reads one: tsconfig.json `paths` or rainbowindex.json `aliases`";

	it("names the alias, where it is declared and where it points, when one matched", () => {
		const fix = unreadImportFix("@/styles/token.css", [
			{ key: "@/*", declaredIn: "/p/tsconfig.json", files: ["/p/src/styles/token.css"] },
		]);
		expect(fix).toBe(
			'correct the path or the alias: the alias "@/*", declared in "/p/tsconfig.json", maps "@/styles/token.css" to "/p/src/styles/token.css", and no file is there',
		);
		expect(fix, "an alias that is declared is not one to declare").not.toContain("declare the");
		expect(
			unreadImportFix("@/x.css", [
				{ key: "@", declaredIn: "the `aliases` option", files: ["/opt/x.css"] },
			]),
		).toContain('declared in the `aliases` option, maps "@/x.css" to "/opt/x.css"');
	});

	it("says to declare an alias nothing declares, and never to name the entry", () => {
		expect(unreadImportFix("@/styles/tokens.css", [])).toBe(DECLARE);
		expect(unreadImportFix("$lib/t.css", [])).not.toContain("`css`");
	});

	it("says both for a scoped name no package answered", () => {
		expect(unreadImportFix("@styles/tokens.css", [])).toBe(
			`install the package, or, if "@styles/tokens.css" is an alias, ${DECLARE}`,
		);
	});

	it("says the path or the package for anything else", () => {
		expect(unreadImportFix("./reset.css", [])).toBe("check the path, or install the package");
		expect(unreadImportFix("pkg/x.css", [])).toBe("check the path, or install the package");
	});
});
