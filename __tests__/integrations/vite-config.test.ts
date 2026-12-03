/**
 * The Vite plugin's start: how its PostCSS plugin reads an `@import` the way
 * Vite does (integrations/vite/resolver.ts), and the patch its `config` hook
 * makes — the PostCSS plugin injected unless the project configures PostCSS
 * itself.
 */

import { join } from "node:path";
import postcss from "postcss";
import type { UserConfig } from "vite";
import { describe, expect, it, vi } from "vitest";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../../src/directives/extract.js";
import { viteImportResolver } from "../../src/integrations/vite/resolver.js";
import { isImportMiss, lookUpImport } from "../../src/project/resolver.js";
import { ACTIVATE, testProject, write } from "../helpers/test-project.js";
import { injectedPostcss, resolvedConfig, vitePlugin } from "../helpers/vite.js";

/** What the `config` hook patches: Vite's config. */
type Patch = Omit<UserConfig, "plugins">;

/** The patch a fresh plugin's `config` hook makes for a project rooted at `root`. */
async function patchFor(root: string, config: UserConfig = {}): Promise<Patch> {
	return (await vitePlugin().config({ root, ...config })) ?? {};
}

describe("vite plugin — how the PostCSS plugin reads an @import", () => {
	// The order Vite's own CSS resolver reads one in, restated synchronously for
	// the entry model: `publicDir` for a path from the root, the first matching
	// alias, a bare name beside the importing file, then the Node resolver rooted
	// at `root`. Real builds of the alias and root spellings are in
	// vite-css-modules.test.ts; this holds each rule on its own.
	it("follows Vite's aliases, its public folder, its root and preferRelative", () => {
		const dir = testProject({
			"src/styles/tokens.css": "/* tokens */",
			"src/beside.css": "/* beside */",
			"public/site.css": "/* public */",
			"lib/theme.css": "/* lib */",
		});
		const at = (path: string) => join(dir, path);
		const read = viteImportResolver({
			root: dir,
			publicDir: at("public"),
			resolve: {
				alias: [
					{ find: "@", replacement: at("src") },
					{ find: "@lib", replacement: at("lib") },
					{ find: /^~(.*)$/, replacement: "$1" },
				],
			},
		});
		const content = (specifier: string) => {
			const found = lookUpImport(read, specifier, at("src/index.css"));
			return isImportMiss(found) ? null : found.content;
		};

		expect(content("@/styles/tokens.css")).toBe("/* tokens */");
		// A string alias matches the whole name or a path below it, not a prefix:
		// `@lib/…` is not `@` followed by `lib/…`.
		expect(content("@lib/theme.css")).toBe("/* lib */");
		expect(content("~./beside.css")).toBe("/* beside */");
		expect(content("/src/styles/tokens.css")).toBe("/* tokens */");
		expect(content("/site.css")).toBe("/* public */");
		expect(content("beside.css")).toBe("/* beside */");
		expect(content("/nowhere.css")).toBeNull();
	});

	it("says a file is too large rather than missing, as the Node lookup it reads through does", () => {
		// A file over the size a stylesheet may be is not a missing one, and
		// RI-1041 names the fix.
		const dir = testProject({
			"src/index.css": '@import "./big.css";',
			"src/big.css": `/*${"x".repeat(MAX_DIRECTIVE_INPUT_SIZE)}*/`,
		});
		const read = viteImportResolver({ root: dir, publicDir: "", resolve: { alias: [] } });
		expect(read("./big.css", join(dir, "src/index.css"))).toMatchObject({
			reason: "too-large",
			path: join(dir, "src/big.css"),
		});
		expect(read("./none.css", join(dir, "src/index.css"))).toEqual({ reason: "missing" });
	});
});

