/**
 * The client theme snapshot the Vite plugin serves: `virtual:rainbowindex/snapshot`
 * publishes the entry's theme, every module that imports the package imports it
 * first, and a hot update of a file the theme rests on sends it again. Without
 * it `ri()` merges against no theme at all and guesses.
 *
 * vite-hmr.test.ts holds the same update through a real dev server's socket.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entry, testProject, write } from "../helpers/fs/test-project.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import {
	configuredPlugin,
	fakeServer,
	type FakeServer,
	moduleNode,
	servedEntry,
	startedPlugin,
} from "../helpers/engine/vite.js";
import { SNAPSHOT_IDS } from "../../src/integrations/snapshot-module.js";

const THEMED_CSS = entry(`@text { lg: 1.125rem, 1.5; }\n${BRAND_COLOR}`);
/** An entry whose theme is partly behind `@import "./tokens.css"`. */
const IMPORTING_CSS = entry(`@import "./tokens.css";\n${BRAND_COLOR}`);
const PLAIN_CSS = `.a { color: red; }\n`;
const { id: SNAPSHOT_ID, resolvedId: RESOLVED_ID } = SNAPSHOT_IDS.vite;

/**
 * A dev server that has served one themed CSS entry, `css` as its `index.css`,
 * with `files` written beside it.
 */
async function themedPlugin(css: string = THEMED_CSS, files: Record<string, string> = {}) {
	const dir = testProject({ "index.css": css, ...files });
	return { dir, ...(await servedEntry(dir, css)) };
}

/**
 * The snapshot module as the dev server holds it once it has been served,
 * resting on `files` — what `load` declared, and what Vite records as the
 * module's imports. Hands back the module, which is what a hot update names.
 */
function serveSnapshot(server: FakeServer, files: readonly string[]) {
	const snapshot = moduleNode({
		id: RESOLVED_ID,
		importedModules: new Set(files.map((file) => moduleNode({ file }))),
	});
	server.modulesById.set(RESOLVED_ID, snapshot);
	return snapshot;
}

