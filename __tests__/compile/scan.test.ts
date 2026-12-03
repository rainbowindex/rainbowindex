/**
 * A scanned project's rebuild (compile/scan.ts): a byte-identical stylesheet is
 * the same theme object, so every per-theme memo downstream — the class
 * compiles above all — is kept, and a change to the stylesheet or the resolved
 * fonts is a new one. The class set is read afresh every time.
 */

import { describe, expect, it } from "vitest";
import type { FontResolver } from "../../src/compile/pipeline.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { scannedBuild } from "../helpers/stylesheet.js";
import { entry, testProject, write } from "../helpers/test-project.js";

const BASE = entry('@source "./index.html";');
const BRAND = `${BASE}\n${BRAND_COLOR}`;
const MARKUP = '<div class="p-4 bg-brand-500"></div>';

/** The build of `css` in `cwd`, with the fonts as `@font` wrote them unless `resolveFonts` says otherwise. */
const build = async (cwd: string, css: string, resolveFonts?: FontResolver) =>
	(await scannedBuild(css, cwd, { resolveFonts })).entry;

describe("a rebuild", () => {
	const cwd = testProject({ "index.html": MARKUP });

	it("of byte-identical CSS keeps the theme object and the output", async () => {
		const a = await build(cwd, BASE);
		const b = await build(cwd, BASE);
		expect(b.compiled.css).toBe(a.compiled.css);
		expect(b.compiled.theme).toBe(a.compiled.theme);
		expect(b.compiled.diagnostics).toEqual(a.compiled.diagnostics);
	});

	it("of changed CSS is a new theme, and changing it back gives the first output again", async () => {
		const a = await build(cwd, BASE);
		const b = await build(cwd, BRAND);
		expect(b.compiled.theme).not.toBe(a.compiled.theme);
		expect(a.compiled.css).not.toContain(".bg-brand-500");
		expect(b.compiled.css).toContain(".bg-brand-500");
		expect((await build(cwd, BASE)).compiled.css).toBe(a.compiled.css);
	});

	it("keeps the theme object while the resolved fonts are the same array", async () => {
		let stable: ResolvedTheme["fonts"] | null = null;
		const resolveFonts = (fonts: ResolvedTheme["fonts"]) => (stable ??= [...fonts]);
		const a = await build(cwd, BASE, resolveFonts);
		const b = await build(cwd, BASE, resolveFonts);
		expect(b.compiled.theme).toBe(a.compiled.theme);
	});

	it("reads a changed class set against the theme it kept", async () => {
		const own = testProject({ "index.html": MARKUP });
		const a = await build(own, BASE);
		write(own, "index.html", '<div class="p-4 bg-brand-500 m-2"></div>');
		const b = await build(own, BASE);
		expect(b.compiled.theme).toBe(a.compiled.theme);
		expect(a.compiled.css).not.toContain(".m-2");
		expect(b.compiled.css).toContain(".m-2");
	});
});
