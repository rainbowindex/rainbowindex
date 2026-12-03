/**
 * What `rainbowindex [build]` does with the CSS (cli/build.ts): stdout, the file
 * `-o` names, or that file again on every change.
 */

import { folderFor, writeFileAtomic } from "./atomic-write.js";
import { type BuildOptions, buildCSS, type BuildResult } from "./build.js";
import type { CliContext } from "./context.js";
import { PREFIX } from "./say.js";

/** Minify when requested. Lazy: loading lightningcss pulls in a native
 *  binding — only pay for it (and only risk its platform-support failure
 *  modes) when minifying. */
async function minifyIfRequested(css: string, opts: Pick<BuildOptions, "minify">): Promise<string> {
	if (!opts.minify) return css;
	const { optimizeCSS } = await import("./optimize.js");
	return optimizeCSS(css);
}

/**
 * Build, optionally minify, and atomically write `outputFile`, which is absolute:
 * every path a flag names is by the time a command runs (`Invocation.run`,
 * cli/args.ts). Straight over what is there, unlike a generated file (cli/generated.ts).
 */
export async function buildAndWrite(
	opts: BuildOptions,
	context: CliContext,
	outputFile: string,
): Promise<BuildResult> {
	const result = await buildCSS(opts, context);
	const css = await minifyIfRequested(result.css, opts);
	await folderFor(outputFile);
	await writeFileAtomic(outputFile, css);
	return result;
}

/** {@link buildAndWrite}, and the line that says so: a one-shot `-o`, and a `--watch`'s first build. */
export async function buildAndSay(
	opts: BuildOptions,
	context: CliContext,
	outputFile: string,
): Promise<BuildResult> {
	const result = await buildAndWrite(opts, context, outputFile);
	context.out.say(`Built: ${context.show(outputFile)}`);
	return result;
}

/** Resolves when whoever runs the command wants a `--watch` stopped. */
export type StopRequested = () => Promise<void>;

/**
 * `rainbowindex [build]`: to stdout, to the file `-o` names, or watching that file
 * until a stop is requested. `validate` (cli/commands.ts) has refused a `--watch`
 * with no `--output`.
 */
export async function runBuild(
	opts: BuildOptions,
	context: CliContext,
	stopRequested: StopRequested,
): Promise<void> {
	const { output } = opts;
	if (output === undefined) {
		const { css } = await buildCSS(opts, context);
		context.out.write(await minifyIfRequested(css, opts));
		return;
	}
	if (!opts.watch) {
		await buildAndSay(opts, context, output);
		return;
	}
	const { watchMode } = await import("./watch.js");
	const session = await watchMode(opts, context, output);
	await stopRequested();
	await session.close();
	context.out.line(`\n${PREFIX}Watcher stopped.`);
}
