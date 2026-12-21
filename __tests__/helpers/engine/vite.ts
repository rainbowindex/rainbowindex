/**
 * The Vite plugin, driven hook by hook the way Vite drives it, against fakes
 * built to Vite's own types.
 *
 * The plugin keeps its state in the closure `rainbowindexVite()` returns, so a
 * test makes a fresh one and calls its hooks in Vite's order: `config`, then
 * `configResolved`, then what the test is about. Each hook is called through
 * Vite's `Plugin` type (`HookHandler` unwraps an `ObjectHook`), so the
 * arguments a test passes are checked as the `UserConfig`, `ResolvedConfig`,
 * `ViteDevServer` and `HmrContext` the plugin declares. The fakes implement the
 * members the plugin reads, each typed as Vite types it; the one place a fake
 * stands in for the whole Vite type is marked where it is made.
 *
 * The start-up sequences have names, so a suite never writes the hooks out:
 * {@link configuredPlugin} for a build, {@link startedPlugin} for a dev server
 * (listening, when asked), and {@link servedEntry} for a dev server that has
 * transformed its entry. A plugin keeps what `config` answered ({@link
 * VitePlugin.patch}) and serves its snapshot module by name ({@link
 * VitePlugin.snapshot}).
 *
 * The unplugin adapter's snapshot module is read the same way, through its
 * own `load` hook ({@link unpluginSnapshot}).
 */

import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type {
	ConfigEnv,
	HmrContext,
	HookHandler,
	HtmlTagDescriptor,
	IndexHtmlTransformContext,
	Logger,
	ModuleGraph,
	ModuleNode,
	Plugin,
	ResolvedConfig,
	UserConfig,
	ViteDevServer,
} from "vite";
import type { AcceptedPlugin } from "postcss";
import type { UnpluginBuildContext, UnpluginContext } from "unplugin";
import { type Mock, vi } from "vitest";
import { SNAPSHOT_IDS } from "../../../src/integrations/snapshot-module.js";
import {
	type RainbowIndexUnpluginOptions,
	unpluginFactory,
} from "../../../src/integrations/unplugin.js";
import rainbowindexVite from "../../../src/integrations/vite.js";

type HookName =
	| "config"
	| "configResolved"
	| "configureServer"
	| "resolveId"
	| "load"
	| "transform"
	| "transformIndexHtml"
	| "handleHotUpdate";

/** The function Vite calls for hook `K`, unwrapped from its `ObjectHook`. */
type Handler<K extends HookName> = Extract<
	HookHandler<NonNullable<Plugin[K]>>,
	(...args: never[]) => unknown
>;

/** What a hook returns once awaited. */
type Answer<K extends HookName> = Awaited<ReturnType<Handler<K>>>;

/**
 * The function a plugin hook runs: the hook itself, or an object hook's
 * `handler` — the shape Vite, Rollup and unplugin share. Undefined for a hook
 * the plugin does not define.
 */
export function hookHandler<H extends (...args: never[]) => unknown>(
	hook: H | { readonly handler: H } | undefined,
): H | undefined {
	if (hook === undefined) return undefined;
	return typeof hook === "function" ? hook : hook.handler;
}

/**
 * Call hook `K` of `plugin` with `this` bound to `context`, as Vite does, or
 * answer undefined when the plugin defines no such hook.
 */
function call<K extends HookName>(
	plugin: Plugin,
	name: K,
	context: object,
	args: Parameters<Handler<K>>,
): ReturnType<Handler<K>> | undefined {
	const handler = hookHandler(plugin[name] as Handler<K> | { handler: Handler<K> } | undefined);
	if (handler === undefined) return undefined;
	return Reflect.apply(handler, context, args) as ReturnType<Handler<K>>;
}

/** The code a `load` or `transform` answer carries: a string, or a `{ code }` description; null for neither. */
export function answerCode(answer: unknown): string | null {
	if (typeof answer === "string") return answer;
	if (typeof answer !== "object" || answer === null || !("code" in answer)) return null;
	return typeof answer.code === "string" ? answer.code : null;
}

/** The config patch the plugin's `config` hook answers. */
export type ConfigPatch = Omit<UserConfig, "plugins">;

