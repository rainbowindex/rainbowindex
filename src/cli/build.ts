import { compileScannedProject } from "../compile/scan.js";
import { diagnostic } from "../diagnostics.js";
import { hasApplyLikeDirective } from "../directives/activation.js";
import type { CliContext } from "./context.js";
import { readThemeEntry } from "./theme-read.js";
import { restsOn } from "../project/project.js";

/** `rainbowindex [build]`'s options. */
export interface BuildOptions {
	/** Globs to scan, besides the entry's `@source` patterns. */
	globs: string[];
	/** Where the CSS goes; stdout without one. */
	output?: string;
	/** Rebuild on every change, into `output`. */
	watch: boolean;
	minify: boolean;
	cssFile?: string;
}

export interface BuildResult {
	css: string;
	cssFile: string | null;
	/** Every file the entry pulled in through `@import`. */
	imports: string[];
	/**
	 * Every file the output rests on (project/project.ts `restsOn`): the entry,
	 * what it imports, and every config file an alias the build read went
	 * through — tsconfig and what it extends, `rainbowindex.json` — or a nearer
	 * place a tsconfig was looked for: remapping an alias moves the output as
	 * surely as a token edit.
	 */
	restsOn: string[];
}

/**
 * The entry the project's lookup settles on, read and compiled against the
 * scanned sources, with every warning the build gave said through the
 * context's report. An explicit `--css` path that does not exist is an error
 * (RI-1605), and so is a `rainbowindex.json` that cannot be used (RI-1613);
 * failed auto-detection yields an empty source so directive-less builds still
 * work. What the lookup found (`AnsweredLookup.found`) — the candidate the walk
 * passed over (RI-1620) among it — is said first, ahead of what was built from
 * the entry it is about.
 */
export async function buildCSS(
	opts: Pick<BuildOptions, "globs" | "cssFile">,
	context: CliContext,
): Promise<BuildResult> {
	const { cwd, out: report } = context;
	const entry = readThemeEntry(opts, context);
	const { project, entryPath: cssFile, sheet } = entry;
	const { inlined } = sheet;
	const cssSource = inlined.css;

	// The entry as the lookup read it, its `@import`s already inlined: the
	// compile merges what that read raised into its own warnings, where
	// `ri-disable` reaches it.
	const { compiled } = await compileScannedProject({
		sheet,
		cwd,
		surfacePatterns: opts.globs,
		onInvalidPattern: (err) => {
			report.report(diagnostic("RI-1404", `CLI glob pattern rejected: ${err}`));
			return undefined;
		},
	});
	entry.say(compiled.sink);

	// @apply is expanded only by the PostCSS plugin; the CLI runs no PostCSS, so
	// flag it rather than silently dropping the intent.
	if (hasApplyLikeDirective(cssSource)) {
		report.report(
			diagnostic(
				"RI-1009",
				'The CLI runs no PostCSS, so @apply stays unexpanded. Use the Vite plugin (`import rainbowindex from "rainbowindex/vite"`), or add `postcss.config.js` with `import rainbowindex from "rainbowindex"; export default { plugins: [rainbowindex()] };`.',
			),
		);
	}

	// Help when a build produces nothing — usually a missing @source / glob arg.
	if (compiled.classNames.length === 0) {
		const hadAnyGlob = opts.globs.length > 0;
		const hadAnySource = compiled.theme.sources.length > 0;
		report.report(
			!hadAnyGlob && !hadAnySource
				? diagnostic(
						"RI-1603",
						'No source files were scanned and no utility classes were compiled. Either pass a glob (`rainbowindex "src/**/*.{ts,tsx}" -o out.css`) or add `@source "src/**/*.{ts,tsx}";` to your CSS input.',
					)
				: diagnostic(
						"RI-1603",
						`No utility classes were found in the scanned sources. Verify your glob/@source patterns match files that contain class names${cssFile ? ` (CSS input: ${cssFile})` : ""}.`,
					),
		);
	}

	return {
		css: compiled.css,
		cssFile,
		imports: inlined.files,
		restsOn: restsOn(project, cssFile === null ? inlined.files : [cssFile, ...inlined.files]),
	};
}
