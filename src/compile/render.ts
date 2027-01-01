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

import { readLead } from "../css/imports.js";
import { compileCSSFunctions } from "../theme/tokens/functions.js";
import type { Diagnostic } from "../diagnostics.js";
import { type CompileInput, compileClasses } from "../engine/index.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { Report } from "../report.js";
import { DiagnosticSink } from "../sink.js";
import { assembleStylesheet } from "./assembly.js";
import { type Section, sectionTexts } from "./layers.js";
import { staged } from "./stages.js";
import { appliedClassNames } from "./stylesheet-apply.js";

/**
 * What a caller decides about a render, each left out for its default
 * ({@link settleRender}): the editor's render takes these, and an entry's
 * compile hands its own on the same way.
 */
export interface RenderInput extends CompileInput {
	/**
	 * The project's own CSS, with RI directives already removed (the entry's
	 * `stripRIDirectives` does that). Its CSS functions are compiled, it is
	 * read for `var(--color-…)` and friends before assembly, so a token only
	 * the user's CSS names survives pruning, and it is written after the
	 * generated sections but for its lead, which goes above them
	 * ({@link printed}) — the same order a real build emits.
	 */
	readonly userCSS: string;
	/**
	 * Whether to compile the Rainbow Index CSS functions (`--theme()`,
	 * `--spacing()`, `--alpha()`) in `userCSS`. On by default; `compileProject`'s
	 * option of the same name turns it off.
	 */
	readonly processCssFunctions: boolean;
	/** What the entry's diagnostics call it, where that is not its path. */
	readonly label?: string;
}

/**
 * The editor's choices for a render: {@link RenderInput}'s, each optional (and
 * writable, as a caller's options object is), with the authored classes named
 * as a set.
 */
export type RenderStylesheetOptions = {
	-readonly [Choice in keyof Pick<
		RenderInput,
		"userCSS" | "processCssFunctions"
	>]?: RenderInput[Choice];
} & {
	/**
	 * Classes the user wrote by hand, when that is a subset of `classNames`.
	 * Diagnostics that would be noise for a generated class — an unknown
	 * utility inside a scanned template literal, say — are raised only for
	 * these. Omit to treat every class as authored.
	 */
	authoredClassNames?: ReadonlySet<string>;
};

/** A rendered stylesheet as a build emits it: what every public result of a render carries. */
export interface PrintedStylesheet {
	/** The generated sections and `userCSS`, joined as a build would emit them: {@link printed}. */
	css: string;
	/** Generated output only, in canonical section order. */
	sections: string[];
	/** `userCSS` after `--ri-*` CSS functions were compiled, or "". */
	userCSS: string;
}

export interface RenderedStylesheet extends PrintedStylesheet {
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
	{ authoredClassNames, ...choices }: RenderStylesheetOptions = {},
	sink: DiagnosticSink = new DiagnosticSink(),
): RenderedStylesheet {
	const input = settleRender({ ...choices, authored: authoredClassNames });
	const rendered = renderInto(theme, classNames, input, sink);
	return { ...printed(rendered), diagnostics: sink.diagnostics };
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

/** What {@link renderInto} made: the generated sections, each with its kind, the user CSS, and every class it compiled. */
export interface Rendered {
	readonly sections: readonly Section[];
	/** `userCSS` after its CSS functions were compiled, or "". */
	readonly userCSS: string;
	/** The classes handed in, and those the user CSS's `@apply` names. */
	readonly classNames: ReadonlySet<string>;
}

/**
 * `rendered` as a build emits it, a blank line apart: the sections, then the
 * user CSS, but for what CSS reads only ahead of every rule. The user CSS's
 * lead — its `@charset`, its `@import`s, a `@layer` order, a `@namespace` — goes
 * above the sections, as the PostCSS plugin leaves it (`prependGenerated`,
 * integrations/postcss/tree.ts), and the fonts' own `@import`s right after the
 * project's: below a rule or a `@namespace`, a browser drops an `@import`.
 */
export function printed({ sections, userCSS }: Rendered): PrintedStylesheet {
	const lead = readLead(userCSS);
	const css = [
		lead.imports,
		...sectionTexts(sections.filter(({ kind }) => kind === "imports")),
		lead.statements,
		...sectionTexts(sections.filter(({ kind }) => kind !== "imports")),
		lead.rest,
	];
	return {
		css: css.filter((text) => text !== "").join("\n\n"),
		sections: sectionTexts(sections),
		userCSS,
	};
}

/**
 * {@link renderStylesheet}, reporting to `report` — the pipeline's, so what
 * the render finds is deduplicated against, and silenced like, the analysis's
 * own — in the render's order (COMPILE_ORDER, compile/stages.ts): the user
 * CSS's own `@apply`, its functions, then assembly's problems, then the
 * compile's, though the compile runs first.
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
): Rendered {
	const stages = staged("render");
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
	return { sections, userCSS, classNames: compiled };
}
