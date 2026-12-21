/**
 * Runs of the PostCSS plugin, as a bundler makes them, read back once.
 *
 * Every suite that drives the plugin wants the same three things out of a run —
 * the CSS, the warnings and the files the run declared it depends on — so the
 * `Result` is unwrapped here once, and how a run names its file and options is
 * one decision rather than one per suite. A session ({@link postcssSession})
 * keeps one processor across runs — a watched rebuild, or the plugins another
 * integration injects — and reads each run the same way.
 */

import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import postcss, { type AcceptedPlugin, type Result, type Root } from "postcss";
import { warningCode } from "../../../src/editor/compat.js";
import rainbowindex, { type RainbowIndexOptions } from "../../../src/integrations/postcss/index.js";
import { type Heard, heard } from "../kit/diagnostics.js";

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

/** What a run's `Result` says, read once. */
function outputOf(result: Result<Root>): PostcssOutput {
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

/** Where a session's runs are: the folder a relative file is under, and the file a run names when it names none. */
export interface SessionPlace {
	readonly cwd?: string;
	readonly from?: string;
}

/** One run of a session: `css` as the file `from` (absolute, or relative to the session's `cwd`), or as the session's own file. */
export type PostcssSession = (css: string, from?: string) => Promise<PostcssOutput>;

/**
 * One processor, run as often as a test asks: the plugin made once with
 * `plugins`' options — rooted at their `cwd`, their `from` the file a run
 * names by default — or the PostCSS plugins given, such as the ones the Vite
 * plugin injects. `at` places the runs. An option the plugin refuses throws
 * here; a stylesheet the compiler refuses rejects its run, as it fails a build.
 *
 *     const rebuild = postcssSession({ cwd: app }, { from: "entry.css" });
 *     const injected = postcssSession(vite.postcss, { cwd: root });
 */
export function postcssSession(
	plugins: PostcssRun | readonly AcceptedPlugin[],
	at: SessionPlace = {},
): PostcssSession {
	let processor: ReturnType<typeof postcss>;
	let place: SessionPlace;
	if (Array.isArray(plugins)) {
		processor = postcss([...(plugins as readonly AcceptedPlugin[])]);
		place = at;
	} else {
		const { from, ...pluginOptions } = plugins as PostcssRun;
		processor = postcss([rainbowindex(pluginOptions)]);
		place = { cwd: at.cwd ?? pluginOptions.cwd, from: at.from ?? from };
	}
	return async (css, from = place.from) => {
		const file =
			from === undefined || isAbsolute(from) || place.cwd === undefined
				? from
				: join(place.cwd, from);
		return outputOf(await processor.process(css, { from: file }));
	};
}

/**
 * Run `css` through the plugin once. A plugin error — an invalid option, a
 * stylesheet the compiler refuses — rejects, as it fails a build.
 */
export async function runPostcss(css: string, options: PostcssRun): Promise<PostcssOutput> {
	return postcssSession(options)(css);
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
