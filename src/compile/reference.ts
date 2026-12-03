/**
 * Compiling a stylesheet that consumes the theme without declaring it: the
 * `@reference` feature. Its theme is compile/reference-theme.ts's (RI-1615,
 * RI-1616), its tokens compile/reference-tokens.ts's (RI-1618), and a `@reference`
 * in an entry is compile/inert-reference.ts's (RI-1617).
 *
 * A CSS module — `Button.module.css`, imported from a component — is handed to
 * PostCSS on its own by every bundler. It is not the project's entry: it imports
 * no preset and declares no tokens, and the only Rainbow Index content in it is
 * the classes it applies. Compiled as an entry it would build a whole stylesheet
 * of its own out of the built-in defaults, so the project's own roles would
 * resolve to nothing (RI-1005), and the generated `:root`, preflight and base
 * would land after the entry's in the bundle, so default tokens would win over
 * the project's values across the whole app.
 *
 * So it expands against the project's theme and emits its own rules alone, with
 * the token declarations those rules read. Every stylesheet of the project but
 * the entry is compiled this way: a component that `@import`s the entry, and the
 * `./tokens.css` the entry itself `@import`s. Which stylesheets those are is the
 * question project/entry-kind.ts answers. There is no scan of the project's
 * sources here, because nothing this emits depends on which classes the app uses.
 */

import { parseFileDisables } from "../directives/suppress.js";
import type { Project } from "../project/project.js";
import type { Stylesheet } from "../project/stylesheet.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { DiagnosticSink } from "../sink.js";
import { referencedTheme } from "./reference-theme.js";
import { generateReferencedTokens } from "./reference-tokens.js";
import { collect } from "../report.js";

/**
 * What either compile of a stylesheet hands its surface — the entry's
 * (`EntryCompilation`, compile/scan.ts) or a referencing one's — so a surface
 * that runs either asks `kind` once and reads the rest the same way.
 */
export interface StylesheetCompilation {
	readonly kind: "entry" | "referencing";
	/** The theme the stylesheet compiled against. */
	readonly theme: ResolvedTheme;
	/**
	 * Where its diagnostics are, and where its surface reports what it finds
	 * after: deduplicated, and silenced by its own `ri-disable`.
	 */
	readonly sink: DiagnosticSink;
	/** The stylesheets its theme was read from, in first-visit order: dependencies of this file. */
	readonly imports: readonly string[];
}

/**
 * What the compile of a referencing stylesheet hands its surface: the theme its
 * `@apply` expands against, where its diagnostics go — the `@import`s it could
 * not read, RI-1615, RI-1616 — and the token layer its rules read.
 */
export interface ReferencingCompilation extends StylesheetCompilation {
	readonly kind: "referencing";
	/**
	 * The token declarations `css` reads — this stylesheet once `@apply` and the
	 * CSS functions have written its rules — or null when it needs none:
	 * `generateReferencedTokens` under this compile's theme, its problems and
	 * RI-1618 reported to {@link sink}.
	 */
	tokens(css: string): string | null;
}

/**
 * Compile `sheet` — a stylesheet of `project` that is not its entry (its
 * `isEntry` is the question) — against the theme it names or the project's.
 * Synchronous: every read it makes is, and the project already holds the entry.
 */
export function compileReferencingStylesheet(
	sheet: Stylesheet,
	project: Project,
): ReferencingCompilation {
	const { theme, files, problems, themeRead, entry } = referencedTheme(sheet, project);
	// The file's own `ri-disable` comments are the whole suppression surface here:
	// a `ri-disable-next-line` guards a directive, and this stylesheet declares
	// none. What reading them raises is said first, under the suppression it read,
	// then the theme's problems.
	const comments = collect();
	const suppressed = parseFileDisables(sheet.text, comments);
	const sink = new DiagnosticSink(suppressed);
	for (const found of [...comments.found, ...problems]) sink.report(found);
	return {
		kind: "referencing",
		theme,
		sink,
		imports: files,
		tokens: (css) => generateReferencedTokens(theme, css, sink, { themeRead, entry }),
	};
}
