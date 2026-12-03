/**
 * The surfaces that read a stylesheet's `@import`s before they compile it —
 * `compileProject` given a `cssPath`, the CLI's `build`, and an editor session
 * given a host's resolver — each over the inliner imports.test.ts holds to
 * its policy.
 */

import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { buildCSS } from "../../src/cli/build.js";
import { cliContext } from "../../src/cli/context.js";
import { compileProject } from "../../src/compile/index.js";
import { createEditorSession } from "../../src/editor/session.js";
import { memoryTree } from "../helpers/memory-tree.js";
import { KEEP_FONTS } from "../helpers/stylesheet.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { codesOf, type Heard, heard } from "../helpers/diagnostics.js";
import { testProject, write, entry } from "../helpers/test-project.js";
import { collect } from "../../src/report.js";

let dir: string;
beforeEach(() => {
	dir = testProject({}, { perTest: true });
});

/** The CLI's `build` of the project, scanning its `.tsx` files, and what it reported. */
async function build(cssFile?: string): Promise<{ css: string } & Heard> {
	const said = collect();
	const globs = ["src/**/*.tsx"];
	const { css } = await buildCSS(
		cssFile === undefined ? { globs } : { cssFile, globs },
		cliContext(dir, { report: said }),
	);
	return { css, ...heard(said) };
}

describe("an @IMPORT, in any case", () => {
	it("reaches the theme through compileProject", async () => {
		const css = '@IMPORT "rainbowindex";\n@IMPORT "./tokens.css";';
		const entryPath = write(dir, "src/index.css", css);
		write(dir, "src/tokens.css", BRAND_COLOR);
		const result = await compileProject({
			css,
			cssPath: entryPath,
			classNames: ["bg-brand-500"],
			resolveFonts: KEEP_FONTS,
		});
		expect(result.css).toContain("--color-brand-500");
	});
});

describe("compileProject", () => {
	it("reads directives from an imported file once cssPath is given", async () => {
		const entryPath = write(dir, "src/index.css", entry('@import "./tokens.css";'));
		write(dir, "src/tokens.css", BRAND_COLOR);
		const result = await compileProject({
			css: entry('@import "./tokens.css";'),
			cssPath: entryPath,
			classNames: ["bg-brand-500"],
			resolveFonts: KEEP_FONTS,
		});
		expect(result.css).toContain("--color-brand-500");
		expect(result.css).toContain(".bg-brand-500");
	});

	it("leaves imports alone without a cssPath", async () => {
		const result = await compileProject({
			css: entry('@import "./tokens.css";'),
			classNames: ["bg-brand-500"],
			resolveFonts: KEEP_FONTS,
		});
		expect(result.css).not.toContain("--color-brand-500");
		expect(result.css).toContain('@import "./tokens.css";');
	});

	it("reads no path from the root, whose root it does not know", async () => {
		const entryPath = write(dir, "src/index.css", entry('@import "/src/tokens.css";'));
		write(dir, "src/tokens.css", BRAND_COLOR);
		write(dir, "src/src/tokens.css", "@color { brand: 0.5 120; }");
		const result = await compileProject({
			css: entry('@import "/src/tokens.css";'),
			cssPath: entryPath,
			classNames: ["bg-brand-500"],
			resolveFonts: KEEP_FONTS,
		});
		// Neither the project's file nor the one the entry's folder would name.
		expect(result.css).not.toContain("--color-brand-500");
		expect(result.css).toContain('@import "/src/tokens.css";');
	});
});

