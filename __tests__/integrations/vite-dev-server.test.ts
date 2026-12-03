/**
 * The Vite plugin while a dev server runs: what `configureServer` reports, what
 * `transform` hands PostCSS, and which modules `handleHotUpdate` names when a
 * file changes. Each test drives a fresh plugin pair through Vite's hook order
 * against the fakes in helpers/vite.ts.
 */

import { rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { resolveSourceFilesAsync } from "../../src/scanner/sources.js";
import { MAX_VARIANT_GROUP_DEPTH } from "../../src/directives/variant-groups.js";
import { codesOf } from "../helpers/diagnostics.js";
import { ACTIVATE, testProject, write } from "../helpers/test-project.js";
import {
	configuredPlugin,
	fakeServer,
	type FakeServer,
	moduleNode,
	startedPlugin,
	type VitePlugin,
	warned,
} from "../helpers/vite.js";
import { consoleFromHere } from "../helpers/console.js";

const ACTIVE_CSS = `${ACTIVATE}.a { color: red; }\n`;
const PLAIN_CSS = `.a { color: red; }\n`;

/** An `@apply` whose variant groups nest one deeper than the expander reads (RI-1409). */
const TOO_DEEP = `${ACTIVATE}.x { @apply hover:(${"focus:(".repeat(MAX_VARIANT_GROUP_DEPTH)}px-2${")".repeat(MAX_VARIANT_GROUP_DEPTH)}); }\n`;

/** A dev server on a project whose `index.css` activates, listening, with the stylesheet's module in its graph. */
async function serving() {
	const dir = testProject({ "index.css": ACTIVE_CSS });
	const entry = join(dir, "index.css");
	const server = fakeServer(dir);
	const vite = await startedPlugin(server);
	server.listen();
	const cssModule = moduleNode({ id: entry });
	server.modulesByFile.set(entry, new Set([cssModule]));
	return { dir, entry, server, vite, cssModule };
}

describe("vite plugin — configureServer", () => {
	it("reports which CSS entries activate Rainbow Index", async () => {
		const server = fakeServer(testProject({ "index.css": ACTIVE_CSS, "other.css": PLAIN_CSS }));
		await startedPlugin(server);
		server.listen();
		expect(server.logger.info.mock.calls).toEqual([
			[
				"[rainbowindex] Injected PostCSS plugin (no local PostCSS config found).",
				{ timestamp: true },
			],
			["[rainbowindex] CSS entries: index.css", { timestamp: true }],
		]);
	});

	it("announces that a local PostCSS config suppressed auto-injection", async () => {
		const server = fakeServer(
			testProject({ "postcss.config.mjs": "export default {};", "index.css": ACTIVE_CSS }),
		);
		await startedPlugin(server);
		server.listen();
		expect(server.logger.info).toHaveBeenCalledWith(
			expect.stringContaining("Using the local PostCSS config"),
			{ timestamp: true },
		);
	});

	it("warns RI-1602 when no CSS entry activates Rainbow Index", async () => {
		const server = fakeServer(testProject({ "index.css": PLAIN_CSS }));
		await startedPlugin(server);
		server.listen();
		expect(codesOf(warned(server.logger))).toEqual(["RI-1602"]);
	});

	it("lists the stylesheets the config hook's walk found, before any is transformed", async () => {
		// Cold start: nothing transformed, so the graph is empty and the list is
		// what `config` read off the project directory.
		const server = fakeServer(
			testProject({
				"src/styles/app.module.css": ACTIVE_CSS,
				"node_modules/pkg/dep.css": ACTIVE_CSS,
				".hidden/skip.css": ACTIVE_CSS,
				"notes.txt": "not css",
			}),
		);
		await startedPlugin(server);
		server.listen();
		expect(server.logger.info).toHaveBeenCalledWith(
			"[rainbowindex] CSS entries: src/styles/app.module.css",
			{ timestamp: true },
		);
	});

	it("survives a missing project root, and says no entry activates", async () => {
		const server = fakeServer(join(testProject(), "gone"));
		await startedPlugin(server);
		expect(() => server.listen()).not.toThrow();
		expect(codesOf(warned(server.logger))).toEqual(["RI-1602"]);
	});

	it("warns RI-1601 on the console when a directory cannot be read for a non-ignorable reason", async () => {
		// A self-referential symlink makes readdir fail with ELOOP — not one of the
		// codes the walk treats as "just skip it", so the user gets a diagnostic.
		// The walk is the `config` hook's, which runs before Vite has built the
		// logger, so it goes to the development console.
		const said = consoleFromHere();
		const loop = join(testProject(), "loop");
		symlinkSync(loop, loop);
		await startedPlugin(fakeServer(loop));
		expect(codesOf(said.warns)).toEqual(["RI-1601"]);
	});

	it("attaches the server's watcher to the scan cache, so a file it reports added is listed", async () => {
		// The cache keeps a file list while a watcher covers what the list could
		// gain (scanner/scan-cache.test.ts); the plugin hands it Vite's.
		const dir = testProject({ "src/App.tsx": "export {};" });
		const server = fakeServer(dir);
		await startedPlugin(server);
		const first = join(dir, "src", "App.tsx");
		expect((await resolveSourceFilesAsync([], dir)).files).toEqual([first]);

		const added = write(dir, "src/New.tsx", "export {};");
		// Still the kept list: the new file stays invisible until the watcher says.
		expect((await resolveSourceFilesAsync([], dir)).files).toEqual([first]);
		server.watch("add", added);
		expect((await resolveSourceFilesAsync([], dir)).files).toEqual([first, added]);
	});
});

describe("vite plugin — transform", () => {
	/** A stylesheet the hook rewrites: it expands the group its `@a` holds. */
	const GROUPED_CSS = ".a {\n\t@a hover:(px-2 py-1);\n}\n";

	it("forgets a CSS file that dropped its rainbowindex import", async () => {
		const vite = await configuredPlugin(testProject());
		const id = "/app/src/index.css";
		expect(await vite.transform(GROUPED_CSS, id)).toContain("hover:px-2");
		// Re-transform without activation: the file leaves the tracked set, so a
		// later source edit no longer forces it to reload.
		expect(await vite.transform(PLAIN_CSS, id)).toBeNull();
	});

	it("ignores the query string when keying a CSS module id", async () => {
		const vite = await configuredPlugin(testProject());
		expect(await vite.transform(GROUPED_CSS, "/app/src/index.css?direct")).toContain("hover:px-2");
	});

	it("ignores non-CSS ids", async () => {
		const vite = await configuredPlugin(testProject());
		expect(await vite.transform(ACTIVE_CSS, "/app/src/main.ts")).toBeNull();
	});

	it("hands a stylesheet that activates nothing back untouched", async () => {
		const vite = await configuredPlugin(testProject());
		expect(await vite.transform(`.a { color: red !important; }`, "/app/src/index.css")).toBeNull();
	});

	it("surfaces variant-group expansion warnings through the Vite logger", async () => {
		const server = fakeServer(testProject());
		const vite = await startedPlugin(server);
		await vite.transform(TOO_DEEP, "/a/x.css");
		// docs/diagnostics.md: every warning starts with its code, so a log filter
		// or a reader scanning for `[RI-` sees this one like any other.
		expect(codesOf(warned(server.logger))).toEqual(["RI-1409"]);
		expect(warned(server.logger)[0]).toMatch(/^\[RI-1409\] \/a\/x\.css:/);
	});

	// This pass runs before the compile, so it has no analysis to read the
	// entry's suppressions from — it must read them out of the text in hand.
	it("honours a `ri-disable` comment in the entry it is transforming", async () => {
		const server = fakeServer(testProject());
		const vite = await startedPlugin(server);
		await vite.transform(`/* ri-disable RI-1409 */\n${TOO_DEEP}`, "/a/x.css");
		expect(codesOf(warned(server.logger))).toEqual([]);
	});

	it("logs expansion warnings through the resolved config's logger, dev server or not", async () => {
		// A build has no server; the logger is the config's, which Vite resolves
		// before any CSS is transformed.
		const server = fakeServer(testProject());
		const vite = await configuredPlugin(server.config.root, server.logger);
		await vite.transform(TOO_DEEP, "/a/x.css");
		expect(codesOf(warned(server.logger))).toEqual(["RI-1409"]);
	});
});

describe("vite plugin — handleHotUpdate", () => {
	it("re-checks a changed CSS file instead of touching the module graph", async () => {
		const { entry, server, vite } = await serving();
		expect(await vite.handleHotUpdate(server.hot(entry))).toBeUndefined();
	});

	it("ignores files the scanner does not treat as sources", async () => {
		// With a stylesheet in the graph, so a file read as a source would name it
		// (`README.md` is one: the scanner reads Markdown).
		const { dir, server, vite, cssModule } = await serving();
		expect(await vite.handleHotUpdate(server.hot(join(dir, "README.md")))).toEqual([cssModule]);
		expect(await vite.handleHotUpdate(server.hot(join(dir, "notes.txt")))).toBeUndefined();
	});

	it("adds the tracked CSS modules when a source file changes", async () => {
		// `App.tsx` is not on disk, so it cannot be read: taken to have changed.
		const { dir, server, vite, cssModule } = await serving();
		const changed = moduleNode({ id: "/app/src/App.tsx" });
		expect(
			await vite.handleHotUpdate(server.hot(join(dir, "App.tsx"), { modules: [changed] })),
		).toEqual([changed, cssModule]);
	});

	it("does not duplicate a CSS module Vite already listed", async () => {
		const { dir, server, vite, cssModule } = await serving();
		expect(
			await vite.handleHotUpdate(server.hot(join(dir, "App.tsx"), { modules: [cssModule] })),
		).toBeUndefined();
	});

	it("forgets a stylesheet the watcher saw deleted", async () => {
		const { dir, entry, server, vite, cssModule } = await serving();
		const sourceEdit = () => vite.handleHotUpdate(server.hot(join(dir, "App.tsx")));
		// Still tracked before the file goes away.
		expect(await sourceEdit()).toEqual([cssModule]);

		rmSync(entry);
		server.watch("unlink", entry);
		expect(await sourceEdit()).toBeUndefined();
	});

	it("drops a CSS entry that was deleted between transform and re-check", async () => {
		const { dir, entry, server, vite } = await serving();
		rmSync(entry);
		await vite.handleHotUpdate(server.hot(entry));
		expect(await vite.handleHotUpdate(server.hot(join(dir, "App.tsx")))).toBeUndefined();
	});
});

describe("vite plugin — the candidate-signature HMR gate", () => {
	/** A source edit to `App.tsx` whose text is `content`. */
	function editOf({ dir, server, vite }: { dir: string; server: FakeServer; vite: VitePlugin }) {
		return (content: string) =>
			vite.handleHotUpdate(server.hot(join(dir, "App.tsx"), { read: async () => content }));
	}

	it("skips the RI CSS reload when an edit changes no candidates", async () => {
		const served = await serving();
		const edit = editOf(served);
		// First sight seeds the signature and invalidates conservatively.
		expect(await edit(`const n = 1;\n<div className="p-4" />`)).toEqual([served.cssModule]);
		// Reformat-only edit: same candidate set, no CSS re-transform.
		expect(await edit(`<div  className="p-4" />\nconst n = 1;\n`)).toBeUndefined();
	});

	it("reloads the RI CSS when an edit adds a candidate", async () => {
		const served = await serving();
		const edit = editOf(served);
		expect(await edit(`<div className="p-4" />`)).toEqual([served.cssModule]);
		expect(await edit(`<div className="p-4 mt-2" />`)).toEqual([served.cssModule]);
	});

	it("invalidates conservatively when the file cannot be read", async () => {
		const served = await serving();
		const { dir, server, vite, cssModule } = served;
		expect(await editOf(served)(`<div className="p-4" />`)).toEqual([cssModule]);
		const unreadable = server.hot(join(dir, "App.tsx"), {
			read: async () => {
				throw new Error("gone");
			},
		});
		expect(await vite.handleHotUpdate(unreadable)).toEqual([cssModule]);
	});
});