/** The plugin pair, with a verb per hook a test drives. */
export interface VitePlugin {
	/** What `rainbowindexVite()` returned: the CSS plugin at `pre`, snapshot injection at `post`. */
	readonly plugins: readonly Plugin[];
	/** Every file `load` declared it rests on (`this.addWatchFile`), in call order. */
	readonly watched: string[];
	/** What the last call of {@link config} answered: undefined before one, or for no patch. */
	readonly patch: ConfigPatch | undefined;
	/** The PostCSS plugins {@link patch} injects, or none: what Vite runs on a stylesheet. */
	readonly postcss: AcceptedPlugin[];
	/** The config patch the plugin makes to `config`; `env` defaults to a dev server's. */
	config(config?: UserConfig, env?: ConfigEnv): Promise<ConfigPatch | undefined>;
	configResolved(config: ResolvedConfig): Promise<void>;
	configureServer(server: ViteDevServer): Promise<void>;
	resolveId(id: string): Promise<Answer<"resolveId"> | undefined>;
	/** The module `load` serves for `id`, or null when it serves none. */
	load(id: string): Promise<string | null>;
	/**
	 * `code` through every plugin's `transform`, in order, each handed what the
	 * one before it returned — what Vite does. Null when no plugin changed it.
	 */
	transform(code: string, id: string): Promise<string | null>;
	/** The tags `transformIndexHtml` adds to a page. */
	transformIndexHtml(html: string, ctx: IndexHtmlTransformContext): Promise<HtmlTagDescriptor[]>;
	/** The modules `handleHotUpdate` answers for `ctx`, or undefined to leave Vite's own. */
	handleHotUpdate(ctx: HmrContext): Promise<ModuleNode[] | undefined>;
	/** The snapshot module as `load` serves it now, or `""` when it serves none. */
	snapshot(): Promise<string>;
}

/** A fresh plugin pair from `rainbowindexVite()`, its hooks not yet called. */
export function vitePlugin(): VitePlugin {
	const plugins = rainbowindexVite();
	const watched: string[] = [];
	// The plugin context Vite binds each hook to, as far as the plugin reads it.
	const context = {
		addWatchFile(file: string): void {
			watched.push(file);
		},
	};
	/**
	 * Hook `K` of the one plugin of the pair that defines it — every hook but
	 * `transform` lives on exactly one of them.
	 */
	const one = async <K extends HookName>(
		name: K,
		args: Parameters<Handler<K>>,
	): Promise<Answer<K> | undefined> => {
		const defining = plugins.filter((plugin) => plugin[name] !== undefined);
		if (defining.length > 1) throw new Error(`Both plugins of the pair define ${name}.`);
		if (defining.length === 0) return undefined;
		return (await call(defining[0], name, context, args)) as Answer<K>;
	};

	let patch: ConfigPatch | undefined;
	const load = async (id: string) => answerCode(await one("load", [id]));

	return {
		plugins,
		watched,
		get patch() {
			return patch;
		},
		get postcss() {
			return injectedPostcss(patch);
		},
		async config(config = {}, env = { command: "serve", mode: "development" }) {
			patch = (await one("config", [config, env])) || undefined;
			return patch;
		},
		async configResolved(config) {
			await one("configResolved", [config]);
		},
		async configureServer(server) {
			await one("configureServer", [server]);
		},
		resolveId(id) {
			return one("resolveId", [id, undefined, { isEntry: false }]);
		},
		load,
		async transform(code, id) {
			let changed: string | null = null;
			for (const plugin of plugins) {
				const out = answerCode(await call(plugin, "transform", context, [changed ?? code, id]));
				if (out !== null) changed = out;
			}
			return changed;
		},
		async transformIndexHtml(html, ctx) {
			const answer = await one("transformIndexHtml", [html, ctx]);
			if (Array.isArray(answer)) return answer;
			return typeof answer === "object" && answer !== null ? answer.tags : [];
		},
		async handleHotUpdate(ctx) {
			return (await one("handleHotUpdate", [ctx])) || undefined;
		},
		async snapshot() {
			return (await load(SNAPSHOT_IDS.vite.resolvedId)) ?? "";
		},
	};
}

/** A logger whose every method is a spy, as Vite's `Logger` declares them. */
export interface SpyLogger extends Logger {
	readonly info: Mock<Logger["info"]>;
	readonly warn: Mock<Logger["warn"]>;
	readonly warnOnce: Mock<Logger["warnOnce"]>;
	readonly error: Mock<Logger["error"]>;
	readonly clearScreen: Mock<Logger["clearScreen"]>;
	readonly hasErrorLogged: Mock<Logger["hasErrorLogged"]>;
}

export function spyLogger(): SpyLogger {
	return {
		info: vi.fn<Logger["info"]>(),
		warn: vi.fn<Logger["warn"]>(),
		warnOnce: vi.fn<Logger["warnOnce"]>(),
		error: vi.fn<Logger["error"]>(),
		clearScreen: vi.fn<Logger["clearScreen"]>(),
		hasErrorLogged: vi.fn<Logger["hasErrorLogged"]>(() => false),
		hasWarned: false,
	};
}

