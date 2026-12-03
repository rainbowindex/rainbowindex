/**
 * Engine — compile utility class names into CSS.
 *
 * Flow: class names → parse → resolve → place → print → sort. One class's
 * compile, and the memo every compile replays, is engine/class-entry.ts's; its
 * rule text is engine/rule-printer.ts's. This file runs the loop over a class
 * list and gathers what the classes and the user's CSS need.
 */

import {
	createTokenUsage,
	mergeTokenUsage,
	recordTokenReferences,
	type TokenUsage,
} from "../theme/token-refs.js";
import { classTokens } from "../chars.js";
import { type Diagnostic, stop } from "../diagnostics.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { createRi } from "../merge/index.js";
import { compareCodeUnits } from "../text.js";
import type { SlotRegistration } from "../utilities/slots.js";
import type { Report } from "../report.js";
import { DiagnosticSink } from "../sink.js";
import { compareRules, type OrderedRule } from "../cascade/ordering.js";
import { type CompiledRule, compileClassMemo } from "./class-entry.js";
import { SUPPORT_BLOCKS, type SupportBlock } from "./support-blocks.js";
import { createThemeSnapshot } from "./theme-snapshot.js";

/**
 * What a compile produced, and every token its rules read. Besides the two
 * color sets, there is one `used*` set per token family (`usedTextSizes`,
 * `usedFonts`, `usedShadows` and the rest), named in `TOKEN_FAMILIES`.
 */
export interface CompiledClasses extends TokenUsage {
	/** All compiled CSS rules. */
	rules: CompiledRule[];
	/**
	 * The engine's own @keyframes blocks the rules need: the blocks of the
	 * support rows (engine/support-blocks.ts) the rules and the user CSS
	 * matched, in table order. A theme animation's keyframes are not here: they
	 * follow its `--animate-*` variable, which the token layer writes.
	 */
	keyframes: string[];
	/**
	 * The engine's own `@property` registrations the rules need — the same
	 * rows' — in table order; assembly prints each as its `@property` rule.
	 */
	registrations: SlotRegistration[];
}

/** What `compile()` returns: {@link CompiledClasses}, with what it found. */
export interface CompilationResult extends CompiledClasses {
	/** What the compilation found, in order, each once. */
	diagnostics: Diagnostic[];
}

/** What `compile()` reads besides the class list and the theme. */
export interface CompileOptions {
	/**
	 * The classes the user wrote by hand (`@source inline`, `@apply`, a
	 * caller-supplied list), when that is a subset of the class list.
	 * Diagnostics that would be noise for a scanned token — RI-1002 for an
	 * unresolved arbitrary value — are raised only for these. Omit it to treat
	 * every class as authored, which is right for a caller that assembled the
	 * list itself.
	 */
	readonly authored?: ReadonlySet<string>;
	/**
	 * The project's own CSS, RI directives stripped and CSS functions already
	 * compiled. It is read once, after the classes: for the tokens it names
	 * (`var(--color-brand-500)` written by hand is demand like a class is) and
	 * for the support blocks its rules need.
	 */
	readonly userCSS?: string;
}

/**
 * Which of a compile's classes were written by hand: every one — a list the
 * caller assembled itself — or these, the rest being scanned text.
 */
export type Authored = "all" | ReadonlySet<string>;

/** {@link CompileOptions} settled: each choice made, none left to a default. */
export interface CompileInput {
	readonly authored: Authored;
	/** The project's own CSS as {@link CompileOptions.userCSS} says, or "" for none. */
	readonly userCSS: string;
}

/** `options` with what a caller left out settled: every class authored, and no user CSS. */
function settled({ authored, userCSS = "" }: CompileOptions): CompileInput {
	return { authored: authored ?? "all", userCSS };
}

/**
 * Compile a class list: each class once, replaying the per-theme memo, the rules
 * sorted deterministically, and the user's CSS read as demand of its own. What it
 * finds goes to `report`, repeats included, and the report's policy decides what
 * is kept (`DiagnosticSink`).
 */
