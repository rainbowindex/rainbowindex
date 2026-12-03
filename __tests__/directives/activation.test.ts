/**
 * Whether a stylesheet is Rainbow Index's to compile (directives/activation.ts):
 * a directive, an `@apply` or `@slot`, or an import of the package, read
 * outside comments, strings and URLs by the same recognizer the parser uses.
 */

import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import {
	hasEntryActivation,
	hasRIActivation,
	readReferenceTargets,
} from "../../src/directives/activation.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { codesOf } from "../helpers/diagnostics.js";
import { importsOf, readRepoFile } from "../helpers/repo.js";
import { ACTIVATE } from "../helpers/test-project.js";

describe("hasRIActivation", () => {
	it.each([
		['@source inline("flex");', "a directive"],
		['@source "./src/**/*.tsx";', "a directive with a glob"],
		[".x { @apply flex; }", "the PostCSS-only @apply"],
		["@slot header { color: red; }", "the PostCSS-only @slot"],
		['/* lead */@source inline("flex");', "a directive right after a block comment"],
		[
			".x { background: url(//cdn.example.com/a.png); } @color { brand: 0.1 200; }",
			// A protocol-relative URL must not swallow the rest of the line: the
			// parser and the activation scan share this paren-depth rule.
			"a directive on the line of a `//` inside url()",
		],
		[`@import "reset.css";\n${BRAND_COLOR}`, "a directive after another import"],
		['@import "rainbowindex";', "the package import"],
		["@import 'rainbowindex' layer(base);", "the package import with a condition"],
		['@import "rainbowindex/index.css";', "the package's stylesheet"],
		['@import url("rainbowindex");', "the package import as a url()"],
		[
			':root { --u: https://x.com; } @import "rainbowindex";',
			"the package import after a URL scheme in a value",
		],
	])("activates on %j: %s", (css) => {
		expect(hasRIActivation(css)).toBe(true);
	});

	it.each([
		["body { color: red; }", "plain CSS"],
		["/* mention @color { brand: 0.2 200; } */", "a directive in a block comment"],
		['// @source "./src/**/*.tsx";\n.x { color: red; }', "a directive in a line comment"],
		['.x::before { content: "@source inline(\\"flex\\")"; }', "a directive in a string"],
		['@font-face { font-family: "Custom"; }', "a standard at-rule a directive prefixes"],
		["@custom-media --narrow (max-width: 40rem);", "another standard at-rule a directive prefixes"],
		[".x { background-image: url(https://cdn.example.com/@source.png); }", "an @ inside a url()"],
		['.x { content: "mailto:user@example.com"; }', "an @ inside a value"],
		['@import "something-else";', "another package's import"],
		['/* @import "rainbowindex"; */', "the package import in a comment"],
		['.x::before { content: "@import \\"rainbowindex\\""; }', "the package import in a string"],
	])("stays off for %j: %s", (css) => {
		expect(hasRIActivation(css)).toBe(false);
	});
});

describe("hasEntryActivation", () => {
	// The distinction the compiler makes (compile/reference.ts): a host that
	// misses it builds the workspace's whole theme out of a CSS module, which
	// declares none, and every role in the project then reads as unknown.
	const module = ".btn {\n\t@apply px-4 bg-brand-500;\n}\n";

	it("tells the project's entry from a stylesheet that only applies classes", () => {
		expect(hasRIActivation(module)).toBe(true);
		expect(hasEntryActivation(module)).toBe(false);
		expect(hasEntryActivation(`${ACTIVATE}${module}`)).toBe(true);
		expect(hasEntryActivation(BRAND_COLOR)).toBe(true);
		expect(hasEntryActivation(".plain { color: red; }")).toBe(false);
	});

	it("reads `@reference` as no entry, and in an entry as inert, which it reports", () => {
		// `@reference` is how such a file names its entry, so it is not an entry
		// activation either — and in one that is, it is inert and says so.
		expect(hasEntryActivation(`@reference "./styles.css";\n${module}`)).toBe(false);
		expect(analyzeProjectCSS(`@reference "./styles.css";\n${module}`).diagnostics).toEqual([]);
		const inEntry = analyzeProjectCSS(`${ACTIVATE}@reference "./styles.css";\n`);
		expect(codesOf(inEntry.diagnostics)).toEqual(["RI-1617"]);
		expect(inEntry.diagnostics[0].span?.[0]).toBe(ACTIVATE.length);
	});
});

describe("readReferenceTargets", () => {
	it("reads every @reference target, quoted or as a url()", () => {
		const css = '@reference "../app.css";\n@import "b.css";\n@reference url(c.css);';
		expect(readReferenceTargets(css).map(({ target }) => target)).toEqual(["../app.css", "c.css"]);
	});
});

describe("the module", () => {
	it("imports the at-rule walks, the import reader, the memo, the names and the package's specifiers, and no parser", () => {
		// Every runtime import, in every form the build scripts' reader knows — a
		// default, a namespace, a re-export, a dynamic `import()` — and not the
		// type-only ones, which load nothing.
		const file = "src/directives/activation.ts";
		const imports = importsOf(readRepoFile(file), file)
			.filter(({ typeOnly }) => !typeOnly)
			.map(({ specifier }) => specifier)
			.sort();
		expect(imports).toEqual([
			"../css/at-rules.js",
			"../css/imports.js",
			"../memo.js",
			"./at-rules.js",
			"./names.js",
			"./package-imports.js",
		]);
	});
});

/**
 * The case of an at-rule's name (css/at-rules.ts): a CSS at-rule is named in
 * any case, as CSS names it, and a directive as written.
 */
describe("an at-rule's name, in another case", () => {
	it("activates through @IMPORT, which is an @import", () => {
		expect(hasRIActivation('@IMPORT "rainbowindex";')).toBe(true);
		expect(hasRIActivation('@Import "rainbowindex";')).toBe(true);
	});

	it("does not through @Color, which is no directive but an unknown at-rule", () => {
		expect(hasRIActivation("@Color { a: red; }")).toBe(false);
		expect(hasRIActivation("@color { a: red; }")).toBe(true);
	});
});
