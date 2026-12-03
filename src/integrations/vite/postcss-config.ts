/**
 * Whether a Vite project configures PostCSS itself, so the plugin must leave
 * Vite's `css.postcss` alone rather than inject its own.
 */

import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { searchForWorkspaceRoot, type UserConfig } from "vite";
import { readJSONObject } from "../../json-file.js";

/**
 * The files postcss-load-config looks for in a folder, in its order
 * (`lib/options.js`, `searchPlaces`), which is what Vite runs when the
 * `css.postcss` option is not an object. `package.json` counts through its
 * `postcss` key.
 */
const POSTCSS_CONFIG_FILES: readonly string[] = Object.freeze([
	"package.json",
	".postcssrc",
	".postcssrc.json",
	".postcssrc.yaml",
	".postcssrc.yml",
	".postcssrc.ts",
	".postcssrc.cts",
	".postcssrc.mts",
	".postcssrc.js",
	".postcssrc.cjs",
	".postcssrc.mjs",
	"postcss.config.ts",
	"postcss.config.cts",
	"postcss.config.mts",
	"postcss.config.js",
	"postcss.config.cjs",
	"postcss.config.mjs",
]);

/**
 * Whether the project configures PostCSS itself: an inline `css.postcss` object,
 * which makes Vite skip the file search altogether, or a config file on the path
 * Vite searches (`css.postcss` in its CSS plugin) — from the folder a string
 * `css.postcss` names, read against the working directory, else from the root,
 * and up to the workspace root. An injected object would make Vite skip that
 * search, and ignore such a file in silence.
 */
export function configuresPostCSS(config: UserConfig, root: string): boolean {
	const inline = config.css?.postcss;
	if (inline !== undefined && typeof inline !== "string") return true;
	const stop = searchForWorkspaceRoot(root);
	for (let dir = inline === undefined ? root : resolve(inline); ; dir = dirname(dir)) {
		if (hasLocalPostCSSConfig(dir)) return true;
		if (dir === stop || dir === dirname(dir)) return false;
	}
}

/** Whether the folder at `root` holds a PostCSS config, in any place postcss-load-config reads. */
function hasLocalPostCSSConfig(root: string): boolean {
	return POSTCSS_CONFIG_FILES.some((name) =>
		name === "package.json" ? hasPostCSSKey(resolve(root, name)) : existsSync(resolve(root, name)),
	);
}

/** Whether the package.json at `path` has a `postcss` key. A file that is missing or not JSON has none. */
function hasPostCSSKey(path: string): boolean {
	const manifest = readJSONObject(path);
	return manifest !== undefined && "postcss" in manifest;
}