export function compileClasses(
	classNames: Iterable<string>,
	theme: ResolvedTheme,
	{ authored, userCSS }: CompileInput,
	report: Report,
): CompiledClasses {
	// A bare string is iterable per-character, so it is read as a class list
	// instead of compiling nothing, split as a class attribute is: on ASCII
	// whitespace, as `ri()` and `@apply` split one too (`classTokens`).
	const list = typeof classNames === "string" ? classTokens(classNames) : classNames;
	if (list == null || typeof list[Symbol.iterator] !== "function") {
		throw stop(
			"RI-2008",
			`compile() got a class list that isn't iterable (${typeof classNames}). Pass an iterable or a string.`,
		);
	}
	if (!theme || typeof theme !== "object") {
		throw stop(
			"RI-2007",
			`compile() got a theme that isn't an object (${typeof theme}). Pass a ResolvedTheme.`,
		);
	}
	const result: CompiledClasses = Object.assign(createTokenUsage(), {
		rules: [],
		keyframes: [],
		registrations: [],
	});

	const seen = new Set<string>();
	const support = new Set<SupportBlock>();
	/** The entries that have a rule, which hold the key the rules are sorted by. */
	const ruled: Array<OrderedRule & { readonly rule: CompiledRule }> = [];

	for (const raw of list) {
		if (seen.has(raw)) continue;
		seen.add(raw);

		const entry = compileClassMemo(raw, theme);

		// Replay the entry into this compilation's mutable containers: the
		// memoized containers themselves are never handed out.
		const recorded = entry.recorded;
		if (recorded !== null) {
			for (const found of recorded.diagnostics) report.report(found);
			mergeTokenUsage(result, recorded);
		}
		if (entry.kind === "rule") {
			ruled.push(entry);
			for (const block of entry.support) support.add(block);
		} else if (
			// An unresolved arbitrary value is a typo worth reporting only when the
			// author wrote the class. Scanning reads whole files, prose comments
			// included, where a bracket token like `min-[437px]` is just text.
			entry.kind === "unknown-utility" &&
			entry.arbitraryWarning !== null &&
			(authored === "all" || authored.has(raw))
		) {
			report.report(entry.arbitraryWarning);
		}
	}

	// The emitted order (cascade key, then selector), so scan/glob order never
	// reaches the output. Two rules it leaves equal break on their text.
	ruled.sort((a, b) => compareRules(a, b) || compareCodeUnits(a.rule.css, b.rule.css));
	for (const { rule } of ruled) result.rules.push(rule);

	// The user's own CSS is demand like a class is: a `var(--text-lg)` written
	// by hand keeps the token in `:root`, and a gradient written by hand (or
	// left by `@apply`) needs the same `@property` scaffolding a class does.
	// It is asked what a rule's text is asked, of every row that reads it
	// (`ignoresUserCSS`).
	if (userCSS) {
		recordTokenReferences(userCSS, result);
		for (const block of SUPPORT_BLOCKS) {
			if (!block.ignoresUserCSS && block.wantedByRule(userCSS)) support.add(block);
		}
	}

	// The matched rows' blocks, in table order, whichever surface matched them.
	for (const block of SUPPORT_BLOCKS) {
		if (!support.has(block)) continue;
		result.keyframes.push(...block.keyframes);
		result.registrations.push(...block.registrations);
	}

	return result;
}

/**
 * Create an isolated compiler instance for SSR / concurrent-compilation
 * environments. Returns a `compile()` function and a `createRi()` that
 * produces a merge function bound to the latest compilation's theme, and builds
 * that theme's merge snapshot when it is asked for one.
 *
 * **Isolation scope:** the latest theme is per instance. What is shared across
 * instances is keyed by theme object or by an object a theme holds, and
 * read-only once built: the per-class compile memo, the variant memo and the
 * theme's merge snapshot, each a pure function of its key.
 * `analyzeProjectCSSMemo` (compile/analyze.ts) states the contract that makes
 * that sound. Nothing `compile()` returns aliases them, so a result may be
 * mutated freely. The pipeline resolves Google Fonts metadata before `compile()`
 * runs, and what is handed in here is the resulting theme.
 *
 * @example
 * ```ts
 * import { createCompiler } from "rainbowindex";
 *
 * const compiler = createCompiler();
 * const result = compiler.compile(classNames, theme);
 * const ri = compiler.createRi();
 * ```
 */
export function createCompiler(): {
	compile: (
		classNames: Iterable<string>,
		theme: ResolvedTheme,
		options?: CompileOptions,
	) => CompilationResult;
	createRi: () => ReturnType<typeof createRi>;
} {
	let latest: ResolvedTheme | null = null;

	return {
		compile(
			classNames: Iterable<string>,
			theme: ResolvedTheme,
			options: CompileOptions = {},
		): CompilationResult {
			const sink = new DiagnosticSink();
			const compiled = compileClasses(classNames, theme, settled(options), sink);
			latest = theme;
			return { ...compiled, diagnostics: [...sink.diagnostics] };
		},

		createRi() {
			return createRi(latest === null ? undefined : createThemeSnapshot(latest));
		},
	};
}