describe("vite plugin — the snapshot module", () => {
	it("resolves the virtual id to a NUL-prefixed module id", async () => {
		const { vite } = await themedPlugin();
		expect(await vite.resolveId(SNAPSHOT_ID)).toBe(RESOLVED_ID);
		expect(await vite.resolveId("some-other-module")).toBeNull();
	});

	it("serves a module that publishes the entry's theme", async () => {
		const code = await (await themedPlugin()).vite.snapshot();
		expect(code).toContain('from "rainbowindex"');
		expect(code).toContain("publishSnapshot(hydrateSnapshot(");
		// The theme itself, not a placeholder: the project's own tokens.
		expect(code).toContain('"lg"');
		expect(code).toContain('"brand"');
		// Self-accepting, so a theme edit does not reload the whole page.
		expect(code).toContain("import.meta.hot.accept()");
	});

	it("publishes a theme that lives behind an @import", async () => {
		// The plugin is `enforce: "pre"`, so it sees the entry BEFORE Vite inlines
		// its imports. A snapshot built from that raw text is empty for the
		// documented start, which puts the whole theme behind
		// `@import "rainbowindex/tailwind.css"` — and `ri()` would guess.
		const code = await (
			await themedPlugin(IMPORTING_CSS, {
				"tokens.css": `@text { imported: 2rem, 1.5; }\n`,
			})
		).vite.snapshot();
		expect(code).toContain('"imported"');
		expect(code).toContain('"brand"');
	});

	it("publishes the theme Vite reads, not one behind an alias only other tools apply", async () => {
		// tsconfig `paths` and rainbowindex.json `aliases` are for the tools with no
		// bundler config; Vite applies neither to a stylesheet's `@import`, so the
		// theme the page gets is the one without what they point at.
		const code = await (
			await themedPlugin(entry(`@import "@/extra.css";\n@import "#x";\n${BRAND_COLOR}`), {
				"extra.css": `@text { aliased: 2rem, 1.5; }\n`,
				"tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }),
				"rainbowindex.json": JSON.stringify({ aliases: { "#x": "extra.css" } }),
			})
		).vite.snapshot();
		expect(code).toContain('"brand"');
		expect(code).not.toContain('"aliased"');
	});

	it("survives an import it cannot resolve rather than taking the server down", async () => {
		// A resolver fault in `load` would be a dev-server crash, so the snapshot
		// degrades to what it can see instead of throwing.
		const code = await (
			await themedPlugin(entry(`@import "./nope.css";\n${BRAND_COLOR}`))
		).vite.snapshot();
		expect(code).toContain('"brand"');
	});

	it("serves nothing for any other id", async () => {
		const { vite } = await themedPlugin();
		expect(await vite.load("\0virtual:something-else")).toBeNull();
	});

	it("publishes the entry's theme, not every stylesheet that activates", async () => {
		// The theme every command reads, and every other stylesheet expands
		// against. Merging every activating file put a CSS module's own
		// `@utility` and a second stylesheet's colours in the client's theme,
		// and in no compile's.
		const code = await (
			await themedPlugin(THEMED_CSS, {
				"other.css": entry(`@color { zed: 0.1 20; }\n`),
				"Card.module.css": `@utility card-pad { padding: 3rem; }\n`,
			})
		).vite.snapshot();
		expect(code).toContain('"brand"');
		expect(code).not.toContain('"zed"');
		expect(code).not.toContain("card-pad");
	});

	it("finds the theme on disk when loaded before any CSS is transformed", async () => {
		// In a build this module is the first import of the first entry, so
		// Rollup can load it before index.css has been through `transform`. That
		// silently shipped an empty theme, and the class merge was wrong in the
		// exact way the whole feature exists to prevent.
		const dir = testProject({ "index.css": THEMED_CSS });
		const vite = await configuredPlugin(dir);
		const code = await vite.snapshot();
		expect(code).toContain('"lg"');
		expect(code).toContain('"brand"');
	});

	it("reads the entry off disk, as generate-snapshot does, whatever transform last saw", async () => {
		// The plugin runs `pre`, so a transform sees the entry with its `@import`s
		// still in it: the theme is read the one way, resolving them itself.
		const dir = testProject({ "index.css": THEMED_CSS });
		const vite = await configuredPlugin(dir);
		await vite.transform(entry(`@text { fromtransform: 1rem, 1.5; }\n`), join(dir, "index.css"));
		const code = await vite.snapshot();
		expect(code).toContain('"lg"');
		expect(code).not.toContain('"fromtransform"');
	});
});

