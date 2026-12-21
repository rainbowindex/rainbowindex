/**
 * `rainbowindex/editor` is browser-safe by contract, not by intention.
 *
 * The entry's own doc comment promises it "behaves in browser-based editor
 * hosts (vscode.dev) exactly as it does in Node", and V3's playground runs it
 * with no server at all. Nothing enforced that: one `import` added to a module
 * five levels down — `assembly.ts` reaching the font barrel, which re-exports
 * the Google client, which caches metadata through `node:crypto` and
 * `node:fs` — would break every browser host, and the Node test suite would
 * stay green because Node has those builtins.
 *
 * So bundle the entry the way a browser host would and let the bundler answer.
 * `platform: "browser"` gives `node:*` no polyfill and no implicit external,
 * so a reachable builtin is a resolve error naming the exact importer, which
 * is the message worth failing with.
 *
 * The same check runs for `rainbowindex` itself under the `browser` condition,
 * since `package.json` maps that to `dist/browser.mjs` and a bundler will take
 * it at its word.
 */

import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { repoPath } from "../helpers/checkout/repo.js";

/** The entry's shape, for the bundle that is run rather than read. */
type EditorEntry = typeof import("../../src/entries/editor.js");

const entry = repoPath;

/** Bundle for a browser and return the code, or throw with esbuild's own text. */
async function bundleForBrowser(
	entryPoint: string,
	shape: { format: "esm" } | { format: "iife"; globalName: string } = { format: "esm" },
): Promise<string> {
	const result = await build({
		entryPoints: [entryPoint],
		bundle: true,
		write: false,
		...shape,
		platform: "browser",
		// Match tsup: the entry reads a build-time version constant.
		define: { __RI_VERSION__: '"0.0.0-test"' },
		logLevel: "silent",
	});
	return result.outputFiles.map((f) => f.text).join("\n");
}

describe("the editor entry bundles for a browser", () => {
	it("resolves with no node: builtin anywhere in its graph", async () => {
		const code = await bundleForBrowser(entry("src/entries/editor.ts"));
		// A resolve failure throws above. This catches the other shape: a
		// `node:` specifier that survived into the output as a dynamic import
		// or a string the bundler never looked at.
		expect(code).not.toMatch(/["']node:[a-z/]+["']/);
	});

	it("carries the stylesheet renderer, not just the analyzers", async () => {
		// The entry publishes no renderer of its own: a session's `render()` is
		// what reaches `renderStylesheet`, and that pulls assembly.ts, which is
		// the module that made this test necessary. So run the bundle and render
		// through a session — a renderer that fell out of the graph, or one that
		// needs something a browser bundle does not carry, fails here.
		const code = await bundleForBrowser(entry("src/entries/editor.ts"), {
			format: "iife",
			globalName: "rainbowindexEditor",
		});
		expect(code).toContain("renderStylesheet");
		expect(code).toContain("@font-face");

		const bundled = new Function(`${code}\nreturn rainbowindexEditor;`)() as EditorEntry;
		expect("renderStylesheet" in bundled).toBe(false);
		const session = bundled.createEditorSession({ css: BRAND_COLOR });
		const rendered = session.render(["flex", "bg-brand-500"], { userCSS: "" });
		expect(rendered.css).toContain(".flex");
		expect(rendered.css).toContain("--color-brand-500");
	});

	it("bundles the browser entry too", async () => {
		const code = await bundleForBrowser(entry("src/entries/browser.ts"));
		expect(code).not.toMatch(/["']node:[a-z/]+["']/);
	});
});
