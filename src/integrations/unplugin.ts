/**
 * The theme snapshot, for every bundler that is not Vite.
 *
 * Rollup, Webpack, Rspack and esbuild already compile Rainbow Index CSS — the
 * PostCSS plugin works anywhere PostCSS does. This is the *client* half: `ri()`
 * asks the published snapshot whether `text-lg` is a size or a color, and a
 * browser bundle never runs a compile, so the snapshot has to be bundled in.
 *
 * `rainbowindex/vite` is separate, and is the recommended path there.
 * It does several things this cannot: it injects the PostCSS plugin into Vite's
 * own config, arms the scanner's watch caches, and re-transforms only the CSS
 * entries whose candidate set actually changed on a hot update. This adapter is
 * the portable subset — publish the theme, and keep it current across rebuilds.
 *
 * The snapshot comes off disk rather than out of a `transform` hook, because
 * these bundlers hand CSS to a loader chain this plugin is not part of: the
 * project's entry, found and read through the Node reading of `cwd`
 * (project/project.ts) — the one `rainbowindex generate-snapshot` and a
 * PostCSS plugin given no `aliases` read through — so they publish one theme.
 */

import { createUnplugin, type UnpluginFactory, type UnpluginInstance } from "unplugin";
import { clientTheme } from "../compile/client-theme.js";
import { nodeReading } from "../project/project.js";
import { type OptionFields, readOptions } from "./options.js";
import { moduleFile, SNAPSHOT_IDS, snapshotModule } from "./snapshot-module.js";

const SNAPSHOT = SNAPSHOT_IDS.unplugin;

export interface RainbowIndexUnpluginOptions {
	/**
	 * The project the CSS entries are found under: the name the PostCSS plugin
	 * and the lint rules give the same option. Absolute, or relative to the
	 * directory the bundler runs in, which is also the default: every one of
	 * these bundlers is invoked from the project.
	 */
	cwd?: string;
}

/**
 * The options, field by field: read the way the lint rules read theirs
 * (integrations/options.ts), so a misspelt key or a value of another type
 * stops the plugin where it is made, with RI-0002.
 */
const OPTION_FIELDS: OptionFields<RainbowIndexUnpluginOptions> = {
	cwd: "string",
};

/**
 * The modules this plugin's `transform` runs on. Webpack and Rspack run a
 * transform as a loader on every module it is included for, reading the file as
 * text, so a font or an image kept out of this list is what stays intact. Vite
 * hands `transform` text alone, including the inline scripts and virtual modules
 * no extension names, and takes no such list (integrations/vite.ts).
 */
const SCRIPT_RE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;

/**
 * Keeps the snapshot module in a Webpack or Rspack bundle.
 *
 * Both drop a module that no binding is imported from when the `sideEffects`
 * field of the package.json nearest its path says it has none, in development
 * as well as production. unplugin writes the virtual module under the
 * compiler's context, so that package.json is the app's own, and an app that
 * declares `"sideEffects": false` — or a list naming only its stylesheets —
 * would lose the snapshot import silently and publish no theme. A rule's
 * `sideEffects` outranks the package's. The test matches the end of the path
 * because unplugin encodes the id into the file name it writes; a real file
 * with the same ending would only lose tree-shaking.
 */
const SNAPSHOT_RULE = { test: new RegExp(`${SNAPSHOT.id}$`), sideEffects: true };

const keepSnapshotModule = (compiler: { options: { module: { rules: unknown[] } } }): void => {
	compiler.options.module.rules.push(SNAPSHOT_RULE);
};

export const unpluginFactory: UnpluginFactory<RainbowIndexUnpluginOptions | undefined> = (
	given,
) => {
	const options = readOptions<RainbowIndexUnpluginOptions>(
		given,
		OPTION_FIELDS,
		"rainbowindex bundler plugin option",
	);
	const reading = nodeReading(options.cwd ?? process.cwd());
	const snapshot = snapshotModule(SNAPSHOT);

	return {
		name: "rainbowindex",
		enforce: "post",

		resolveId(id: string) {
			return id === SNAPSHOT.id ? SNAPSHOT.resolvedId : null;
		},

		loadInclude(id: string) {
			return id === SNAPSHOT.resolvedId;
		},

		load() {
			// Read here, the hook that consumes it, and kept by the project model
			// while nothing it rests on changes — so a watch rebuild reads a theme
			// edit and one without one reads nothing again. The files it rests on
			// are declared here too, because esbuild's unplugin bridge accepts
			// `addWatchFile` only from resolveId, load and transform.
			return snapshot.load(clientTheme(reading), this).code;
		},

		transformInclude(id: string) {
			return SCRIPT_RE.test(moduleFile(id));
		},

		transform(code: string, id: string) {
			return snapshot.inject(code, id);
		},

		webpack: keepSnapshotModule,
		rspack: keepSnapshotModule,
	};
};

export const unplugin: UnpluginInstance<RainbowIndexUnpluginOptions | undefined, false> =
	/* @__PURE__ */ createUnplugin(unpluginFactory);