describe("the CLI build", () => {
	it("emits an imported file's tokens, classes, and CSS exactly once", async () => {
		write(dir, "src/index.css", entry('@import "./tokens.css";'));
		write(dir, "src/tokens.css", `${BRAND_COLOR}.token-rule { color: red; }`);
		write(dir, "src/App.tsx", 'export const A = () => <b className="bg-brand-500" />;');

		const { css, codes } = await build("src/index.css");
		expect(css).toContain("--color-brand-500");
		expect(css).toContain(".bg-brand-500");
		expect(css.match(/\.token-rule/g)).toHaveLength(1);
		expect(css).not.toContain('@import "./tokens.css"');
		expect(codes).toEqual([]);
	});

	it("reads a conditioned import the way a bundler does", async () => {
		// Tailwind's documented pattern for a theme in a layer. The tokens are the
		// theme, the file's own rule stays inside the layer its import names, and
		// every directive says the layer does not apply to it — which is what Vite
		// builds from the same stylesheet.
		write(
			dir,
			"src/index.css",
			'@layer theme, base;\n@import "./theme.css" layer(theme);\nh1 { font-size: 2rem; }',
		);
		write(dir, "src/theme.css", `${BRAND_COLOR}.token-rule { color: red; }`);
		write(dir, "src/App.tsx", 'export const A = () => <b className="bg-brand-500" />;');

		const { css, codes } = await build("src/index.css");
		expect(css).toContain("--color-brand-500");
		expect(css).toContain(".bg-brand-500");
		expect(css).toMatch(/@layer theme \{\s*\.token-rule \{ color: red; \}\s*\}/);
		expect(css).not.toContain("@import");
		expect(css).not.toMatch(/@color\s*\{/);
		expect(codes).toEqual(["RI-1036"]);
	});

	it("writes a file imported with a condition and without one in both places", async () => {
		// As Vite does: `.a` in `@media print`, and again unconditionally.
		write(
			dir,
			"src/index.css",
			'@import "./a.css" print;\n@import "./a.css";\nh1 { font-size: 2rem; }',
		);
		write(dir, "src/a.css", ".a { color: red; }");
		write(dir, "src/App.tsx", 'export const A = () => <b className="a" />;');

		const { css } = await build("src/index.css");
		expect(css).toMatch(/@media print \{\s*\.a \{ color: red; \}\s*\}/);
		expect(css.match(/\.a \{ color: red; \}/g)).toHaveLength(2);
	});

	it("reads a path from the project's root, as Vite builds it", async () => {
		write(dir, "src/index.css", '@import "/src/styles/tokens.css";\nh1 { font-size: 2rem; }');
		write(dir, "src/styles/tokens.css", BRAND_COLOR);
		write(dir, "src/App.tsx", 'export const A = () => <b className="bg-brand-500" />;');

		// No `--css`: the barrel is the entry the lookup finds, and its `h1` is built.
		const { css } = await build();
		expect(css).toContain(".bg-brand-500");
		expect(css).toContain("font-size: 2rem");
		expect(css).not.toContain("@import");
	});

	it("names the entry by the file it opens, so a cycle back to it is caught", async () => {
		// `--css` spelled through a symlinked folder, with a partial that imports
		// the entry back. The cycle guard compares the file each import opens with
		// the entry's own identity, so the entry has to be named by the file too:
		// by the spelling alone the partial's `./index.css` would be a new file,
		// and the entry's `h1` emitted twice.
		write(dir, "real/index.css", '@import "./tokens.css";\nh1 { font-size: 2rem; }');
		write(dir, "real/tokens.css", `@import "./index.css";\n${BRAND_COLOR}`);
		write(dir, "src/App.tsx", 'export const A = () => <b className="bg-brand-500" />;');
		symlinkSync(join(dir, "real"), join(dir, "alias"), "dir");

		const { css, codes } = await build("alias/index.css");
		expect(css).toContain(".bg-brand-500");
		expect(css.match(/font-size: 2rem/g)).toHaveLength(1);
		expect(codes).toEqual(["RI-1042"]);
	});

	it("reports an unresolved import instead of failing", async () => {
		write(dir, "src/index.css", entry('@import "./gone.css";'));
		write(dir, "src/App.tsx", 'export const A = () => <b className="flex" />;');
		expect((await build("src/index.css")).codes).toEqual(["RI-1041"]);
	});
});

describe("an editor session", () => {
	const ENTRY = entry('@import "./tokens.css";');

	it("reads imported directives through a host resolver", () => {
		const session = createEditorSession({
			css: ENTRY,
			cssPath: "/index.css",
			resolveImport: memoryTree({ "/tokens.css": BRAND_COLOR }).resolve,
		});
		expect(Object.keys(session.theme.colors)).toContain("brand");
		expect(session.importedFiles).toEqual(["/tokens.css"]);
	});

	it("reads an edit to an imported file on invalidate, which setCss of the same entry does not", () => {
		// The entry's text is unchanged, so `setCss` has nothing to do: a host
		// calls `invalidate()` when an imported file changes.
		const files = memoryTree({ "/tokens.css": BRAND_COLOR });
		const session = createEditorSession({
			css: ENTRY,
			cssPath: "/index.css",
			resolveImport: files.resolve,
		});
		const before = session.swatch("brand", 500)?.light.css;
		expect(before).toBeDefined();

		files.write("/tokens.css", "@color { brand: 0.18 30; }");
		session.setCss(ENTRY);
		expect(session.swatch("brand", 500)?.light.css).toBe(before);

		session.invalidate();
		expect(session.swatch("brand", 500)?.light.css).not.toBe(before);
		expect(session.importedFiles).toEqual(["/tokens.css"]);
	});

	it("reads no import without a resolver", () => {
		const session = createEditorSession({ css: ENTRY });
		expect(Object.keys(session.theme.colors)).not.toContain("brand");
		expect(session.importedFiles).toEqual([]);
	});

	it("surfaces an import failure as a diagnostic", () => {
		const session = createEditorSession({
			css: entry('@import "./gone.css";'),
			cssPath: "/index.css",
			resolveImport: () => null,
		});
		expect(codesOf(session.diagnostics)).toEqual(["RI-1041"]);
	});
});
