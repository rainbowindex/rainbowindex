/**
 * The Vite plugin: the hooks, in the order Vite runs them. What each one reads
 * or decides lives beside it under vite/ — how Vite reads an `@import`
 * (resolver.ts), whether the project configures PostCSS itself
 * (postcss-config.ts), the stylesheets that activate Rainbow Index
 * (stylesheets.ts), the font preload tags (preload.ts), what a file change names
 * (hot-update.ts), whether it sends the page the theme again (snapshot.ts), and
 * the state the hooks share (state.ts).
 */

import { resolve } from "node:path";
import type {
	HmrContext,
	IndexHtmlTransformContext,
	Plugin,
	ResolvedConfig,
	UserConfig,
	ViteDevServer,
} from "vite";
import { compareCodeUnits } from "../text.js";
import { type ClientTheme, clientTheme } from "../compile/client-theme.js";
import { diagnostic, stop } from "../diagnostics.js";
import { expandGroupsInStylesheet } from "../directives/apply-statement.js";
import { parseFileDisables } from "../directives/suppress.js";
import { getFontPreloadLinks } from "../fonts/preload.js";
import { CSS_FILE_RE } from "../project/css-entry.js";
import { DEV_CONSOLE, DISCARD } from "../report.js";
import { DiagnosticSink } from "../sink.js";
import { attachWatcher, scanCacheFor } from "../scanner/scan-cache.js";
import { isSourceFile } from "../scanner/source-files.js";
import { postcssPlugin } from "./postcss/plugin.js";
import { moduleFile, SNAPSHOT_IDS, snapshotModule } from "./snapshot-module.js";
import { sourceFileUpdate, themeFileUpdate, watchedByVite } from "./vite/hot-update.js";
import { configuresPostCSS } from "./vite/postcss-config.js";
import { fontPreloadTags } from "./vite/preload.js";
import { viteImportResolver } from "./vite/resolver.js";
import { type Configured, type PluginState, pluginState } from "./vite/state.js";
import { activatingStylesheets, rootRelative } from "./vite/stylesheets.js";

const SNAPSHOT = SNAPSHOT_IDS.vite;

/**
 * A pair, because the two halves need opposite ends of Vite's pipeline.
 *
 * `rainbowindex` runs `pre`: it has to read a CSS entry before Vite inlines its
 * `@import` at-rules. `rainbowindex:snapshot` runs `post` (snapshot-module.ts says
 * why). Vite flattens a returned array, so `plugins: [rainbowindex()]` is
 * unchanged for the caller.
 */
