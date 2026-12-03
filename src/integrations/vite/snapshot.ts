/**
 * The snapshot module in a Vite dev server: which edit sends the page the
 * theme again. The module itself — its ids, its body — is the bundlers'
 * (integrations/snapshot-module.ts); a hot update is Vite's alone.
 */

import type { ModuleNode, ViteDevServer } from "vite";
import { clientTheme } from "../../compile/client-theme.js";
import { CSS_FILE_RE } from "../../project/css-entry.js";
import { SNAPSHOT_IDS, serializedSnapshot } from "../snapshot-module.js";
import type { PluginState } from "./state.js";

/**
 * Whether the theme read now serializes to something other than the snapshot
 * the page was last served. A project that cannot be read counts as changed:
 * the next `load` is where the failure is reported, and it has to run.
 */
export function themeChanged(state: PluginState): boolean {
	if (state.servedSnapshot === undefined) return true;
	try {
		return serializedSnapshot(clientTheme(state.reading)) !== state.servedSnapshot;
	} catch {
		return true;
	}
}

/**
 * The served snapshot module, when `file` is one of the files its `load`
 * declared it rests on — recorded by Vite as the module's imports — or when it
 * rests on no stylesheet at all, because a project that had no entry may have
 * just been given one. Undefined when the module was never served, or the
 * file is nothing it reads: an edit to a plain stylesheet sends no theme.
 */
export function snapshotRestingOn(server: ViteDevServer, file: string): ModuleNode | undefined {
	const snapshot = server.moduleGraph.getModuleById(SNAPSHOT_IDS.vite.resolvedId);
	if (snapshot === undefined) return undefined;
	let restsOnAStylesheet = false;
	for (const dependency of snapshot.importedModules) {
		if (dependency.file === file) return snapshot;
		if (dependency.file !== null && CSS_FILE_RE.test(dependency.file)) restsOnAStylesheet = true;
	}
	return restsOnAStylesheet || !CSS_FILE_RE.test(file) ? undefined : snapshot;
}
