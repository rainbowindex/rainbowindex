import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BRAND_COLOR, BRAND_THEME } from "../fixtures/fixture-css.js";
import { compileStylesheet, KEEP_FONTS, scannedBuild } from "./stylesheet.js";
import { entry, testProject } from "../fs/test-project.js";

describe("compileStylesheet", () => {
	it("keeps a `from google` slot as written, so nothing is fetched", async () => {
		const fetched = vi.fn(() => Promise.reject(new Error("fetched")));
		vi.stubGlobal("fetch", fetched);
		const { css, codes } = await compileStylesheet('@font { sans: "Onest" from google; }');
		expect(fetched).not.toHaveBeenCalled();
		expect(codes).toEqual([]);
		expect(css).toContain("--font-sans:");
	});

	it("takes a font resolver of the test's own instead", async () => {
		const resolveFonts = vi.fn(KEEP_FONTS);
		await compileStylesheet('@font { sans: "Onest" from google; }', [], { resolveFonts });
		expect(resolveFonts).toHaveBeenCalledTimes(1);
	});

	it("leaves an @import as written with no cssPath, and inlines it with one", async () => {
		const dir = testProject({ "tokens.css": BRAND_COLOR });
		const css = entry('@import "./tokens.css";\n');
		expect((await compileStylesheet(css, ["bg-brand-500"])).css).not.toContain(".bg-brand-500");
		const inlined = await compileStylesheet(css, ["bg-brand-500"], {
			cssPath: join(dir, "index.css"),
		});
		expect(inlined.css).toContain(".bg-brand-500");
	});

	it("passes the rest of compileProject's options through", async () => {
		const css = ".a { margin: --spacing(4); }";
		expect((await compileStylesheet(css)).userCSS).toContain("calc(4 * var(--spacing))");
		expect((await compileStylesheet(css, [], { processCssFunctions: false })).userCSS).toContain(
			"--spacing(4)",
		);
		const scanned = await compileStylesheet("", [], {
			sources: [{ content: '<div class="p-4"></div>' }],
		});
		expect(scanned.classNames).toContain("p-4");
	});
});

describe("scannedBuild", () => {
	it("scans a fresh project holding the files it is handed", async () => {
		const build = await scannedBuild(entry('@source "./index.html";\n'), {
			"index.html": '<div class="p-4"></div>',
		});
		expect(build.css).toContain(".p-4");
		expect(build.codes).toEqual([]);
		expect(build.entry.compiled.css).toBe(build.css);
	});

	it("builds again in a folder it is handed, its imports resolved there", async () => {
		const cwd = testProject({ "tokens.css": BRAND_COLOR, "index.html": "" });
		const first = await scannedBuild(BRAND_THEME, cwd);
		const again = await scannedBuild(entry('@import "./tokens.css";\n'), first.cwd, {
			cssPath: join(cwd, "index.css"),
		});
		expect(again.cwd).toBe(cwd);
		expect(again.theme.colors.brand).toEqual(first.theme.colors.brand);
		expect(again.entry.imports).toEqual([join(cwd, "tokens.css")]);
	});
});
