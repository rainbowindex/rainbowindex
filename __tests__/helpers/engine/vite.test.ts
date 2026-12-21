import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_THEME } from "../fixtures/fixture-css.js";
import { testProject, write } from "../fs/test-project.js";
import {
	answerCode,
	configuredPlugin,
	fakeServer,
	hookHandler,
	logged,
	moduleNode,
	servedEntry,
	spyLogger,
	startedPlugin,
	unpluginSnapshot,
	vitePlugin,
	viteSnapshot,
} from "./vite.js";

const SNAPSHOT_ID = "virtual:rainbowindex/snapshot";
const RESOLVED_ID = `\0${SNAPSHOT_ID}`;

describe("vitePlugin", () => {
	it("calls `config` through Vite's hook type, answers the patch and keeps it", async () => {
		const root = testProject();
		const vite = vitePlugin();
		expect(vite.patch).toBeUndefined();
		const patch = await vite.config({ root });
		const postcss = patch?.css?.postcss;
		expect(typeof postcss === "object" ? postcss.plugins : undefined).toHaveLength(1);
		expect(vite.patch).toBe(patch);
		expect(vite.postcss).toHaveLength(1);
	});

	it("runs `transform` through both plugins of the pair, in order", async () => {
		const root = testProject();
		const plugin = await configuredPlugin(root);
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
		const plugin = await configuredPlugin(root);
		expect(await plugin.resolveId(SNAPSHOT_ID)).toBe(RESOLVED_ID);
		const served = await plugin.load(RESOLVED_ID);
		expect(served).toContain('"brand"');
		expect(plugin.watched).toEqual([join(root, "index.css")]);
		expect(await plugin.snapshot()).toBe(served);
		expect(await plugin.load("\0virtual:other")).toBeNull();
	});

	it("answers the tags `transformIndexHtml` adds", async () => {
		const root = testProject({ "index.css": BRAND_THEME });
		const plugin = await configuredPlugin(root);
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
		expect(server.logger.warn).not.toHaveBeenCalled();
		server.listen();
		expect(server.logger.warn).toHaveBeenCalledWith(expect.stringContaining("[RI-1602]"), {
			timestamp: true,
		});
	});

	it("fire `listening` themselves when asked", async () => {
		const server = fakeServer(testProject());
		await startedPlugin(server, { listening: true });
		expect(server.logger.warn).toHaveBeenCalledTimes(1);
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

describe("servedEntry and viteSnapshot", () => {
	it("leave a listening dev server that has transformed its entry, and serve its snapshot", async () => {
		const root = testProject({ "index.css": BRAND_THEME });
		const { server, vite, entry } = await servedEntry(root, BRAND_THEME);
		expect(entry).toBe(join(root, "index.css"));
		expect(server.logger.info).toHaveBeenCalled();
		expect(await vite.snapshot()).toContain('"brand"');
		expect(await viteSnapshot(root, BRAND_THEME)).toBe(await vite.snapshot());
	});
});

describe("unpluginSnapshot", () => {
	it("loads the adapter's snapshot module, and the files it rests on", async () => {
		const root = testProject({ "src/index.css": BRAND_THEME });
		const { code, watched } = await unpluginSnapshot(root);
		expect(code).toContain('"brand"');
		expect(watched).toContain(join(root, "src/index.css"));
	});
});

describe("hookHandler and answerCode", () => {
	it("unwrap a hook in either shape, and read the code an answer carries", () => {
		const load = () => "code";
		expect(hookHandler(load)).toBe(load);
		expect(hookHandler({ handler: load })).toBe(load);
		expect(hookHandler<typeof load>(undefined)).toBeUndefined();
		expect(answerCode("a")).toBe("a");
		expect(answerCode({ code: "b", map: null })).toBe("b");
		expect(answerCode(null)).toBeNull();
	});
});

describe("logged", () => {
	it("reads every warning and error in the order logged, Vite's tags and colors taken off", () => {
		const logger = spyLogger();
		logger.warn("\u001b[33m[vite:css][postcss] [RI-1615] first\u001b[39m");
		logger.error("[vite] second");
		logger.warnOnce("third");
		logger.info("not a warning");
		expect(logged(logger)).toEqual(["[RI-1615] first", "second", "third"]);
	});
});
