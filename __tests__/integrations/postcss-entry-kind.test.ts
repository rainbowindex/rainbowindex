/**
 * Which compile the PostCSS plugin gives a stylesheet when the answer is not in
 * its own text: an entry whose theme lives in an `@import`, and a component
 * that `@import`s the entry. postcss-decide.test.ts pins the decision one level
 * down, without PostCSS.
 *
 * The decision is entry activation, read through the stylesheet's imports
 * rather than off the file as the plugin received it. Vite inlines every
 * `@import` before a PostCSS plugin runs and nothing else does, so read off
 * the file alone, an entry whose tokens live in a partial is a stylesheet that
 * merely consumes under postcss-cli, Next.js, webpack and Parcel — and its
 * whole generated stylesheet disappears, with no warning, on exactly the
 * pipelines docs/postcss-plugin.md is written for.
 */

import { basename, dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BRAND_SPACING, BRAND_THEME } from "../helpers/fixture-css.js";
import { compileScannedProject } from "../../src/compile/scan.js";
import { compiledAs, declared, tokenLayer } from "../helpers/compiled-css.js";
import { runPostcssFile } from "../helpers/postcss.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";

// The real scan, observed: an entry runs it and a referencing compile does not.
vi.mock("../../src/compile/scan.js", async (original) =>
	(await import("./observed-scan.js")).observeScan(await original()),
);
beforeEach(() => {
	vi.mocked(compileScannedProject).mockClear();
});

const ENTRY = '@import "./tokens.css";\n.card {\n\t@apply px-4 bg-brand-500;\n}\n';

/** The file at `path` in `root`, compiled as a bundler hands it over: its own text, imports and all. */
const compileFile = (root: string, path = "src/styles.css") => runPostcssFile(root, path);

describe("PostCSS plugin — an entry whose theme lives in an @import", () => {
	it("compiles it as the entry it is, with no bundler pre-inlining", async () => {
		const dir = testProject({ "src/styles.css": ENTRY, "src/tokens.css": BRAND_SPACING });
		const { css, codes, dependencies } = await compileFile(dir);

		// The whole generated stylesheet: the project's own base, and preflight.
		expect(compiledAs(css)).toBe("entry");
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
		expect(tokenLayer(css)).toEqual([]);
		expect(codes).not.toContain("RI-1615");
		expect(dependencies).toContain(join(dir, "src/tokens.css"));
		expect(compileScannedProject).toHaveBeenCalled();
	});

	it("answers the same whether or not the partial happens to apply a class", async () => {
		// What made the defect so easy to miss: one unrelated `@apply` in the partial
		// put it through the plugin's own inliner, and the entry came back.
		const bare = await compileFile(
			testProject({ "src/styles.css": ENTRY, "src/tokens.css": BRAND_SPACING }),
		);
		const withApply = await compileFile(
			testProject({
				"src/styles.css": ENTRY,
				"src/tokens.css": `${BRAND_SPACING}.shared {\n\t@apply flex;\n}\n`,
			}),
		);

		expect(compiledAs(bare.css)).toBe("entry");
		expect(compiledAs(withApply.css)).toBe("entry");
		expect(declared(bare.css, "spacing")).toEqual(declared(withApply.css, "spacing"));
	});

	it("follows a chain of plain @imports to the directives at the end", async () => {
		const dir = testProject({
			"src/styles.css": '@import "./a.css";\n.card {\n\t@apply px-4 bg-brand-500;\n}\n',
			"src/a.css": '@import "./tokens.css";\n',
			"src/tokens.css": BRAND_SPACING,
		});
		const { css } = await compileFile(dir);
		expect(compiledAs(css)).toBe("entry");
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
	});

	it("is not flipped by a `@reference` inside the partial it imports", async () => {
		// The partial keeps one for the compile a bundler gives it on its own. Read
		// as part of the entry it names nothing, so both inliners drop a nested one —
		// and this decision must not see it either, or an entry would turn into a
		// referencing stylesheet because a file it imports has a `@reference` in it.
		const dir = testProject({
			"src/styles.css": ENTRY,
			"src/tokens.css": `@reference "./elsewhere.css";\n${BRAND_SPACING}`,
			"src/elsewhere.css": "@color {\n\tbrand: 0.7 30;\n}\n",
		});
		const { css, codes } = await compileFile(dir);
		expect(compiledAs(css)).toBe("entry");
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
		expect(codes).not.toContain("RI-1617");
	});

	it("keeps compiling a file that assembles a partial no entry of its own builds", async () => {
		// One import of an entry and one of a plain partial. Refusing this file would
		// lose the spacing only it assembles, so it stays the entry it is.
		const dir = testProject({
			"src/tokens.css": BRAND_THEME,
			"src/spacing.css": "@spacing {\n\tbase: 0.5rem;\n}\n",
			"src/styles.css":
				'@import "./tokens.css";\n@import "./spacing.css";\n.card {\n\t@apply px-4 bg-brand-500;\n}\n',
		});
		const { css } = await compileFile(dir);
		expect(compiledAs(css)).toBe("entry");
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
	});
});

describe("PostCSS plugin — a component that @imports the entry", () => {
	// What the entry says about itself must not decide this. The package import is
	// the documented spelling and the only one a predicate reading a single file
	// could key on; an entry that activates through its own directives is the
	// spelling that was read wrong twice, and off the candidate paths it is the
	// lookup itself that has to answer. All three are the same shape.
	it.each([
		["the entry carries the package import", `${ACTIVATE}${BRAND_SPACING}`, "src/styles/app.css"],
		["the entry activates through its own directives", BRAND_SPACING, "src/styles/app.css"],
		["neither file is on a candidate path", BRAND_SPACING, "src/css/zz-theme.css"],
	])("is a referencing stylesheet — %s", async (_why, theme, entryPath) => {
		// The mirror image of the entry above, written identically: the theme is
		// reached through an `@import` either way. Compiled as an entry of its
		// own — which is what reading the assembled text alone made it — this file
		// emitted a second preflight and a second `:root`, and in the bundle the
		// later copy of the reset overrode the entry's own `h1`.
		const component = `${dirname(entryPath)}/a-card.css`;
		const dir = testProject({
			[entryPath]: `${theme}h1 {\n\tfont-size: 2rem;\n}\n`,
			[component]: `@import "./${basename(entryPath)}";\n.card {\n\t@apply px-4 bg-brand-500;\n}\n`,
		});
		const { css } = await compileFile(dir, component);

		expect(compiledAs(css)).toBe("referencing");
		expect(css).not.toContain("font-size: inherit");
		expect(css).toContain(".card {");
		expect(compileScannedProject).not.toHaveBeenCalled();
		// The theme still reaches its `@apply`: the entry it imports is the entry
		// the referencing compile reads.
		expect(tokenLayer(css)).toEqual([expect.stringMatching(/^--color-brand-500: /)]);
	});

	it("is still referencing when it is a CSS module that imports nothing with directives", async () => {
		// The line the decision draws has not moved: an `@import` that reaches no
		// directives changes nothing.
		const dir = testProject({
			"src/styles.css": `${ACTIVATE}${BRAND_SPACING}`,
			"src/shared.css": ".shared {\n\tcolor: red;\n}\n",
			"src/Button.module.css": '@import "./shared.css";\n.btn {\n\t@apply px-4 bg-brand-500;\n}\n',
		});
		const { css } = await compileFile(dir, "src/Button.module.css");
		expect(compiledAs(css)).toBe("referencing");
		expect(tokenLayer(css)).not.toEqual([]);
		expect(compileScannedProject).not.toHaveBeenCalled();
	});
});
