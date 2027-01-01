/**
 * The theme a referencing stylesheet expands against: the stylesheets its own
 * `@reference` at-rules name, read through the resolver of the pass that asks,
 * or, when it names none, the project's CSS entry as the project holds it,
 * found by the lookup every command runs, so a project has one theme whichever
 * surface asks. The lookup answers from the candidate paths first and falls
 * back to a bounded walk, and what that walk misses is what `@reference` is for.
 *
 * Its diagnostics: RI-1615 (no theme to expand against) and RI-1616 (a
 * `@reference` that does not resolve).
 */

import { hasEntryActivation, readReferenceTargets } from "../directives/activation.js";
import { REFERENCE_DIRECTIVE } from "../directives/names.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { entrySheetOf } from "../project/entry-lookup.js";
import { inlineDirectiveImports } from "../project/imports.js";
import type { Project } from "../project/node/project.js";
import { type ImportResolver, isImportMiss, lookUpImport } from "../project/resolver.js";
import { specifierFile } from "../project/specifiers.js";
import type { Stylesheet } from "../project/stylesheet.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { referencedThemeOf } from "./analyze.js";

/**
 * The project's entry, when a file's `@reference` named a different stylesheet.
 * A token both themes declare is emitted by the file at zero specificity, so the
 * entry's `:root` is what the page renders and the referenced value is not the
 * one that applies (RI-1618).
 */
export interface ReferencedEntry {
	readonly theme: ResolvedTheme;
	/** The entry's path, named by the diagnostic. */
	readonly path: string;
	/** The `@reference` target that named the other stylesheet. */
	readonly target: string;
}

/** Where a referencing stylesheet's theme comes from, and what looking for it raised. */
interface ThemeSource {
	/** Each stylesheet's text, its `@import`s inlined: none when there was nothing to read. */
	readonly texts: readonly string[];
	/** The files those texts were read from. */
	readonly files: readonly string[];
	readonly problems: readonly Diagnostic[];
	/** The last `@reference` target that resolved, which RI-1618 names, or null for the project's own entry. */
	readonly lastNamed: string | null;
}

/**
 * The stylesheets a file's `@reference` at-rules name, each with its own
 * `@import`s inlined, so a theme kept in `./tokens.css` or in a package preset is
 * read. The inliner's warnings (RI-1041, RI-1043, …) belong to that stylesheet's
 * compile, which reports them once, so they are not repeated here for each
 * stylesheet that references it.
 */
function namedSource(
	targets: readonly string[],
	from: string | undefined,
	imports: ImportResolver,
): ThemeSource {
	const texts: string[] = [];
	const files: string[] = [];
	const problems: Diagnostic[] = [];
	let lastNamed: string | null = null;
	for (const target of targets) {
		const resolved = lookUpImport(imports, specifierFile(target), from);
		if (isImportMiss(resolved)) {
			problems.push(
				diagnostic(
					"RI-1616",
					`@${REFERENCE_DIRECTIVE} "${target}" didn't resolve${
						from === undefined ? "" : ` from ${from}`
					}, so its theme wasn't read and @apply used the built-in defaults. Correct the path, or install the package.`,
				),
			);
			continue;
		}
		lastNamed = target;
		const inlined = inlineDirectiveImports(resolved.content, {
			resolve: imports,
			from: resolved.path,
		});
		files.push(resolved.path, ...inlined.files);
		texts.push(inlined.css);
	}
	return { lastNamed, texts, files, problems };
}

/** Where `sheet` reads its theme from: what it names, through `imports`, or the project's entry. */
function themeSourceOf(sheet: Stylesheet, project: Project, imports: ImportResolver): ThemeSource {
	const { text, path: from } = sheet;
	const { root } = project;
	const entrySheet = entrySheetOf(project.lookup);
	const named = readReferenceTargets(text).map(({ target }) => target);
	if (named.length > 0) return namedSource(named, from, imports);
	if (entrySheet !== null) {
		return {
			lastNamed: null,
			texts: [entrySheet.inlined.css],
			files: [entrySheet.path, ...entrySheet.inlined.files],
			problems: [],
		};
	}
	return {
		lastNamed: null,
		texts: [],
		files: [],
		problems: [
			diagnostic(
				"RI-1615",
				`${from ?? "A stylesheet"} applies classes but declares no theme, and no Rainbow Index CSS entry was found under ${root} to expand them against, so @apply used the built-in defaults. Name the entry here: \`@${REFERENCE_DIRECTIVE} "./styles.css";\`.`,
			),
		],
	};
}

