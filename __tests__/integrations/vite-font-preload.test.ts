/**
 * The `<link rel="preload">` tags the Vite plugin adds to a page for each face
 * the entry marks `preload: true` (integrations/vite/preload.ts), and the
 * RI-1222 it says once for a face Vite would rewrite under a hashed name.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { entry, testProject } from "../helpers/fs/test-project.js";
import { fakeServer, startedPlugin, warned } from "../helpers/engine/vite.js";

/** An entry whose `sans` slot has one preloaded face per src. */
const fontCSS = (...srcs: string[]) =>
	entry(
		`@font {\n  sans {\n    family: "Brand";\n${srcs
			.map((src, i) => `    face { src: url("${src}"); weight: ${400 + i * 100}; preload: true; }`)
			.join("\n")}\n  }\n}\n`,
	);

/**
 * The tags a page gets, with nothing transformed yet — a cold dev start, so
 * the theme comes off disk. `public/fonts/brand.woff2` exists; nothing else does.
 */
async function preload(
	entries: Record<string, string>,
	{ base = "/", path = "/index.html" }: { base?: string; path?: string } = {},
) {
	const dir = testProject({ "public/fonts/brand.woff2": "", ...entries });
	const server = fakeServer(dir, { base });
	const vite = await startedPlugin(server);
	const html = () => vite.transformIndexHtml("", { path, filename: join(dir, "index.html") });
	/** What the server's logger said about unpreloadable faces, so far. */
	const unpreloadable = () => withCode(warned(server.logger), "RI-1222");
	return { html, unpreloadable, hrefs: async () => (await html()).map((tag) => tag.attrs?.href) };
}

describe("vite plugin — font preload", () => {
	it("links a face in public/ where Vite serves it", async () => {
		const { html } = await preload({ "index.css": fontCSS("/fonts/brand.woff2") });
		expect(await html()).toEqual([
			{
				tag: "link",
				attrs: {
					rel: "preload",
					href: "/fonts/brand.woff2",
					as: "font",
					type: "font/woff2",
					crossorigin: true,
				},
				injectTo: "head",
			},
		]);
	});

	it("puts the link under Vite's base, relative to the page when base is relative", async () => {
		const css = { "index.css": fontCSS("/fonts/brand.woff2") };
		expect(await (await preload(css, { base: "/app/" })).hrefs()).toEqual([
			"/app/fonts/brand.woff2",
		]);
		expect(await (await preload(css, { base: "./", path: "/nested/index.html" })).hrefs()).toEqual([
			"../fonts/brand.woff2",
		]);
	});

	it("passes an absolute URL through as written", async () => {
		const { hrefs } = await preload({
			"index.css": fontCSS("https://cdn.example.com/brand.woff2", "//cdn.example.com/b.woff2"),
		});
		expect(await hrefs()).toEqual([
			"https://cdn.example.com/brand.woff2",
			"//cdn.example.com/b.woff2",
		]);
	});

	it("links the entry's faces, not those of another stylesheet", async () => {
		// The snapshot's theme: the entry's. A second stylesheet's faces are
		// preloaded by no compile, so a link to them fetched a font nothing uses.
		const { hrefs } = await preload({
			"index.css": fontCSS("/fonts/brand.woff2"),
			"b.css": fontCSS("https://cdn.example.com/b.woff2"),
		});
		expect(await hrefs()).toEqual(["/fonts/brand.woff2"]);
	});

	it("links nothing Vite rewrites, and says so once per face", async () => {
		// Relative: bundled under a hashed name. `/src/…`: not in public/, so Vite
		// resolves it from the root and hashes it too.
		const { html, unpreloadable } = await preload({
			"index.css": fontCSS("./brand.woff2", "/src/brand.woff2"),
		});
		expect(await html()).toEqual([]);
		await html();
		expect(unpreloadable()).toEqual([
			expect.stringContaining('"./brand.woff2"'),
			expect.stringContaining('"/src/brand.woff2"'),
		]);
	});

	it("keeps RI-1222 quiet for an entry that silences it", async () => {
		// The warning starts with its code, like every other, so a reader of the
		// log can match it — which is how `unpreloadable` finds it, by the
		// anchored reader — and the entry's own `ri-disable` reaches it.
		const quiet = await preload({
			"index.css": `/* ri-disable RI-1222 */\n${fontCSS("./quiet.woff2")}`,
		});
		await quiet.html();
		expect(quiet.unpreloadable()).toEqual([]);

		const loud = await preload({ "index.css": fontCSS("./loud.woff2") });
		await loud.html();
		expect(loud.unpreloadable()).toEqual([expect.stringContaining('@font face "./loud.woff2"')]);
	});
});
