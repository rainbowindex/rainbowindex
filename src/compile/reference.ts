/**
 * Compiling a stylesheet that consumes the theme without declaring it: the
 * `@reference` feature.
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
 * `./tokens.css` the entry itself `@import`s. There is no scan of the project's
 * sources here, because nothing this emits depends on which classes the app uses.
 */

import { parseFileDisables } from "../directives/suppress.js";
import type { Project } from "../project/node/project.js";
import type { ImportResolver } from "../project/resolver.js";
import type { Stylesheet } from "../project/stylesheet.js";
import { replay } from "../report.js";
import { DiagnosticSink } from "../sink.js";
import type { StylesheetCompilation } from "./compilation.js";
import { referencedTheme } from "./reference-theme.js";
import { generateReferencedTokens } from "./reference-tokens.js";
import { staged } from "./stages.js";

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
 * `isEntry` is the question) — against the theme it names, read through
 * `imports`, the resolver of the pass it is compiled in. `authored` is the file's
 * own source, before a bundler inlined its imports: `sheet` itself where none did.
 * Synchronous: every read it makes is, and the project already holds the entry.
 */
export function compileReferencingStylesheet(
	sheet: Stylesheet,
	authored: Stylesheet,
	project: Project,
	imports: ImportResolver,
): ReferencingCompilation {
	const { theme, files, problems, themeRead, carried, entry } = referencedTheme(
		sheet,
		authored,
		project,
		imports,
	);
	// The file's own `ri-disable` comments are the whole suppression surface here:
	// a `ri-disable-next-line` guards a directive, and this stylesheet declares
	// none. What reading them raises is said first, under the suppression it read,
	// then the theme's problems (COMPILE_ORDER, compile/stages.ts).
	const stages = staged("referencing");
	replay(problems, stages.at("theme"));
	const sink = new DiagnosticSink(parseFileDisables(sheet.text, stages.at("comments")));
	stages.sayTo(sink);
	return {
		kind: "referencing",
		theme,
		sink,
		imports: files,
		tokens: (css) => generateReferencedTokens(theme, css, sink, { themeRead, carried, entry }),
	};
}