/** The theme a referencing stylesheet expands against, and where it came from. */
export interface ReferencedTheme {
	readonly theme: ResolvedTheme;
	/** The stylesheets the theme was read from. */
	readonly files: readonly string[];
	/** What the file's own `@import`s could not read, then what finding its theme raised. */
	readonly problems: readonly Diagnostic[];
	/**
	 * Whether a theme stylesheet was read. Without one nothing else in the bundle
	 * declares what an entry writes for every project, so the file's own tokens
	 * have to.
	 */
	readonly themeRead: boolean;
	/**
	 * The theme of the entry the bundle carries beside this file, which declares
	 * what an entry writes for every project: the project's own, or, where the
	 * lookup found none, the one `@reference` names. Null when nothing carries one:
	 * no theme stylesheet was read, or the entry was inlined into this file
	 * ({@link entryInlined}).
	 */
	readonly carried: ResolvedTheme | null;
	/** The project's entry, when the file named a different stylesheet. */
	readonly entry: ReferencedEntry | null;
}

/**
 * Whether the entry's text is inside `sheet` instead of beside it: the file as
 * its author wrote it, `authored`, imports the entry, and the text in hand does
 * not any more. Vite inlines every `@import` before the plugin runs, so the
 * at-rule a bundler would have resolved the compiled entry through is gone, and
 * an app that links only this file has no entry in its bundle.
 */
function entryInlined(sheet: Stylesheet, authored: Stylesheet, { lookup }: Project): boolean {
	const entry = entrySheetOf(lookup);
	if (entry === null || sheet.text === authored.text) return false;
	return (
		authored.relation.imported.includes(entry.path) && !sheet.relation.imported.includes(entry.path)
	);
}

/**
 * The theme of `sheet`, whose source before any bundler inlined into it is
 * `authored`. Its own `@import`s are reported here because nothing else
 * reads them: a referencing stylesheet's theme comes from somewhere else, and an
 * `@import` left in place is why this file turned out to be a referencing one.
 *
 * A file that adds a `@utility` or a `@custom` of its own reads on top of the
 * referenced theme, last-winning, so its `@apply` can resolve what it just
 * declared. A plain CSS module adds nothing, so it keys {@link referencedThemeOf} on the
 * referenced text alone and every module in a project shares one theme object.
 * Several `@reference` at-rules read as one theme, later ones winning, which is
 * how the entry's own `@import`s merge.
 */
export function referencedTheme(
	sheet: Stylesheet,
	authored: Stylesheet,
	project: Project,
	imports: ImportResolver,
): ReferencedTheme {
	const source = themeSourceOf(sheet, project, imports);
	const texts = hasEntryActivation(sheet.text) ? [...source.texts, sheet.text] : source.texts;
	const entry =
		source.lastNamed === null ? null : otherEntry(source.files, source.lastNamed, project);
	const themeRead = source.texts.length > 0;
	const carries = themeRead && !entryInlined(sheet, authored, project);
	return {
		theme: referencedThemeOf(texts.join("\n")),
		files: source.files,
		problems: [...sheet.inlined.diagnostics, ...source.problems],
		themeRead,
		carried: carries ? (entry?.theme ?? referencedThemeOf(source.texts.join("\n"))) : null,
		entry,
	};
}

/** The project's entry, unless the file's targets already read it. */
function otherEntry(
	files: readonly string[],
	target: string,
	{ lookup }: Project,
): ReferencedEntry | null {
	const entrySheet = entrySheetOf(lookup);
	if (entrySheet === null || files.includes(entrySheet.path)) return null;
	return { theme: referencedThemeOf(entrySheet.inlined.css), path: entrySheet.path, target };
}
