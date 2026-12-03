/**
 * One run of the PostCSS plugin, as a bundler makes it, read back once.
 *
 * Every suite that drives the plugin wants the same three things out of a run —
 * the CSS, the warnings and the files the run declared it depends on — so the
 * `Result` is unwrapped here once, and how a run names its file and options is
 * one decision rather than one per suite.
 */

import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import postcss, { type Result, type Root } from "postcss";
import { warningCode } from "../../src/diagnostics.js";
import rainbowindex, { type RainbowIndexOptions } from "../../src/integrations/postcss/index.js";
import { type Heard, heard } from "./diagnostics.js";

/** The plugin's options, with the `cwd` a run is rooted at required and the file it compiles. */
export interface PostcssRun extends RainbowIndexOptions {
	/**
	 * The project the run is about. Required: rooted at the repository, the scan
	 * reads every class in `src/` — root a run at a `testProject()`.
	 */
	readonly cwd: string;
	/**
	 * The file being compiled, as a bundler names it: absolute, or relative to
	 * `cwd`. Omitted, the CSS has no file, as with an inline `<style>`.
	 */
	readonly from?: string;
}

/** One warning of a run, located where PostCSS located it. */
export interface PostcssDiagnostic {
	readonly code: string | null;
	readonly message: string;
	readonly line: number | undefined;
	readonly column: number | undefined;
}

/** What one run gave: the CSS, and each warning's text and code in order — and located, as `diagnostics`. */
export interface PostcssOutput extends Heard {
	readonly css: string;
	readonly diagnostics: readonly PostcssDiagnostic[];
	/** The files the run declared it depends on (`dependency` messages), in order. */
	readonly dependencies: readonly string[];
	/** The PostCSS result itself, for what the fields above leave out. */
	readonly result: Result<Root>;
}

/**
 * Run `css` through the plugin once. A plugin error — an invalid option, a
 * stylesheet the compiler refuses — rejects, as it fails a build.
 */
export async function runPostcss(css: string, options: PostcssRun): Promise<PostcssOutput> {
	const { from, ...pluginOptions } = options;
	const file = from === undefined || isAbsolute(from) ? from : join(options.cwd, from);
	const result = await postcss([rainbowindex(pluginOptions)]).process(css, { from: file });
	const warnings = result.warnings();
	return {
		css: result.css,
		...heard(warnings),
		diagnostics: warnings.map((warning) => ({
			code: warningCode(warning.text),
			message: warning.text,
			line: warning.line,
			column: warning.column,
		})),
		dependencies: result.messages
			.filter((message) => message.type === "dependency")
			.map((message) => String(message.file)),
		result,
	};
}

/**
 * The file at `path` under `root` run through the plugin as a bundler runs it:
 * read off disk, named by its path, the run rooted at `root`.
 */
export const runPostcssFile = (
	root: string,
	path: string,
	options: Omit<PostcssRun, "cwd" | "from"> = {},
): Promise<PostcssOutput> =>
	runPostcss(readFileSync(join(root, path), "utf8"), { ...options, cwd: root, from: path });
