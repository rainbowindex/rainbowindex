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
import type { Project } from "../project/project.js";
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

/** The theme stylesheets a file reads, and what looking for them raised. */
interface ThemeRead {
	/** Each stylesheet's text, its `@import`s inlined. */
	readonly texts: readonly string[];
	/** The files those texts were read from. */
	readonly files: readonly string[];
	readonly problems: readonly Diagnostic[];
}

/** Where a referencing stylesheet's theme comes from. */
type ThemeSource = ThemeRead &
	(
		| {
				/** The file's `@reference` targets, at least one of which resolved. */
				readonly kind: "named";
				/** The last target that resolved, which RI-1618 names. */
				readonly lastNamed: string;
		  }
		/** The project's entry, for a file that names no target. */
		| { readonly kind: "entry" }
		/** Nothing to read: no target resolved, or the file named none and the project has no entry. */
		| { readonly kind: "none" }
	);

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
	return lastNamed === null
		? { kind: "none", texts, files, problems }
		: { kind: "named", lastNamed, texts, files, problems };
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
			kind: "entry",
			texts: [entrySheet.inlined.css],
			files: [entrySheet.path, ...entrySheet.inlined.files],
			problems: [],
		};
	}
	return {
		kind: "none",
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
	/** The project's entry, when the file named a different stylesheet. */
	readonly entry: ReferencedEntry | null;
}

/**
 * The theme of `sheet`. Its own `@import`s are reported here because nothing else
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
	project: Project,
	imports: ImportResolver,
): ReferencedTheme {
	const source = themeSourceOf(sheet, project, imports);
	const texts = hasEntryActivation(sheet.text) ? [...source.texts, sheet.text] : source.texts;
	return {
		theme: referencedThemeOf(texts.join("\n")),
		files: source.files,
		problems: [...sheet.inlined.diagnostics, ...source.problems],
		themeRead: source.kind !== "none",
		entry: source.kind === "named" ? otherEntry(source.files, source.lastNamed, project) : null,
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
