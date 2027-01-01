/**
 * What the PostCSS plugin does with an entry's `@import`s: the ones it leaves
 * for the bundler, ahead of every generated rule; the local ones that apply
 * classes, which it inlines so their roles resolve against the entry's theme;
 * and the files the theme is read from, which it reports as dependencies so an
 * edit to one recompiles the entry.
 */

import { join } from "node:path";
import postcss, { type ChildNode } from "postcss";
import { describe, expect, it } from "vitest";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { declarationsOf } from "../helpers/engine/compiled-css.js";
import { parseError } from "../helpers/kit/css-parse.js";
import { expectInOrder } from "../helpers/kit/order.js";
import { runPostcss } from "../helpers/engine/postcss.js";
import { entry, testProject } from "../helpers/fs/test-project.js";

/** A skin that applies a role, so it is inlined into the entry that imports it. */
const SKIN = `[data-ui="card"] {\n\t@a bg-brand-500;\n}\n`;

/** The top-level nodes of `css`, as PostCSS reads them back. */
const nodesOf = (css: string): ChildNode[] => postcss.parse(css).nodes;

/** What the skin's `[data-ui="card"]` compiles to once it is inlined. */
const CARD = { "background-color": "var(--color-brand-500)" };

describe("PostCSS plugin — imports it does not consume", () => {
	const cwd = testProject();

	it("keeps them ahead of every generated rule, where CSS still reads them", async () => {
		// A local skin and a remote font stylesheet are left for the bundler. CSS
		// ignores an `@import` that follows any other rule, and Turbopack refuses
		// to parse one, so the generated rules must land after them.
		const { css } = await runPostcss(
			`@import url("https://fonts.example/a.css");\n${entry()}@import "./skin.css";\n${BRAND_COLOR}.x {\n\tcolor: red;\n}\n`,
			{ cwd },
		);
		const nodes = nodesOf(css);
		const isPreamble = (node: ChildNode) =>
			node.type === "comment" ||
			(node.type === "atrule" && (node.name === "import" || node.name === "charset"));
		const lastImport = nodes.findLastIndex(
			(node) => node.type === "atrule" && node.name === "import",
		);

		expect(css).toContain('@import "./skin.css"');
		expect(css).not.toContain('@import "rainbowindex"');
		expectInOrder([
			["the last @import", lastImport],
			["the first node after the preamble", nodes.findIndex((node) => !isPreamble(node))],
		]);
	});

	it("keeps a leading @namespace ahead of them too", async () => {
		// `@namespace` is valid only after `@charset`/`@import` and before every
		// other at-rule and style rule. A generated rule above one does not move
		// it, it makes the browser drop it — and every `svg|circle` selector in
		// the file silently stops matching.
		const { css } = await runPostcss(
			`@charset "utf-8";\n${entry()}@namespace svg url(http://www.w3.org/2000/svg);\n${BRAND_COLOR}.x {\n\tcolor: red;\n}\n`,
			{ cwd },
		);
		const nodes = nodesOf(css);
		const namespaceAt = nodes.findIndex(
			(node) => node.type === "atrule" && node.name === "namespace",
		);
		const firstRule = nodes.findIndex(
			(node) => node.type === "rule" || (node.type === "atrule" && node.nodes !== undefined),
		);
		expectInOrder([
			["@namespace", namespaceAt],
			["the first rule", firstRule],
		]);
	});

	it.each([
		["@namespace", "@namespace svg url(http://s.example);"],
		["@layer statement", "@layer late;"],
	])("puts a font's own @import ahead of a %s that follows the entry's", async (_what, after) => {
		// Either one ends the imports, so a browser drops the font's below it.
		const { css } = await runPostcss(
			`@layer reset;\n@import url("https://x.example/a.css");\n${after}\n${entry(`@font {\n\tsans: "Inter" from google;\n}\n.x {\n\t@apply font-sans;\n}\n`)}`,
			{ cwd },
		);
		expectInOrder(css, [
			"@layer reset;",
			"https://x.example/a.css",
			"fonts.googleapis.com",
			after,
			":root {",
		]);
		expect(parseError(css)).toBeNull();
	});
});

describe("PostCSS plugin — local stylesheets that apply classes", () => {
	it("inlines them, so their roles resolve against the theme of the entry", async () => {
		// Next.js leaves `@import` to Turbopack, which would compile the skin on
		// its own, with no theme in scope, and drop `bg-brand-500` without a word.
		const cwd = testProject({ "skin.css": SKIN, "plain.css": `.plain {\n\tcolor: red;\n}\n` });
		const { css, dependencies } = await runPostcss(
			entry(
				`@import "./plain.css";\n@import "./skin.css";\n@import url("https://fonts.example/a.css");\n${BRAND_COLOR}`,
			),
			{ cwd, from: "entry.css" },
		);

		expect(css).not.toContain('@import "./skin.css"');
		expect(declarationsOf(css, '[data-ui="card"]')).toEqual(CARD);
		expect(css).toContain('@import "./plain.css"');
		expectInOrder(css, ["fonts.example", '[data-ui="card"]']);
		expect(dependencies).toContain(join(cwd, "skin.css"));
	});

	it("reads an import as the directive inliner does, so `url()` counts and a condition does not", async () => {
		const cwd = testProject({
			"skin.css": SKIN,
			"print.css": `[data-ui="sheet"] {\n\t@a bg-brand-500;\n}\n`,
		});
		const { css } = await runPostcss(
			entry(`@import url(./skin.css);\n@import "./print.css" print;\n${BRAND_COLOR}`),
			{ cwd, from: "entry.css" },
		);

		expect(css).not.toContain("url(./skin.css)");
		expect(declarationsOf(css, '[data-ui="card"]')).toEqual(CARD);
		expect(css).toContain('@import "./print.css" print');
		expect(css).not.toContain('[data-ui="sheet"]');
	});
});

describe("PostCSS plugin — stylesheets the theme is read from", () => {
	it("reports each one as a dependency, though its import stays for the bundler", async () => {
		// Next.js leaves `@import "./tokens.css"` to its bundler, which compiles
		// that file on its own. The entry's theme is still built from it, so
		// without the message an edit to the tokens never recompiles the entry.
		const cwd = testProject({ "tokens.css": BRAND_COLOR });
		const { css, result } = await runPostcss(
			entry(`@import "./tokens.css";\n.card {\n\t@apply bg-brand-500;\n}\n`),
			{ cwd, from: "entry.css" },
		);

		expect(css).toContain('@import "./tokens.css"');
		expect(declarationsOf(css, ".card")).toEqual(CARD);
		expect(result.messages).toContainEqual({
			type: "dependency",
			plugin: "rainbowindex",
			file: join(cwd, "tokens.css"),
			parent: join(cwd, "entry.css"),
		});
	});

	it("reports a file once, though it is both inlined and imported by another stylesheet", async () => {
		// card.css applies classes, so it is inlined into the entry; tokens.css
		// imports it as well and stays for the bundler, so the theme's reading of
		// tokens.css reaches card.css a second time.
		const cwd = testProject({
			"card.css": ".card {\n\t@apply bg-brand-500;\n}\n",
			"tokens.css": `@import "./card.css";\n${BRAND_COLOR}`,
		});
		const { dependencies } = await runPostcss(
			entry(`@import "./card.css";\n@import "./tokens.css";\n`),
			{ cwd, from: "entry.css" },
		);
		expect(dependencies).toEqual([join(cwd, "card.css"), join(cwd, "tokens.css")]);
	});
});
