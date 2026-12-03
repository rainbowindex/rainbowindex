/**
 * `rainbowindex migrate tailwind` — the IO half of the migrator.
 *
 * The translation is in `src/migrate/tailwind.ts`, and what it asks of the
 * project's files in `src/migrate/check.ts`; neither touches a file. This finds
 * the entry, reads the project's own class names, runs both, and writes the
 * report.
 *
 * **It does not overwrite anything unless asked.** The default writes the
 * translation beside the entry, and `migration-report.md`, and prints a
 * summary; `--write` applies the change and keeps the original beside it;
 * `--dry-run` writes nothing and says what either would write. A migration you
 * cannot read before it happens is one nobody runs on a repository they care
 * about.
 */

import { readdirSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { diagnostic, stop } from "../diagnostics.js";
import { stripBOM } from "../io.js";
import { animatedByImports, type AuthoredClasses, checkClasses } from "../migrate/check.js";
import { detectTailwind, isTailwindEntry, notAV4Entry } from "../migrate/detect.js";
import { buildReport, REPORT_TITLE, summary } from "../migrate/report.js";
import { migrateTailwindCSS } from "../migrate/tailwind.js";
import { CSS_ENTRY_WALK } from "../project/css-entry.js";
import { stylesheetToRewrite } from "../project/css-files.js";
import { collect } from "../report.js";
import { authoredCandidates } from "../scanner/candidates.js";
import { readSource } from "../scanner/scan-cache.js";
import { globSource, resolveSourceFilesAsync } from "../scanner/sources.js";
import type { CliContext } from "./context.js";
import { blockComment, generatedFile, markdownTitle } from "./generated.js";
import { type FileEdit, type Plan, plan } from "./plan.js";
import { plain, wrote } from "./say.js";

/** `rainbowindex migrate`'s options. */
export interface MigrateOptions {
	/** Which tool to migrate from: `tailwind` is the only one. */
	source: string;
	/** Source files to check the migrated theme against. */
	globs: string[];
	cssFile?: string;
	/** Apply the change in place, keeping the original beside it. */
	write: boolean;
}

/**
 * Class names a person actually wrote, across the given globs, and how many
 * files they were read from: one that cannot be read is said with RI-1403, in
 * the order the files were found, and is not among them.
 *
 * Not `collectProjectClasses`: the build path over-collects on purpose, and a
 * migration report that lists `export` and `const` as classes that "do not
 * resolve" is a report nobody reads twice. `authoredCandidates` is the filter
 * the lint rules use, and it is the one that answers "did the migration break
 * something you wrote".
 */
async function scanAuthoredClasses(
	globs: readonly string[],
	{ cwd, out }: CliContext,
): Promise<AuthoredClasses> {
	if (globs.length === 0) return { classes: new Set(), files: 0 };
	const { files: found } = await resolveSourceFilesAsync(globs.map(globSource), cwd);
	const reads = await Promise.all(
		found.map(async (path) => {
			const heard = collect();
			return { path, content: await readSource(path, heard), heard };
		}),
	);
	const classes = new Set<string>();
	let files = 0;
	for (const { path, content, heard } of reads) {
		for (const said of heard.found) out.report(said);
		if (content === null) continue;
		files++;
		for (const candidate of authoredCandidates({ content, path })) classes.add(candidate.value);
	}
	return { classes, files };
}

/**
 * The project's Tailwind entry: the one named, or the one the lookup every
 * command makes settles on, asking for Tailwind rather than Rainbow Index — so a
 * project's entry is found wherever `build` would find it. Stops, with
 * RI-1624, when there is none.
 */
function tailwindEntry(named: string | undefined, { cwd, out: report }: CliContext): string {
	// A Tailwind entry, in place of activation: read to be rewritten, not compiled.
	const entry = stylesheetToRewrite(cwd, report, { named, accepts: isTailwindEntry });
	if (entry !== null) return entry;
	throw stop(
		"RI-1624",
		'No Tailwind CSS entry found. Looked for a stylesheet with `@import "tailwindcss"` ' +
			"or `@theme` where frameworks keep their entry (src/index.css, app/globals.css, " +
			`app/app.css, resources/css/app.css, …) and ${CSS_ENTRY_WALK.maxDepth} folders deep.\n` +
			"Point at it with --css <file>.",
	);
}

/** How a preview this command wrote, whatever it translated, is told from a person's stylesheet. */
const PREVIEW = blockComment("migrate tailwind");

/** How a report this command wrote, whatever the migration came to, is told from a person's. */
const REPORT = markdownTitle(REPORT_TITLE);

/** The preview: the translation, under a header saying whose file it is and what it is for. */
function previewOf(css: string, shownEntry: string): string {
	// The mark opens the file. A byte-order mark after it would read as a
	// character of the stylesheet, so the translation's is dropped; a `@charset`
	// after it is inert, which is harmless in a file written as UTF-8.
	const header = PREVIEW.header({
		from: `${shownEntry}, as a preview`,
		// Not the theme's DO_NOT_EDIT: what replaces a preview is `--write`.
		note: `Don't edit it: re-run with --write to apply the translation to ${shownEntry}.`,
	});
	return `${header}\n${stripBOM(css)}`;
}

/**
 * What migrating takes: the translation written beside the entry — or over it,
 * the original kept beside it, with `--write` — and `migration-report.md`, with
 * a summary said before and after them.
 *
 * The preview and the report are the command's own files, so a file of a
 * person's where either goes is kept as `.bak` first (`generatedFile`). The
 * entry is the person's own, so `--write` keeps it by a rule of its own: as
 * `.tailwind.bak`, whatever it holds.
 */
export async function planMigration(opts: MigrateOptions, context: CliContext): Promise<Plan> {
	const { cwd } = context;
	const entry = tailwindEntry(opts.cssFile, context);
	const shownEntry = context.show(entry);
	const original = await context.readFound(entry);
	const detection = detectTailwind({
		css: original,
		packageJson: context.project().manifest,
		files: readdirSync(cwd, { withFileTypes: true })
			.filter((e) => e.isFile())
			.map((e) => e.name),
	});
	const refused = notAV4Entry(shownEntry, original, detection);
	if (refused !== null) throw stop("RI-1624", refused);

	// Tailwind resolves `@source` from the stylesheet and Rainbow Index from the
	// project root, so the translation needs to know where the one sits in the other.
	const authored = await scanAuthoredClasses(opts.globs, context);
	const result = migrateTailwindCSS(original, {
		entry: shownEntry,
		usesKeyframesElsewhere: animatedByImports(original, entry, context.imports),
	});
	const check = checkClasses(result.css, { from: entry, imports: context.imports }, authored);

	const reportPath = join(cwd, "migration-report.md");
	const preview = join(dirname(entry), `${basename(entry, ".css")}.rainbowindex.css`);
	// The backup is the only copy of the original, so it is created, never
	// replaced: one already there stops the command before the entry is touched.
	const backup = `${entry}.tailwind.bak`;
	const migrated: FileEdit = opts.write
		? {
				path: entry,
				content: result.css,
				said: [wrote(context.show(backup)), wrote(context.show(entry))],
				backup: {
					path: backup,
					taken: diagnostic(
						"RI-1604",
						`${context.show(backup)} already exists, and it may be the only copy of an earlier original. Nothing was written. Move it aside and run again.`,
					),
				},
			}
		: await generatedFile(context, preview, previewOf(result.css, shownEntry), PREVIEW);

	return plan({
		notes: [...summary(shownEntry, result, check).map(plain), plain("")],
		edits: [
			migrated,
			await generatedFile(
				context,
				reportPath,
				buildReport({ entry: shownEntry, detection, result, check }),
				REPORT,
			),
		],
		after: [
			plain(""),
			{
				done: opts.write
					? "Applied. The original is beside it as *.css.tailwind.bak."
					: "Nothing was overwritten. Re-run with --write to apply.",
				planned: "Dry run: nothing was written.",
			},
		],
	});
}
