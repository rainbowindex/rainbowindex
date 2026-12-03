/**
 * A Vite app on disk with this checkout installed in it, for the suites that run
 * a real `vite build` or dev server rather than the plugin's hooks one by one,
 * and the build itself ({@link viteBuild}) for the suites whose subject only a
 * bundle shows: what lands in the one stylesheet, and what Vite logged on the
 * way.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { AcceptedPlugin } from "postcss";
import { build, type Logger } from "vite";
import rainbowindex from "../../src/integrations/vite.js";
import { type Heard, heard } from "./diagnostics.js";
import { linkedConsumer } from "./dist.js";
import type { ProjectFiles } from "./test-project.js";

/**
 * The running test's own app of `files`, removed when it finishes. Beside them:
 * a `package.json` (an ES module app), an `index.html` that loads
 * `/src/main.ts`, and `node_modules/rainbowindex` linked to this checkout, as a
 * workspace install gives it ({@link linkedConsumer}) — so `@import
 * "rainbowindex"` and `import { ri } from "rainbowindex"` reach the source
 * under test. `files` may replace the first two.
 */
export function linkedViteApp(files: ProjectFiles): string {
	return linkedConsumer(
		{
			"package.json": JSON.stringify({ name: "app", type: "module" }),
			"index.html":
				'<!doctype html><html><body><script type="module" src="/src/main.ts"></script></body></html>',
			...files,
		},
		{ perTest: true },
	);
}

/** How the app is built. */
export interface ViteBuildOptions {
	/** The app's `resolve.alias`, the way a Vite project writes `@` for its `src` folder. */
	readonly alias?: Readonly<Record<string, string>>;
	/**
	 * A PostCSS config of the app's own, given inline so the plugin is this
	 * checkout's source rather than a build of it. The app carries a
	 * `postcss.config.*` beside it, so the Vite plugin injects nothing.
	 */
	readonly postcss?: readonly AcceptedPlugin[];
}

/** What a build wrote, and what Vite logged: each message, without the tags Vite put ahead of its code, as `warnings`. */
export interface ViteBuild extends Heard {
	/** Every bundled stylesheet, joined. */
	readonly css: string;
	/** Every bundled script, joined. */
	readonly js: string;
	/** The page, as the build wrote it. */
	readonly html: string;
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

/** A logger that records every warning and error, as Vite's `Logger` declares one. */
function recordingLogger(messages: string[]): Logger {
	const record = (message: string) => {
		messages.push(stripVTControlCharacters(message).replace(VITE_TAGS, ""));
	};
	return {
		info() {},
		warn: record,
		warnOnce: record,
		error: record,
		clearScreen() {},
		hasErrorLogged: () => false,
		hasWarned: false,
	};
}

/**
 * Build the app at `root` with this checkout's Vite plugin, and hand back what
 * came out with what Vite logged. The plugin the Vite plugin injects is rooted
 * at Vite's `root`, so the build runs from wherever the suite does.
 */
export async function viteBuild(
	root: string,
	{ alias, postcss }: ViteBuildOptions = {},
): Promise<ViteBuild> {
	const messages: string[] = [];
	await build({
		root,
		configFile: false,
		logLevel: "silent",
		customLogger: recordingLogger(messages),
		resolve: alias === undefined ? undefined : { alias: { ...alias } },
		css: postcss === undefined ? undefined : { postcss: { plugins: [...postcss] } },
		plugins: [rainbowindex()],
		build: { minify: false, cssCodeSplit: false, outDir: join(root, "dist") },
	});
	const assets = join(root, "dist/assets");
	const read = (extension: string) =>
		readdirSync(assets)
			.filter((file) => file.endsWith(extension))
			.map((file) => readFileSync(join(assets, file), "utf8"))
			.join("\n");
	const html = join(root, "dist/index.html");
	return {
		css: read(".css"),
		js: read(".js"),
		html: readdirSync(join(root, "dist")).includes("index.html") ? readFileSync(html, "utf8") : "",
		...heard(messages),
	};
}
