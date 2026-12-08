/**
 * `renderStylesheet` — a theme plus a class list in, a stylesheet out.
 *
 * The pure core of the build pipeline: the entry compile finishes with it, and an
 * editor session's `render()` runs it as is, so an editor's preview and the build
 * share it — the classes the user CSS's own `@apply` names included. Both settle
 * their choices through {@link settleRender}, so they share its defaults too.
 *
 * It is the pipeline with the two steps that touch the world left out:
 *
 *   - **Fonts are not resolved.** `@font … from google` needs the Google
 *     metadata endpoint to narrow a family's weights, which is IO. The slot
 *     still emits its `@import` and its `--font-*` variable; only the weight
 *     narrowing is missing, so the sheet differs from a Node build only for a
 *     Google slot whose declared weights the provider would have trimmed. The
 *     pipeline resolves the fonts first and hands in the theme that came out.
 *   - **`@apply` is not expanded.** That rewrite is PostCSS's job — it edits
 *     the user's own rules in place — and pulling PostCSS in would double the
 *     weight of an entry that exists to stay small. An `@apply` left in
 *     `userCSS` passes through verbatim; the classes it names are compiled
 *     with the rest (compile/stylesheet-apply.ts), as a build compiles them,
 *     so every token they read survives pruning.
 *
 * Everything else — token pruning, `@property` registration, preflight,
 * `[data-theme]` overrides, rule ordering — is the production path.
 */

import { compileCSSFunctions } from "../theme/tokens/functions.js";
import type { Diagnostic } from "../diagnostics.js";
import { type CompileInput, compileClasses } from "../engine/index.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { Report } from "../report.js";
import { DiagnosticSink } from "../sink.js";
import { assembleStylesheet } from "./assembly.js";
import { RENDER_ORDER, staged } from "./stages.js";
import { appliedClassNames } from "./stylesheet-apply.js";

export interface RenderStylesheetOptions {
	/**
	 * Classes the user wrote by hand, when that is a subset of `classNames`.
	 * Diagnostics that would be noise for a generated class — an unknown
	 * utility inside a scanned template literal, say — are raised only for
	 * these. Omit to treat every class as authored.
	 */
	authoredClassNames?: ReadonlySet<string>;
	/**
	 * The project's own CSS, with RI directives already removed (the entry's
	 * `stripRIDirectives` does that). Its CSS functions are compiled, it is
	 * read for `var(--color-…)` and friends before assembly, so a token only
	 * the user's CSS names survives pruning, and it is appended to the output
	 * after the generated sections — the same order a real build emits.
	 */
	userCSS?: string;
	/**
	 * Whether to compile the Rainbow Index CSS functions (`--theme()`,
	 * `--spacing()`, `--alpha()`) in `userCSS`. On by default; `compileProject`'s
	 * option of the same name turns it off.
	 */
	processCssFunctions?: boolean;
}

export interface RenderedStylesheet {
	/** The generated sections and `userCSS`, joined as a build would emit them. */
	css: string;
	/** Generated output only, in canonical section order. */
	sections: string[];
	/** `userCSS` after `--ri-*` CSS functions were compiled, or "". */
	userCSS: string;
	/** What the render found, each once, in the order {@link renderInto} says it. */
	diagnostics: readonly Diagnostic[];
}

/**
 * Compile `classNames` against `theme` and assemble the stylesheet, with a list
 * of diagnostics of its own: the editor's render. `sink` is that list, and it
 * holds the entry's `ri-disable` comments where the caller has an entry
 * (`DiagnosticSink.fresh`).
 *
 * Pure: no filesystem, no network, and the only module-level state is memos
 * keyed by a theme or by an object a theme holds, each a pure function of its
 * key. Two calls with the same arguments return the same CSS.
 */
export function renderStylesheet(
	theme: ResolvedTheme,
	classNames: Iterable<string>,
	{ authoredClassNames, userCSS, processCssFunctions }: RenderStylesheetOptions = {},
	sink: DiagnosticSink = new DiagnosticSink(),
): RenderedStylesheet {
	const input = settleRender({ authored: authoredClassNames, userCSS, processCssFunctions });
	const rendered = renderInto(theme, classNames, input, sink);
	return {
		css: rendered.css,
		sections: rendered.sections,
		userCSS: rendered.userCSS,
		diagnostics: sink.diagnostics,
	};
}

/** What {@link renderInto} reads: each choice made, and the label a report names the entry by. */
export interface RenderInput extends CompileInput {
	/** Whether to compile the CSS functions in `userCSS` before it is read. */
	readonly processCssFunctions: boolean;
	/** What the entry's diagnostics call it, where that is not its path. */
	readonly label?: string;
}

/**
 * `choices` with what a caller left out settled: every class authored, no user
 * CSS, and its CSS functions compiled. The one place a render's defaults are
 * decided, for the editor's render and the entry compile alike.
 */
export function settleRender({
	authored = "all",
	userCSS = "",
	processCssFunctions = true,
	label,
}: Partial<RenderInput>): RenderInput {
	return { authored, userCSS, processCssFunctions, label };
}

/** {@link renderInto}'s stylesheet, and every class it compiled: those handed in and those `@apply` names. */
export interface RenderedClasses extends Omit<RenderedStylesheet, "diagnostics"> {
	readonly classNames: ReadonlySet<string>;
}

/**
 * {@link renderStylesheet}, reporting to `report` — the pipeline's, so what
 * the render finds is deduplicated against, and silenced like, the analysis's
 * own — in RENDER_ORDER (compile/stages.ts): the user CSS's own `@apply`, its
 * functions, then assembly's problems, then the compile's, though the compile
 * runs first.
 *
 * The classes compiled are `classNames` and what the user CSS's `@apply`
 * names: a class written in `@apply` is authored by definition, so it joins
 * the authored set too, which is copied because the caller's is read-only.
 */
export function renderInto(
	theme: ResolvedTheme,
	classNames: Iterable<string>,
	input: RenderInput,
	report: Report,
): RenderedClasses {
	const stages = staged(RENDER_ORDER);
	const given = input.userCSS;
	const compiled = new Set(classNames);
	const authored = input.authored === "all" ? "all" : new Set(input.authored);
	for (const cls of appliedClassNames(given, theme, stages.at("apply"), input.label)) {
		compiled.add(cls);
		if (authored !== "all") authored.add(cls);
	}
	const userCSS = input.processCssFunctions
		? compileCSSFunctions(given, theme, stages.at("functions"))
		: given;
	// The compile reads the user's CSS as demand: the token layer prunes to what
	// the build demands, and a `var(--color-brand-500)` written by hand is
	// demand like any other.
	const compilation = compileClasses(compiled, theme, { authored, userCSS }, stages.at("compile"));
	const sections = assembleStylesheet(compilation, theme, stages.at("assembly"));
	stages.sayTo(report);

	return {
		css: userCSS ? [...sections, userCSS].join("\n\n") : sections.join("\n\n"),
		sections,
		userCSS,
		classNames: compiled,
	};
}