describe("vite plugin — the snapshot import it prepends", () => {
	/** `code` through the plugin pair as the module `name`, once a themed entry is served. */
	async function transformed(code: string, name = "App.tsx") {
		const { dir, vite } = await themedPlugin();
		return vite.transform(code, join(dir, name));
	}

	it("prepends the snapshot import to a module that imports the package", async () => {
		const code = `import { ri } from "rainbowindex";\nexport const A = () => ri("text-lg");\n`;
		// Before the module body: ES imports evaluate in order, so the theme is
		// published before any ri() call in this module can run.
		expect(await transformed(code)).toBe(`import "${SNAPSHOT_ID}";${code}`);
	});

	// `recipe()` merges through the same module-level `ri()`, so a module that
	// reaches it only through `rainbowindex/recipe` needs the theme as much as
	// one that imports `ri` itself. Without it a recipe dropped `text-brand-700`
	// beside `text-sm` in the browser, in this repository's own Vite example.
	it("prepends it to a module that reaches ri() only through rainbowindex/recipe", async () => {
		const code = `import { recipe } from "rainbowindex/recipe";\nexport const button = recipe({});\n`;
		expect(await transformed(code, "Button.tsx")).toBe(`import "${SNAPSHOT_ID}";${code}`);
	});

	it("prepends it to a module that reaches ri() through a dynamic import", async () => {
		const code = `const { ri } = await import("rainbowindex");\n`;
		expect(await transformed(code)).toBe(`import "${SNAPSHOT_ID}";${code}`);
	});

	it("requires it in a module compiled to CommonJS, which an import statement would turn into ESM", async () => {
		const code = `const { ri } = require("rainbowindex");\nexports.a = ri;\n`;
		expect(await transformed(code)).toBe(`require("${SNAPSHOT_ID}");${code}`);
	});

	it("leaves a module alone that imports only another entry of the package", async () => {
		const code = `import rainbowindex from "rainbowindex/vite";\nexport default rainbowindex;\n`;
		expect(await transformed(code, "vite.config.ts")).toBeNull();
	});

	it("shifts no line, so a stack trace still points where the author looks", async () => {
		const code = `import { ri } from "rainbowindex";\nconst a = 1;\nthrow new Error("x");\n`;
		const out = (await transformed(code)) ?? "";
		const lineOf = (src: string, needle: string) =>
			src.split("\n").findIndex((l) => l.includes(needle));
		expect(lineOf(out, "throw new Error")).toBe(lineOf(code, "throw new Error"));
		expect(out.split("\n").length).toBe(code.split("\n").length);
	});

	it.each(["App.tsx", "App.jsx", "app.ts", "app.js", "app.mjs", "app.cts"])(
		"prepends it in %s",
		async (name) => {
			const code = `import { ri } from "rainbowindex";\n`;
			expect(await transformed(code, name)).toBe(`import "${SNAPSHOT_ID}";${code}`);
		},
	);

	// Injection runs at `enforce: "post"`, so what it sees for a component file
	// is the framework compiler's JavaScript output, never the SFC source. At
	// `pre` this prepended a line to markup: Svelte compiled it to a text node
	// and rendered `import "virtual:rainbowindex/snapshot";` onto the page while
	// publishing nothing. The extension is not the question — the code is.
	it.each(["App.vue", "App.svelte", "App.astro"])("prepends it in compiled %s", async (name) => {
		const compiled = `import { ri } from "rainbowindex";\nexport default function render() { return ri("text-lg"); }\n`;
		expect(await transformed(compiled, name)).toBe(`import "${SNAPSHOT_ID}";${compiled}`);
	});

	it("leaves untouched a component still in its source form", async () => {
		// No compiler has run yet, so there is no import here to find — and a
		// prepended line would land in the template rather than the script.
		const source = `<script>\n  let n = 1;\n</script>\n<div class="p-4">{n}</div>\n`;
		expect(await transformed(source, "App.svelte")).toBeNull();
	});

	it("leaves modules that never import the package alone", async () => {
		expect(await transformed(`export const A = 1;\n`)).toBeNull();
		expect(await transformed(`import { x } from "other-pkg";\n`)).toBeNull();
	});

	it("does not inject into the virtual module itself", async () => {
		const { vite } = await themedPlugin();
		expect(await vite.transform(await vite.snapshot(), RESOLVED_ID)).toBeNull();
	});

	// A module that already imports the snapshot gets a second import of the
	// same specifier, which ES module semantics evaluate once. Sniffing the
	// text to avoid it bought nothing and misfired on any module that merely
	// mentioned the id — in a comment, or in a string it generates.
	it("is harmless on a module that already imports the snapshot", async () => {
		const once = `import "${SNAPSHOT_ID}";\nimport { ri } from "rainbowindex";\n`;
		const out = (await transformed(once)) ?? "";
		expect(out.split(SNAPSHOT_ID).length - 1).toBe(2);
	});
});

