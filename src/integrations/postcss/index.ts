import { resolve as resolvePath } from "node:path";
import type { Plugin, PluginCreator } from "postcss";
import { stop } from "../../diagnostics.js";
import { nodeReading, type ProjectReading } from "../../project/node/project.js";
import { type OptionFields, projectRoot, readIntegrationOptions } from "../options.js";
import { postcssPlugin } from "./plugin.js";

export interface RainbowIndexOptions {
	sources?: string[];
	/**
	 * The project's folder: absolute, or relative to the directory the build
	 * runs in, which is also the default.
	 */
	cwd?: string;
	/**
	 * Import aliases, `{ "@": "./src" }`: a key names a specifier exactly, or as
	 * the part before a `/` — the object form Vite's `resolve.alias` and
	 * @rollup/plugin-alias take. Values are absolute, or relative to `cwd`. Tried
	 * before `aliases` in `rainbowindex.json` and tsconfig's `paths`, which the
	 * plugin reads itself. A plugin registered in a project's own PostCSS config
	 * reads these under Vite too: only the plugin the Vite plugin injects reads
	 * Vite's aliases.
	 */
	aliases?: Readonly<Record<string, string>>;
}

/** The options, field by field (integrations/options.ts). */
const OPTION_FIELDS: OptionFields<RainbowIndexOptions> = {
	sources: "string[]",
	cwd: "project folder",
	aliases: "alias map",
};

/**
 * The aliases with every target absolute under `cwd`. Their keys are already the
 * specifiers they name, as the project model keys what it keeps on them: the
 * option is read that way ("alias map", integrations/options.ts).
 */
function aliasesAt(
	aliases: RainbowIndexOptions["aliases"],
	cwd: string,
): Readonly<Record<string, string>> | undefined {
	if (aliases === undefined) return undefined;
	return Object.fromEntries(
		Object.entries(aliases).map(([key, target]) => [key, resolvePath(cwd, target)]),
	);
}

/**
 * The reading of a plugin that runs outside a bundler: the Node reading
 * (project/node/project.ts) of the folder `cwd` names, read from the directory a
 * pass runs in ({@link projectRoot}), with the aliases given in code made
 * absolute there. Made per pass: what is worth keeping between passes, the
 * project read, is kept by project.ts, which owns that lifetime.
 */
function nodeReadings(
	cwd: string | undefined,
	aliases: RainbowIndexOptions["aliases"],
): () => ProjectReading {
	return () => {
		const root = projectRoot(cwd);
		return nodeReading(root, { aliases: aliasesAt(aliases, root) });
	};
}

/**
 * `plugin` with a signpost for the most common misconfiguration: the default
 * export dropped into Vite's `plugins: []` array, where it carries no Vite hooks
 * and would otherwise do nothing — no CSS generated, no error. Vite invokes every
 * plugin's `config` hook during config resolution, so one that throws points at
 * `rainbowindex/vite`. PostCSS only dispatches visitor keys derived from node
 * names, so it reads neither `config` nor `name`.
 */
function withViteSignpost(plugin: Plugin): Plugin & { name: string; config(): never } {
	return Object.assign(plugin, {
		name: "rainbowindex",
		config(): never {
			throw stop(
				"RI-1606",
				'The default `rainbowindex` export is the PostCSS plugin, but it was placed in Vite\'s `plugins: []` array where it does nothing. Import the Vite plugin instead: `import rainbowindex from "rainbowindex/vite"`. (For a raw PostCSS setup, keep the default import and register it under `css.postcss.plugins` or in postcss.config.*.)',
			);
		},
	});
}

/**
 * The PostCSS plugin, for a project that registers it itself. An option it cannot
 * use stops it where it is made, with RI-0002. Each pass is rooted at the folder
 * `cwd` names, read from the directory it runs in when it runs.
 */
const rainbowindex: PluginCreator<RainbowIndexOptions> = (given) => {
	const { cwd, aliases, sources } = readIntegrationOptions(
		given,
		OPTION_FIELDS,
		"rainbowindex PostCSS plugin option",
	);
	return withViteSignpost(postcssPlugin(nodeReadings(cwd, aliases), sources));
};

rainbowindex.postcss = true;

export default rainbowindex;