export default function rainbowindexVite(): Plugin[] {
	const snapshot = snapshotModule(SNAPSHOT);
	/** What the `config` hook read off the tree, for the state `configResolved` builds. */
	let configured: Configured | undefined;
	let resolved: PluginState | undefined;
	/**
	 * The plugin's state, built once from the resolved config. Vite runs `config`,
	 * then `configResolved`, before every hook below, so this is only ever missing
	 * when the hooks are driven by hand, out of Vite's order.
	 */
	const stateOf = (): PluginState => {
		if (resolved === undefined) throw outOfOrder();
		return resolved;
	};

	/**
	 * Import the theme ahead of any module that reaches `ri()`: dev, build and SSR
	 * alike, because an SSR render is just as theme-blind as a browser bundle. It
	 * runs on every module, whatever its id: inline scripts and virtual modules
	 * name no extension to filter by.
	 */
	const injectSnapshot: Plugin = {
		name: "rainbowindex:snapshot",
		enforce: "post",

		transform(code: string, id: string) {
			return snapshot.inject(code, id);
		},
	};

	return [
		{
			name: "rainbowindex",
			enforce: "pre",

			async config(config: UserConfig) {
				// Vite's `root`, absolute: `config.root` may be relative to the cwd.
				const root = resolve(process.cwd(), config.root ?? process.cwd());
				const patch: UserConfig = {};

				// The one walk of the tree: the stylesheets a source edit recompiles.
				// Vite's logger does not exist yet — `configResolved` builds the state
				// that holds it — so a folder the walk cannot list is said on the
				// development console.
				const stylesheets = await activatingStylesheets(root, DEV_CONSOLE);

				const injected = !configuresPostCSS(config, root);
				if (injected) {
					// The project this compile is about is Vite's `root`, not the
					// directory the command happened to run in, so an app built from a
					// monorepo's root — an Nx or Turbo task — resolves its own entry. The
					// state that holds the reading does not exist yet, and Vite resolves
					// the config before it compiles any CSS, so a pass asks for it.
					patch.css = { postcss: { plugins: [postcssPlugin(() => stateOf().reading)] } };
				}
				configured = { stylesheets, injected };

				return patch;
			},

			configResolved(config: ResolvedConfig) {
				if (configured === undefined) throw outOfOrder();
				resolved = pluginState(config, viteImportResolver(config), configured);
			},

			configureServer(server: ViteDevServer) {
				const { root, stylesheets, injected, logger, report } = stateOf();
				// A stylesheet deleted while the server runs activates nothing any
				// more; the hot update Vite sends is for a change alone.
				server.watcher.on("unlink", (path) => stylesheets.deleted(path));
				// With this watcher reporting what changes, the scanner keeps its file
				// list and trusts a kept scan without a stat — for the files the
				// watcher covers (`watchedByVite`), and no others. handleHotUpdate
				// refreshes a scan too, before the CSS re-transform that reads it;
				// the watcher's own events cover the files Vite keeps no module for,
				// such as plain .html.
				// A project that tells the watcher to ignore more
				// (`server.watch.ignored`), or turns it off, gets none attached at all.
				const { watch } = server.config.server;
				if (watch !== null && watch?.ignored === undefined) {
					const detach = attachWatcher(scanCacheFor(root), server.watcher, (path) =>
						watchedByVite(root, path),
					);
					server.httpServer?.once("close", detach);
				}
				logger.info(
					injected
						? "[rainbowindex] Injected PostCSS plugin (no local PostCSS config found)."
						: "[rainbowindex] Using the local PostCSS config, so auto-injection was skipped. A plugin registered there reads `@import` the Node way, not through Vite's aliases.",
				);
				server.httpServer?.once("listening", () => {
					if (stylesheets.size === 0) {
						// About no stylesheet, so no `ri-disable` can be asked.
						report.report(
							diagnostic(
								"RI-1602",
								`The Vite plugin is registered, but no CSS entry with \`@import "rainbowindex"\` was found under ${root}. Create one, such as src/index.css, import it from your app entry and restart the dev server. Or run \`rainbowindex init\`.`,
							),
						);
					} else {
						const list = [...stylesheets]
							.sort(compareCodeUnits)
							.map((file) => rootRelative(root, file))
							.join(", ");
						logger.info(`[rainbowindex] CSS entries: ${list}`);
					}
				});
			},

			resolveId(id: string) {
				return id === SNAPSHOT.id ? SNAPSHOT.resolvedId : null;
			},

			load(id: string) {
				if (id !== SNAPSHOT.resolvedId) return null;
				// The entry's theme, read off disk the way every command reads it
				// (compile/client-theme.ts) — not what `transform` has seen, which in
				// a build may be nothing yet: this module is the first import of the
				// first entry, and can load before any CSS has been through it. The
				// files it rests on become the module's dependencies, so an edit to
				// one invalidates it, in dev and in a watched build alike.
				const state = stateOf();
				const loaded = snapshot.load(clientTheme(state.reading), this, { hot: true });
				state.servedSnapshot = loaded.snapshot;
				return loaded.code;
			},

			/**
			 * A `<link rel="preload">` per face the entry marks `preload`, from the
			 * theme the snapshot publishes.
			 */
			transformIndexHtml(_html: string, ctx: IndexHtmlTransformContext) {
				const state = stateOf();
				let theme: ClientTheme;
				try {
					theme = clientTheme(state.reading);
				} catch {
					// The project cannot be read — the compile and the snapshot module
					// say why; a page with no preload tags still loads.
					return [];
				}
				const { analysis } = theme;
				return fontPreloadTags(
					getFontPreloadLinks(analysis.theme.fonts),
					state,
					ctx.path,
					analysis.sink,
				);
			},

			transform(code: string, id: string) {
				const file = moduleFile(id);
				if (!CSS_FILE_RE.test(file)) return null;
				const { stylesheets, report } = stateOf();
				if (!stylesheets.track(file, code)) return null;
				// Read the variant groups inside @apply / @a bodies: the canonical
				// `@apply hover:(px-2 leading-none)` expands to `hover:px-2
				// hover:leading-none`. It is also what lets PostCSS parse the file at
				// all: the removed brace form, `hover:{…}`, is blanked out of the body
				// here, because a raw `{` would break the parse of the whole file
				// (docs/vite-plugin.md, "Directive rewrites"). That is why this pass
				// runs ahead of PostCSS, though `processApply` reads the groups too.
				//
				// This pass runs before the compile, so no analysis holds the
				// stylesheet's `ri-disable` codes yet: its sink reads them straight
				// out of the text in hand. A comment it cannot read is the compile's
				// to report (RI-1040), once.
				const sink = new DiagnosticSink(parseFileDisables(code, DISCARD));
				const safe = expandGroupsInStylesheet(code, sink, file);
				for (const found of sink.diagnostics) report.report(found);
				return safe !== code ? safe : null;
			},

			handleHotUpdate(ctx: HmrContext) {
				const state = stateOf();
				return isSourceFile(ctx.file) ? sourceFileUpdate(state, ctx) : themeFileUpdate(state, ctx);
			},
		},
		injectSnapshot,
	];
}

/** The hooks were driven by hand, ahead of the ones Vite runs first. */
function outOfOrder() {
	return stop(
		"RI-0001",
		"The rainbowindex Vite plugin has no resolved config: Vite runs `config` and `configResolved` before every other hook.",
	);
}
