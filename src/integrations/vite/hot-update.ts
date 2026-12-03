/**
 * What the plugin does when Vite hears a file change: which modules the update
 * names, and how the project and the scan caches follow it.
 */

import { relative, sep } from "node:path";
import type { HmrContext, ModuleNode } from "vite";
import { CSS_FILE_RE } from "../../project/css-entry.js";
import { scanCacheFor } from "../../scanner/scan-cache.js";
import { snapshotRestingOn, themeChanged } from "./snapshot.js";
import type { PluginState } from "./state.js";

/**
 * An edit to a file that holds no classes: a stylesheet, or a file the theme
 * rests on. Any stylesheet may have become the entry, or changed what the entry
 * reaches, and a file the theme rests on — a config an alias was read from — may
 * have changed what it resolves to, so the project is read again.
 *
 * The snapshot module accepts its own updates, but Vite sends an update only for
 * the modules a hot update names, and propagation stops at a stylesheet, which
 * accepts itself. So the snapshot is named whenever the changed file is one it
 * rests on — which `load` told the module graph — and the page picks up the theme
 * without a reload. An edit that leaves the theme as it was is not sent: the page
 * holds that snapshot already.
 */
export async function themeFileUpdate(
	state: PluginState,
	{ file, server, modules }: HmrContext,
): Promise<ModuleNode[] | undefined> {
	const stylesheet = CSS_FILE_RE.test(file);
	if (stylesheet) await state.stylesheets.recheck(file);
	const snapshot = snapshotRestingOn(server, file);
	if (stylesheet || snapshot !== undefined) state.reading.forget();
	if (snapshot === undefined || !themeChanged(state)) return undefined;
	return [...modules, snapshot];
}

/**
 * An edit to a file the scanner reads. One that leaves the file's class set as it
 * was — logic, or a comment — compiles to byte-identical CSS, so the stylesheets
 * need no re-transform and Vite's own HMR for the file is left alone. The scan
 * cache answers, and keeps the scan it read for the compile the re-transform
 * runs. A file never scanned, or one that cannot be read, is taken to have
 * changed.
 */
export async function sourceFileUpdate(
	state: PluginState,
	{ file, server, modules, read }: HmrContext,
): Promise<ModuleNode[] | undefined> {
	const cache = scanCacheFor(state.root);
	try {
		if (!cache.refresh(file, await read())) return undefined;
	} catch {
		cache.forget(file);
	}

	const extraModules: ModuleNode[] = [];
	const hmrModules = new Set(modules);
	for (const cssFile of state.stylesheets) {
		for (const mod of server.moduleGraph.getModulesByFile(cssFile) ?? []) {
			if (!hmrModules.has(mod)) extraModules.push(mod);
		}
	}
	return extraModules.length > 0 ? [...modules, ...extraModules] : undefined;
}

/**
 * Whether Vite's watcher reports what happens at `path`: under the root, and
 * outside the folders it ignores — `.git`, `node_modules` and `test-results`,
 * with every hidden folder left out besides, which costs a `stat()` at most. A
 * file outside the root is watched only once Vite has a module for it, which
 * the scanner cannot know, so it checks one itself.
 */
export function watchedByVite(root: string, path: string): boolean {
	const segments = relative(root, path).split(sep);
	return !segments.some(
		(segment) =>
			segment.startsWith(".") || segment === "node_modules" || segment === "test-results",
	);
}
