/**
 * What the Vite plugin knows once Vite has resolved its config, in one object
 * every later hook reads: the root and where `public/` is served, how an
 * `@import` is read, where to log and to report, and what the hooks keep between calls.
 * Built once, in `configResolved`, from the `ResolvedConfig` Vite hands over
 * — `root` absolute, `base` and `publicDir` final, `resolve.alias` complete
 * with what other plugins' `config` hooks added.
 *
 * What it keeps between calls is the project it reads, the stylesheets that
 * activate Rainbow Index, the snapshot last served and the faces already
 * reported: the first two change through their own methods, and the last two
 * are written by the one hook each that reads them.
 */

import type { ResolvedConfig } from "vite";
import { PREFIX } from "../../runtime.js";
import { type HeldReading, heldReading } from "../../project/node/project.js";
import type { ImportResolver } from "../../project/resolver.js";
import type { Report } from "../../report.js";
import type { PreloadContext } from "./preload.js";
import { type RiStylesheets, riStylesheets } from "./stylesheets.js";

/**
 * What the plugin says on Vite's logger that is no diagnostic, under the CLI's
 * prefix and with a timestamp; diagnostics go through {@link PluginState.report}.
 */
export interface PluginLogger {
	info(message: string): void;
}

/** What the `config` hook read off the tree, for the state `configResolved` builds. */
export interface Configured {
	/** The stylesheets that activate Rainbow Index, by path. */
	readonly stylesheets: readonly string[];
	/** Whether the PostCSS plugin was injected. */
	readonly injected: boolean;
}

export interface PluginState extends PreloadContext {
	/** Vite's `root`, absolute. */
	readonly root: string;
	/**
	 * The project as Vite reads it (project/node/project.ts): every `@import`
	 * followed with Vite's own resolver (`viteImportResolver`), and the entry,
	 * and the entry's theme, read through it. The injected PostCSS plugin and
	 * the snapshot module both read through this one reading, so the two never
	 * disagree about the theme. A project read through a lookup of its own is
	 * its reader's to keep (project/node/project.ts), so the plugin holds this one —
	 * read the first time a hook asks, and again after `reading.forget()`: on a
	 * CSS hot update, and when a stylesheet starts or stops activating Rainbow
	 * Index, each a change to what the lookup would answer, or to what the
	 * entry reaches.
	 *
	 * On first use rather than when the config is resolved, because a legacy
	 * `handleHotUpdate` hears a file change and never a file created (Vite runs
	 * it for `update` alone): the entry a project gains after the dev server
	 * starts would otherwise be read for the first time only once it changes.
	 */
	readonly reading: HeldReading;
	/**
	 * Every stylesheet that activates Rainbow Index. Seeded from the `config`
	 * hook's walk of the tree, and kept current by `transform`, the hot-update
	 * re-check and the watcher.
	 */
	readonly stylesheets: RiStylesheets;
	/**
	 * The serialized snapshot the last `load` of the snapshot module embedded,
	 * so a hot update of a file the theme rests on can tell an edit that changed
	 * the theme from one that did not — a comment, a rule — and send the page
	 * the module again only for the first. Undefined until the module is served.
	 */
	servedSnapshot: string | undefined;
	/** What the plugin says that is no diagnostic: the dev server's log lines. */
	readonly logger: PluginLogger;
	/**
	 * Where the plugin's own diagnostics go: each one's message, warned on Vite's
	 * logger. The one route for all of them, so whatever a diagnostic needs on the
	 * way — a site to place it by, a sink's `ri-disable` — is added here once. What
	 * a stylesheet's comments silence is decided before, by the sink the caller
	 * holds for that stylesheet; a finding about no stylesheet has none to ask.
	 */
	readonly report: Report;
	/** Whether the `config` hook injected the PostCSS plugin, for the dev server's log line. */
	readonly injected: boolean;
}

/** The state for `config`, with `imports` as Vite's lookup over it, and what the `config` hook read. */
export function pluginState(
	config: Pick<ResolvedConfig, "root" | "base" | "publicDir" | "logger">,
	imports: ImportResolver,
	configured: Configured,
): PluginState {
	const reading = heldReading(config.root, imports);
	const warn = (message: string) => config.logger.warn(message, { timestamp: true });
	return {
		root: config.root,
		base: config.base,
		publicDir: config.publicDir,
		reading,
		stylesheets: riStylesheets(configured.stylesheets, reading.forget),
		servedSnapshot: undefined,
		logger: { info: (message) => config.logger.info(`${PREFIX}${message}`, { timestamp: true }) },
		report: { report: (found) => warn(found.message) },
		injected: configured.injected,
		unpreloadable: new Set(),
	};
}