/** The members of `ResolvedConfig` the plugin reads. */
type ConfigRead = Pick<ResolvedConfig, "root" | "base" | "publicDir" | "logger"> & {
	readonly resolve: Pick<ResolvedConfig["resolve"], "alias">;
	readonly server: Pick<ResolvedConfig["server"], "watch">;
};

/**
 * What Vite resolves from a config rooted at `root`, as far as the plugin
 * reads it: the root, `base` "/", `publicDir` "<root>/public", no aliases and a
 * spy logger; `overrides` replaces any of them.
 */
export function resolvedConfig(root: string, overrides: Partial<ConfigRead> = {}): ResolvedConfig {
	const read: ConfigRead = {
		root,
		base: "/",
		publicDir: join(root, "public"),
		resolve: { alias: [] },
		server: {},
		logger: spyLogger(),
		...overrides,
	};
	// The fake stands in for the whole resolved config here, and only here.
	return read as ResolvedConfig;
}

/** A module the fake module graph holds; give it the fields the test is about. */
export function moduleNode(fields: Partial<ModuleNode>): ModuleNode {
	return fields as ModuleNode;
}

/** A dev server that answers what the plugin asks of one, and lets a test move it on. */
export interface FakeServer {
	/** The server, to hand to `configureServer` and to put on an `HmrContext`. */
	readonly server: ViteDevServer;
	/** The resolved config the server runs on: hand it to `configResolved`. */
	readonly config: ResolvedConfig;
	/** The server's logger: the config's. */
	readonly logger: SpyLogger;
	/** The modules `moduleGraph.getModulesByFile` answers, by file. */
	readonly modulesByFile: Map<string, Set<ModuleNode>>;
	/** The modules `moduleGraph.getModuleById` answers, by id. */
	readonly modulesById: Map<string, ModuleNode>;
	/** The HTTP server starting to listen: what runs the plugin's `listening` callback. */
	listen(): void;
	/** A file-system event, as Vite's watcher reports one. */
	watch(event: "add" | "change" | "unlink" | "unlinkDir", path?: string): void;
	/**
	 * The context Vite hands `handleHotUpdate` for an edit to `file`: no modules
	 * unless given, and a `read` that reads the file off disk unless given.
	 */
	hot(file: string, options?: Partial<Pick<HmrContext, "modules" | "read">>): HmrContext;
}

/**
 * A dev server rooted at `root`. Its config is {@link resolvedConfig}'s, its
 * logger a spy, its watcher and HTTP server event emitters a test fires, and its
 * module graph two maps a test fills.
 */
export function fakeServer(
	root: string,
	overrides: Partial<Omit<ConfigRead, "logger">> = {},
): FakeServer {
	const logger = spyLogger();
	const config = resolvedConfig(root, { logger, ...overrides });
	const modulesByFile = new Map<string, Set<ModuleNode>>();
	const modulesById = new Map<string, ModuleNode>();
	const moduleGraph: Pick<ModuleGraph, "getModulesByFile" | "getModuleById"> = {
		getModulesByFile: (file) => modulesByFile.get(file),
		getModuleById: (id) => modulesById.get(id),
	};
	const watcher = new EventEmitter();
	const httpServer = new EventEmitter();
	// The fake stands in for the whole dev server here, and only here: Vite's
	// watcher and HTTP server are event emitters, which is all the plugin uses.
	const server = { config, watcher, httpServer, moduleGraph } as unknown as ViteDevServer;
	return {
		server,
		config,
		logger,
		modulesByFile,
		modulesById,
		listen() {
			httpServer.emit("listening");
		},
		watch(event, path) {
			watcher.emit(event, path);
		},
		hot(file, options = {}) {
			return {
				file,
				timestamp: Date.now(),
				modules: options.modules ?? [],
				read: options.read ?? (() => readFile(file, "utf8")),
				server,
			};
		},
	};
}

/** How {@link startedPlugin} leaves the server. */
export interface StartOptions {
	/** Fire the server's `listening` once the plugin is started, as a dev server's start does. */
	readonly listening?: boolean;
}

/**
 * A plugin started the way Vite starts one for `server`: `config` with
 * `root`, `configResolved` with the server's config, then `configureServer`;
 * then, with `listening`, the server starting to listen.
 */
export async function startedPlugin(
	server: FakeServer,
	{ listening = false }: StartOptions = {},
): Promise<VitePlugin> {
	const plugin = vitePlugin();
	await plugin.config({ root: server.config.root });
	await plugin.configResolved(server.config);
	await plugin.configureServer(server.server);
	if (listening) server.listen();
	return plugin;
}

