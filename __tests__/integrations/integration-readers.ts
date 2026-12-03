/**
 * How the parity suites ask each integration what it made of a project, through
 * the integration itself rather than a function it is believed to call: the
 * unplugin adapter's snapshot module loaded as a bundler loads it, the Vite
 * plugin's snapshot after a transform, and the probe colour both matrices ask
 * about (project-reading.test.ts, shape × integration; snapshot-agreement.test.ts,
 * route × pair).
 */

import { join } from "node:path";
import type { UnpluginBuildContext, UnpluginContext } from "unplugin";
import { SNAPSHOT_IDS } from "../../src/integrations/snapshot-module.js";
import {
	type RainbowIndexUnpluginOptions,
	unpluginFactory,
} from "../../src/integrations/unplugin.js";
import { fakeServer, startedPlugin } from "../helpers/vite.js";

/** The colour only the route under test reaches, and the rule a source naming it compiles to. */
export const PROBE = "probe";
export const PROBE_RULE = `.bg-${PROBE}-500`;

/** Whether a snapshot module's code publishes the probe colour. */
export function publishesProbe(code: string): boolean {
	return code.includes(`"${PROBE}"`);
}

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
	const hook = adapter.load;
	const load = typeof hook === "function" ? hook : hook?.handler;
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
	const loaded = await load.call(context, SNAPSHOT_IDS.unplugin.resolvedId);
	const code = typeof loaded === "string" ? loaded : loaded?.code;
	if (code === undefined) throw new Error("the adapter loaded no snapshot module");
	return { code, watched };
}

/**
 * The Vite plugin's snapshot module for `root`, from a dev server that has
 * transformed `css` as its `index.css`.
 */
export async function viteSnapshot(root: string, css: string): Promise<string> {
	const server = fakeServer(root);
	const vite = await startedPlugin(server);
	server.listen();
	await vite.transform(css, join(root, "index.css"));
	return (await vite.load(SNAPSHOT_IDS.vite.resolvedId)) ?? "";
}
