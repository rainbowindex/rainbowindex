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
 */

import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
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
import { type Mock, vi } from "vitest";
import { SNAPSHOT_IDS } from "../../src/integrations/snapshot-module.js";
import rainbowindexVite from "../../src/integrations/vite.js";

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
 * Call hook `K` of `plugin` with `this` bound to `context`, as Vite does, or
 * answer undefined when the plugin defines no such hook.
 */
function call<K extends HookName>(
	plugin: Plugin,
	name: K,
	context: object,
	args: Parameters<Handler<K>>,
): ReturnType<Handler<K>> | undefined {
	const hook: unknown = plugin[name];
	if (hook === undefined) return undefined;
	const handler = (
		typeof hook === "function" ? hook : (hook as { handler: unknown }).handler
	) as Handler<K>;
	return Reflect.apply(handler, context, args) as ReturnType<Handler<K>>;
}

/** The code a `load` or `transform` answer carries: a string, or a `{ code }` description. */
function answerCode(answer: unknown): string | null {
	if (typeof answer === "string") return answer;
	if (typeof answer !== "object" || answer === null || !("code" in answer)) return null;
	return typeof answer.code === "string" ? answer.code : null;
}

/** The plugin pair, with a verb per hook a test drives. */
export interface VitePlugin {
	/** What `rainbowindexVite()` returned: the CSS plugin at `pre`, snapshot injection at `post`. */
	readonly plugins: readonly Plugin[];
	/** Every file `load` declared it rests on (`this.addWatchFile`), in call order. */
	readonly watched: string[];
	/** The config patch the plugin makes to `config`; `env` defaults to a dev server's. */
	config(config?: UserConfig, env?: ConfigEnv): Promise<Omit<UserConfig, "plugins"> | undefined>;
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

	return {
		plugins,
		watched,
		async config(config = {}, env = { command: "serve", mode: "development" }) {
			return (await one("config", [config, env])) || undefined;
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
		async load(id) {
			return answerCode(await one("load", [id]));
		},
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

/**
 * A plugin started the way Vite starts one for `server`: `config` with
 * `root`, `configResolved` with the server's config, then `configureServer`.
 */
export async function startedPlugin(server: FakeServer): Promise<VitePlugin> {
	const plugin = vitePlugin();
	await plugin.config({ root: server.config.root });
	await plugin.configResolved(server.config);
	await plugin.configureServer(server.server);
	return plugin;
}

/** A plugin through `config` and `configResolved` — a build, with no dev server. */
export async function configuredPlugin(root: string, logger?: SpyLogger): Promise<VitePlugin> {
	const vite = vitePlugin();
	await vite.config({ root });
	await vite.configResolved(resolvedConfig(root, logger === undefined ? {} : { logger }));
	return vite;
}

/** Every message `logger` was handed to warn with, in order. */
export function warned(logger: SpyLogger): string[] {
	return logger.warn.mock.calls.map(([message]) => message);
}

/** The PostCSS plugins a `config` patch injects, or none. */
export function injectedPostcss(patch: Omit<UserConfig, "plugins"> | undefined): AcceptedPlugin[] {
	const options = patch?.css?.postcss;
	return typeof options === "object" ? [...(options.plugins ?? [])] : [];
}

/**
 * The URL a dev server serves the snapshot module at: its resolved id, whose
 * `\0` Vite writes as `__x00__`, under `/@id/`.
 */
export const SNAPSHOT_URL = `/@id/${SNAPSHOT_IDS.vite.resolvedId.replace("\0", "__x00__")}`;