describe("vite plugin — the PostCSS plugin it injects", () => {
	it("is injected when the project has no postcss.config.*", async () => {
		expect(injectedPostcss(await patchFor(testProject()))).toHaveLength(1);
	});

	it("is rooted at Vite's `root`, not at the cwd it was started from", async () => {
		// The PostCSS plugin looks for the project's CSS entry under its `cwd`, and
		// that decides both the theme every stylesheet compiles against and which of
		// them is the entry at all (project/entry-kind.ts). Left at `process.cwd()`
		// an app built from a monorepo's root — `vite build --config
		// apps/web/vite.config.ts`, an Nx or Turbo task — resolved the entry of
		// whatever tree the runner started in, so a component compiled as a second
		// entry and the bundle carried two preflights.
		const nested = join(testProject(), "apps", "web");
		write(nested, "index.css", `${ACTIVATE}@color {\n\tzebra: 0.18 330;\n}\n`);
		const plugin = vitePlugin();
		const patch = (await plugin.config({ root: nested })) ?? {};
		await plugin.configResolved(resolvedConfig(nested));
		// The plugin holds its cwd in the closure `PluginCreator` returned, so the
		// only way to read it back is to run it: a stylesheet that needs the entry
		// resolves it under `nested` or not at all.
		const out = await postcss(injectedPostcss(patch)).process(
			".btn {\n\t@apply bg-zebra-500;\n}\n",
			{
				from: join(nested, "src", "Button.module.css"),
			},
		);
		expect(out.css).toContain("--color-zebra-500");
	});

	it("stays out of the way when a local postcss.config.* exists", async () => {
		expect(await patchFor(testProject({ "postcss.config.js": "export default {};" }))).toEqual({});
	});

	it.each([
		".postcssrc",
		".postcssrc.json",
		".postcssrc.yaml",
		".postcssrc.yml",
		".postcssrc.ts",
		".postcssrc.cts",
		".postcssrc.mts",
		".postcssrc.js",
		".postcssrc.cjs",
		".postcssrc.mjs",
		"postcss.config.ts",
		"postcss.config.cts",
		"postcss.config.mts",
		"postcss.config.js",
		"postcss.config.cjs",
		"postcss.config.mjs",
	])("stays out of the way when postcss-load-config would find %s", async (name) => {
		// Every place postcss-load-config looks, which is what Vite runs. An
		// injected `css.postcss` object makes Vite skip that search, so a project
		// configured through `.postcssrc.json` had its own config ignored in
		// silence.
		expect(await patchFor(testProject({ [name]: "" }))).toEqual({});
	});

	it("reads a `postcss` key in package.json as a config of the project's own", async () => {
		const dir = testProject({ "package.json": JSON.stringify({ name: "app", postcss: {} }) });
		expect(await patchFor(dir)).toEqual({});
	});

	it.each([
		["has no `postcss` key", JSON.stringify({ name: "app" })],
		["is not JSON", "{ not json"],
	])("is injected when package.json %s", async (_why, manifest) => {
		expect(injectedPostcss(await patchFor(testProject({ "package.json": manifest })))).toHaveLength(
			1,
		);
	});

	it("leaves an inline `css.postcss` object alone, and searches from a `css.postcss` path", async () => {
		// An object makes Vite skip the config search: it is the project's
		// PostCSS config, and the plugin is the project's to register in it. A
		// string is where Vite searches from instead of the root.
		const dir = testProject({ "config/postcss.config.js": "export default {};" });
		expect(await patchFor(dir, { css: { postcss: { plugins: [] } } })).toEqual({});
		expect(await patchFor(dir, { css: { postcss: join(dir, "config") } })).toEqual({});
		expect(injectedPostcss(await patchFor(dir))).toHaveLength(1);
	});

	it("reads a relative `css.postcss` path against the working directory, as Vite does", async () => {
		const cwd = testProject({ "config/postcss.config.js": "export default {};" });
		const root = testProject({});
		vi.spyOn(process, "cwd").mockReturnValue(cwd);
		expect(await patchFor(root, { css: { postcss: "config" } })).toEqual({});
	});

	describe("a config above the root", () => {
		const CONFIG = { "postcss.config.mjs": "export default {};" };

		it("counts up to the workspace root, as Vite's search does", async () => {
			const repo = testProject({
				...CONFIG,
				"pnpm-workspace.yaml": "packages: []\n",
				"apps/web/package.json": "{}",
			});
			expect(await patchFor(join(repo, "apps/web"))).toEqual({});
		});

		it("does not count past the workspace root, where Vite's search stops", async () => {
			const above = testProject({
				...CONFIG,
				"repo/pnpm-workspace.yaml": "packages: []\n",
				"repo/apps/web/package.json": "{}",
			});
			expect(injectedPostcss(await patchFor(join(above, "repo/apps/web")))).toHaveLength(1);
		});

		it("does not count above a project with no workspace", async () => {
			const above = testProject({ ...CONFIG, "app/package.json": "{}" });
			expect(injectedPostcss(await patchFor(join(above, "app")))).toHaveLength(1);
		});
	});

	it("falls back to the cwd when the config carries no root", async () => {
		// The fallback is `process.cwd()`, and with the real one this ran against
		// the repository: it passed only because the repo has no
		// `postcss.config.*`, and it walked every stylesheet in it on the way.
		// Rooted at a directory the test owns, both answers are the test's to set.
		const dir = testProject();
		vi.spyOn(process, "cwd").mockReturnValue(dir);
		expect(injectedPostcss((await vitePlugin().config({})) ?? {})).toHaveLength(1);

		write(dir, "postcss.config.js", "export default {};");
		expect(await vitePlugin().config({})).toEqual({});
	});
});
