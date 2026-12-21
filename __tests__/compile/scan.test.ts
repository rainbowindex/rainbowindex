/**
 * A scanned project's rebuild (compile/scan.ts): a byte-identical stylesheet is
 * the same theme object, so every per-theme memo downstream — the class
 * compiles above all — is kept, and a change to the stylesheet or the resolved
 * fonts is a new one. The class set is read afresh every time. A surface
 * pattern the scan will not read is RI-1404, in the surface's own words.
 */

import { describe, expect, it } from "vitest";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { rulesFor } from "../helpers/engine/compiled-css.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { scannedBuild } from "../helpers/engine/stylesheet.js";
import { entry, testProject, write } from "../helpers/fs/test-project.js";

const BASE = entry('@source "./index.html";');
const BRAND = `${BASE}\n${BRAND_COLOR}`;
const MARKUP = '<div class="p-4 bg-brand-500"></div>';

describe("a rebuild", () => {
	const cwd = testProject({ "index.html": MARKUP });

	it("of byte-identical CSS keeps the theme object and the output", async () => {
		const a = await scannedBuild(BASE, cwd);
		const b = await scannedBuild(BASE, cwd);
		expect(b.css).toBe(a.css);
		expect(b.theme).toBe(a.theme);
		expect(b.diagnostics).toEqual(a.diagnostics);
	});

	it("of changed CSS is a new theme, and changing it back gives the first output again", async () => {
		const a = await scannedBuild(BASE, cwd);
		const b = await scannedBuild(BRAND, cwd);
		expect(b.theme).not.toBe(a.theme);
		expect(rulesFor(a.css, "bg-brand-500")).toEqual([]);
		expect(rulesFor(b.css, "bg-brand-500")).toHaveLength(1);
		expect((await scannedBuild(BASE, cwd)).css).toBe(a.css);
	});

	it("keeps the theme object while the resolved fonts are the same array", async () => {
		let stable: ResolvedTheme["fonts"] | null = null;
		const resolveFonts = (fonts: ResolvedTheme["fonts"]) => (stable ??= [...fonts]);
		const a = await scannedBuild(BASE, cwd, { resolveFonts });
		const b = await scannedBuild(BASE, cwd, { resolveFonts });
		expect(b.theme).toBe(a.theme);
	});

	it("reads a changed class set against the theme it kept", async () => {
		const own = testProject({ "index.html": MARKUP });
		const a = await scannedBuild(BASE, own);
		write(own, "index.html", '<div class="p-4 bg-brand-500 m-2"></div>');
		const b = await scannedBuild(BASE, own);
		expect(b.theme).toBe(a.theme);
		expect(rulesFor(a.css, "m-2")).toEqual([]);
		expect(rulesFor(b.css, "m-2")).toHaveLength(1);
	});
});

describe("a surface pattern the glob grammar rejects", () => {
	const cwd = testProject({ "index.html": MARKUP });

	it("is RI-1404, named as the surface names its option", async () => {
		for (const patternLabel of ["CLI glob", "`sources`"]) {
			const built = await scannedBuild(BASE, cwd, {
				surfacePatterns: ["../outside/**/*.html", "index.html"],
				patternLabel,
			});
			expect(rulesFor(built.css, "p-4")).toHaveLength(1);
			expect(built.codes).toEqual(["RI-1404"]);
			expect(built.warnings[0]).toMatch(`[RI-1404] ${patternLabel} pattern rejected: `);
		}
	});
});
