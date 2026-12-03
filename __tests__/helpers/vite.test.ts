import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_THEME } from "./fixture-css.js";
import { testProject, write } from "./test-project.js";
import { fakeServer, moduleNode, resolvedConfig, startedPlugin, vitePlugin } from "./vite.js";

const SNAPSHOT_ID = "virtual:rainbowindex/snapshot";
const RESOLVED_ID = `\0${SNAPSHOT_ID}`;

describe("vitePlugin", () => {
	it("calls `config` through Vite's hook type and answers the patch", async () => {
		const root = testProject();
		const patch = await vitePlugin().config({ root });
		const postcss = patch?.css?.postcss;
		expect(typeof postcss === "object" ? postcss.plugins : undefined).toHaveLength(1);
	});

	it("runs `transform` through both plugins of the pair, in order", async () => {
		const root = testProject();
		const plugin = vitePlugin();
		await plugin.config({ root });
		await plugin.configResolved(resolvedConfig(root));
		// The `pre` half expands a stylesheet's groups; the `post` half prepends the snapshot to a module.
		expect(await plugin.transform(".x { @apply hover:(p-1 m-1); }", join(root, "a.css"))).toContain(
			"hover:p-1 hover:m-1",
		);
		const code = 'import { ri } from "rainbowindex";\n';
		expect(await plugin.transform(code, join(root, "App.tsx"))).toBe(
			`import "${SNAPSHOT_ID}";${code}`,
		);
		expect(await plugin.transform("export {};\n", join(root, "App.tsx"))).toBeNull();
	});

	it("serves the snapshot from `load` and records the files it rests on", async () => {
		const root = testProject({ "index.css": BRAND_THEME });
		const plugin = vitePlugin();
		await plugin.config({ root });
		await plugin.configResolved(resolvedConfig(root));
		expect(await plugin.resolveId(SNAPSHOT_ID)).toBe(RESOLVED_ID);
		expect(await plugin.load(RESOLVED_ID)).toContain('"brand"');
		expect(plugin.watched).toEqual([join(root, "index.css")]);
		expect(await plugin.load("\0virtual:other")).toBeNull();
	});

	it("answers the tags `transformIndexHtml` adds", async () => {
		const root = testProject({ "index.css": BRAND_THEME });
		const plugin = vitePlugin();
		await plugin.config({ root });
		await plugin.configResolved(resolvedConfig(root));
		const tags = await plugin.transformIndexHtml("", {
			path: "/index.html",
			filename: join(root, "index.html"),
		});
		expect(tags).toEqual([]);
	});
});

describe("fakeServer and startedPlugin", () => {
	it("start the plugin as Vite does, and fire the server's `listening`", async () => {
		const root = testProject();
		const server = fakeServer(root);
		await startedPlugin(server);
		server.listen();
		expect(server.logger.warn).toHaveBeenCalledWith(expect.stringContaining("[RI-1602]"), {
			timestamp: true,
		});
	});

	it("hand the watcher to the plugin, which listens to it", async () => {
		const server = fakeServer(testProject());
		await startedPlugin(server);
		expect(server.server.watcher.listenerCount("add")).toBeGreaterThan(0);
		expect(() => server.watch("add", join(server.config.root, "New.tsx"))).not.toThrow();
	});

	it("answer a hot update with the RI stylesheets' modules from the module graph", async () => {
		const root = testProject({ "index.css": BRAND_THEME });
		const entry = join(root, "index.css");
		const server = fakeServer(root);
		const plugin = await startedPlugin(server);
		await plugin.transform(BRAND_THEME, entry);
		const cssModule = moduleNode({ id: entry });
		server.modulesByFile.set(entry, new Set([cssModule]));

		const app = write(root, "App.tsx", '<div className="p-4" />');
		const changed = moduleNode({ id: app });
		expect(await plugin.handleHotUpdate(server.hot(app, { modules: [changed] }))).toEqual([
			changed,
			cssModule,
		]);
		// The same file read again, its classes unchanged: the stylesheet is left alone.
		expect(await plugin.handleHotUpdate(server.hot(app))).toBeUndefined();
	});
});