/**
 * A plugin through `config` and `configResolved` — a build, with no dev
 * server. Its {@link VitePlugin.patch} is what `config` answered.
 */
export async function configuredPlugin(root: string, logger?: SpyLogger): Promise<VitePlugin> {
	const vite = vitePlugin();
	await vite.config({ root });
	await vite.configResolved(resolvedConfig(root, logger === undefined ? {} : { logger }));
	return vite;
}

/** A dev server that has served its entry stylesheet. */
export interface ServedEntry {
	readonly server: FakeServer;
	readonly vite: VitePlugin;
	/** The entry's absolute path: `index.css` under the server's root. */
	readonly entry: string;
}

/**
 * A dev server on `root`, listening, the plugin started on it, that has
 * transformed `css` as its `index.css` — the state a page load leaves a dev
 * server in. The file on disk is the test's to write.
 */
export async function servedEntry(root: string, css: string): Promise<ServedEntry> {
	const server = fakeServer(root);
	const vite = await startedPlugin(server, { listening: true });
	const entry = join(root, "index.css");
	await vite.transform(css, entry);
	return { server, vite, entry };
}

/** The snapshot module a dev server on `root` serves once it has transformed `css` as its `index.css` ({@link servedEntry}). */
export async function viteSnapshot(root: string, css: string): Promise<string> {
	return (await servedEntry(root, css)).vite.snapshot();
}

/** Every message `logger` was handed to warn with, in order. */
export function warned(logger: SpyLogger): string[] {
	return logger.warn.mock.calls.map(([message]) => message);
}

/**
 * Vite tags a PostCSS warning with the plugins it passed through,
 * `[vite:css][postcss] [RI-1615] …`; the code is what follows the tags. The
 * tags are read once the message's color codes are gone: Vite colors the
 * warning whenever picocolors thinks the terminal takes color, which `CI` in
 * the environment is enough for, so on a CI runner the message opens with an
 * escape sequence rather than a tag.
 */
const VITE_TAGS = /^(?:\[(?!RI-)[^\]]*\]\s*)+/;

/**
 * Every message `logger` was handed to warn or error with — `warnOnce`
 * included — in the order they were logged, each as Vite's own build reports
 * it, its color codes and the tags Vite put ahead of its code taken off.
 */
export function logged(logger: SpyLogger): string[] {
	return [logger.warn, logger.warnOnce, logger.error]
		.flatMap((spy) =>
			spy.mock.calls.map(([message], index) => ({
				message,
				at: spy.mock.invocationCallOrder[index],
			})),
		)
		.sort((a, b) => a.at - b.at)
		.map(({ message }) => stripVTControlCharacters(message).replace(VITE_TAGS, ""));
}

/** The PostCSS plugins a `config` patch injects, or none. */
export function injectedPostcss(patch: ConfigPatch | undefined): AcceptedPlugin[] {
	const options = patch?.css?.postcss;
	return typeof options === "object" ? [...(options.plugins ?? [])] : [];
}

/**
 * The URL a dev server serves the snapshot module at: its resolved id, whose
 * `\0` Vite writes as `__x00__`, under `/@id/`.
 */
export const SNAPSHOT_URL = `/@id/${SNAPSHOT_IDS.vite.resolvedId.replace("\0", "__x00__")}`;

/**
 * The unplugin adapter's snapshot module for `root`, loaded as a bundler loads
 * it, and the files it declared. `options` are the adapter's own, rooted at
 * `root` unless they say otherwise.
 */
export async function unpluginSnapshot(
	root: string,
	options: RainbowIndexUnpluginOptions = { cwd: root },
): Promise<{ code: string; watched: string[] }> {
	const adapter = unpluginFactory(options, { framework: "esbuild", versions: {} });
	if (Array.isArray(adapter)) throw new Error("the adapter is one plugin");
	const load = hookHandler(adapter.load);
	if (load === undefined) throw new Error("the adapter has no load hook");
	const watched: string[] = [];
	// The bundler's plugin context, as far as the hook may reach into it.
	const context: UnpluginBuildContext & UnpluginContext = {
		addWatchFile: (file) => {
			watched.push(file);
		},
		getWatchFiles: () => watched,
		emitFile: () => {
			throw new Error("the snapshot module emits no file");
		},
		parse: () => {
			throw new Error("the snapshot module parses nothing");
		},
		error: (message) => {
			throw new Error(String(message));
		},
		warn: () => {},
	};
	const code = answerCode(await load.call(context, SNAPSHOT_IDS.unplugin.resolvedId));
	if (code === null) throw new Error("the adapter loaded no snapshot module");
	return { code, watched };
}
