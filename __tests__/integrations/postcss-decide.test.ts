/**
 * The PostCSS plugin's one decision about a stylesheet, asked without running
 * PostCSS: what the pass does with the text it was handed, given the project
 * around it. The plugin tests drive the whole pipeline; this pins the gate,
 * in the order the plugin's `Once` runs it — the input read off the tree, the
 * applying imports inlined, then the decision about what is left.
 */

import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { decided, inputOf, passOf } from "../../src/integrations/postcss/decide.js";
import { nodeReading } from "../../src/project/node/project.js";
import { testProject, write } from "../helpers/fs/test-project.js";

const root = testProject({
	"src/styles.css": BRAND_THEME,
	"src/skin.css": `[data-ui="card"] {\n\t@a bg-brand-500;\n}\n`,
	"src/print.css": ".page {\n\tmargin: 0;\n}\n",
});

/** One pass over the project at `at`, reading `@import` as the Node resolver does. */
function pass(at = root) {
	return passOf(nodeReading(at));
}

/**
 * The decision for `css` handed over as the file at `path` in the project at
 * `at`, or from nowhere: the input read off the tree, then the step the
 * plugin's `Once` runs (`decided`), the applying imports inlined and then the
 * decision.
 */
function decide(css: string, path?: string, at = root) {
	const from = path === undefined ? undefined : join(at, path);
	const tree = postcss.parse(css, { from });
	const { tree: inlined, decision } = decided(tree, inputOf(tree), pass(at));
	return { decision, tree, inlined };
}

describe("PostCSS plugin — deciding the compile", () => {
	it("skips a stylesheet that reaches nothing of ours", () => {
		const skip = { kind: "skip", findings: [] };
		expect(decide(".a { color: red; }\n").decision).toEqual(skip);
		expect(decide(".a { color: red; }\n", "src/plain.css").decision).toEqual(skip);
	});

	it("compiles the entry as the entry, with its own text", () => {
		const { decision } = decide(BRAND_THEME, "src/styles.css");
		expect(decision).toEqual({ kind: "entry", findings: [] });
	});

	it("reads what a stylesheet reaches through an @IMPORT, in any case", () => {
		write(root, "src/parts.css", "@color {\n\tmark: 0.5 100;\n}\n");
		const { decision } = decide('@IMPORT "./parts.css";\n', "src/barrel.css");
		expect(decision.kind).not.toBe("skip");
	});

	it("compiles a stylesheet that only applies classes as a referencing one", () => {
		const css = ".btn {\n\t@apply px-4 bg-brand-500;\n}\n";
		expect(decide(css, "src/Button.module.css").decision).toEqual({
			kind: "referencing",
			findings: [],
		});
	});

	it("judges input from nowhere the same way, under one identity", () => {
		// No file: the kind decision and the compile read the text under the
		// same `undefined` identity, so both see one Stylesheet.
		const css = ".btn {\n\t@apply px-4;\n}\n";
		expect(decide(css).decision).toEqual({ kind: "referencing", findings: [] });
		expect(decide(BRAND_THEME).decision).toEqual({ kind: "entry", findings: [] });
	});

	it("inlines a local import that applies classes, and compiles the tree it leaves", () => {
		const { decision, tree, inlined } = decide(
			`${BRAND_THEME}@import "./skin.css";\n`,
			"src/styles.css",
		);
		expect(decision.kind).toBe("entry");
		expect(inlined.files).toEqual([join(root, "src/skin.css")]);
		expect(inlined.css).toBe(tree.toString());
		expect(inlined.css).toContain("@a bg-brand-500");
	});

	it("reads an imported file's own @import where CSS reads one, not in a comment", () => {
		// A file with an `@import` of its own is left to the bundler; one whose only
		// `@import` is in a comment has none, and is inlined like any other.
		const commented = testProject({
			"src/styles.css": BRAND_THEME,
			"src/skin.css": `/* Not an @import: the file has none. */\n[data-ui="card"] {\n\t@a bg-brand-500;\n}\n`,
		});
		const { decision, inlined } = decide(
			`${BRAND_THEME}@import "./skin.css";\n`,
			"src/styles.css",
			commented,
		);
		expect(inlined.files).toEqual([join(commented, "src/skin.css")]);
		expect(decision).toEqual({ kind: "entry", findings: [] });
	});

	it("touches nothing it decides about: what it inlines is the one change to the tree", () => {
		// An import that applies no class is the bundler's, so nothing is
		// inlined; the decision reads the text, and the tree is as it was handed
		// over: the import is not spliced.
		const css = `${BRAND_THEME}@import "./print.css";\n`;
		const { decision, tree, inlined } = decide(css, "src/styles.css");
		expect(inlined.files).toEqual([]);
		expect(tree.toString()).toBe(css);
		expect(decision).toEqual({ kind: "entry", findings: [] });
	});

	it("names the candidate the entry lookup passed over, and compiles nothing for it", () => {
		// The candidate's one claim on the project is an `@import` nothing could
		// open, and the walk found the theme elsewhere: RI-1620 is this file's
		// to hear.
		const passedOver = '@import "./nope/tokens.css";\n.x { color: red; }\n';
		const project = testProject({
			"src/index.css": passedOver,
			"src/styles/tokens.css": BRAND_THEME,
		});
		const { decision } = decide(passedOver, "src/index.css", project);
		expect(decision).toEqual({
			kind: "skip",
			findings: [expect.objectContaining({ code: "RI-1620" })],
		});
		expect(decision.findings[0]?.message).toContain(
			`"${join(project, "src/styles/tokens.css")}", found by walking the project, is the entry instead`,
		);
	});

	it("skips a stylesheet with an unread import that is neither the entry nor the candidate", () => {
		const { decision } = decide('@import "./nope/tokens.css";\n.x { color: red; }\n', "other.css");
		expect(decision).toEqual({ kind: "skip", findings: [] });
	});
});