describe("vite plugin — the snapshot on a hot update", () => {
	it("declares every file the theme rests on, so Vite invalidates the module when one changes", async () => {
		// The entry and the stylesheets its `@import`s reach: nothing in the
		// JavaScript graph imports them, so `load` names them, and Vite records
		// them as the module's own dependencies.
		const { dir, entry, vite } = await themedPlugin(IMPORTING_CSS, {
			"tokens.css": `@text { imported: 2rem, 1.5; }\n`,
		});
		await vite.snapshot();
		expect(vite.watched).toEqual([entry, join(dir, "tokens.css")]);
	});

	it("sends the snapshot with a hot update of a file it rests on, and the next load serves the new theme", async () => {
		const { dir, entry, server, vite } = await themedPlugin();
		const served = serveSnapshot(server, [entry]);
		await vite.snapshot();

		write(dir, "index.css", `${THEMED_CSS}@text { xl: 1.25rem, 1.5; }\n`);
		const cssModule = moduleNode({ id: entry });
		// Named alongside the stylesheet: Vite sends an update only for the
		// modules a hot update names, and propagation stops at the stylesheet,
		// which accepts itself.
		expect(await vite.handleHotUpdate(server.hot(entry, { modules: [cssModule] }))).toEqual([
			cssModule,
			served,
		]);
		expect(await vite.snapshot()).toContain('"xl"');
	});

	it("does not send the snapshot when a CSS edit leaves the theme unchanged", async () => {
		const { dir, entry, server, vite } = await themedPlugin();
		const served = serveSnapshot(server, [entry]);
		await vite.snapshot();
		const cssModule = moduleNode({ id: entry });
		const update = () => vite.handleHotUpdate(server.hot(entry, { modules: [cssModule] }));

		// A comment and a rule change the file the theme rests on and nothing in
		// the theme: the page holds this snapshot already, so Vite's own update
		// for the stylesheet goes out alone.
		write(dir, "index.css", `${THEMED_CSS}/* the theme above */\n.card { padding: 1rem; }\n`);
		expect(await update()).toBeUndefined();

		// The comparison is against what the page was served, so the next edit
		// that does change the theme is sent.
		write(dir, "index.css", `${THEMED_CSS}@text { xl: 1.25rem, 1.5; }\n`);
		expect(await update()).toEqual([cssModule, served]);
	});

	it("sends no snapshot for a stylesheet the theme does not rest on", async () => {
		const { dir, entry, server, vite } = await themedPlugin();
		serveSnapshot(server, [entry]);
		await vite.snapshot();

		const card = write(dir, "Card.module.css", `.card { @apply p-4; }\n`);
		expect(await vite.handleHotUpdate(server.hot(card))).toBeUndefined();
	});

	it("sends it for any stylesheet while the theme rests on none, since one may have just become the entry", async () => {
		const dir = testProject({ "index.css": PLAIN_CSS });
		const server = fakeServer(dir);
		const vite = await startedPlugin(server);
		const served = serveSnapshot(server, []);
		expect(await vite.snapshot()).not.toContain('"lg"');

		const entry = write(dir, "index.css", THEMED_CSS);
		expect(await vite.handleHotUpdate(server.hot(entry))).toEqual([served]);
		expect(await vite.snapshot()).toContain('"lg"');
	});

	it("drops a CSS entry's theme when it stops activating Rainbow Index", async () => {
		const { dir, entry, server, vite } = await themedPlugin();
		const served = serveSnapshot(server, [entry]);
		await vite.snapshot();

		write(dir, "index.css", PLAIN_CSS);
		expect(await vite.handleHotUpdate(server.hot(entry))).toEqual([served]);
		expect(await vite.snapshot()).not.toContain('"lg"');
	});

	it("reads its project again on a hot update of an imported token file, so the next load serves the new theme", async () => {
		// The project is read through Vite's own resolver, which the model does
		// not keep (project/node/project.ts): the plugin holds it, and opens it again
		// when a stylesheet changes — the token file the entry imports included.
		const { dir, entry, server, vite } = await themedPlugin(IMPORTING_CSS, {
			"tokens.css": `@text { imported: 2rem, 1.5; }\n`,
		});
		const tokens = join(dir, "tokens.css");
		const served = serveSnapshot(server, [entry, tokens]);
		expect(await vite.snapshot()).toContain('"imported"');

		write(dir, "tokens.css", `@text { edited: 3rem, 1.5; }\n`);
		expect(await vite.handleHotUpdate(server.hot(tokens))).toEqual([served]);
		const code = await vite.snapshot();
		expect(code).toContain('"edited"');
		expect(code).not.toContain('"imported"');
	});
});
