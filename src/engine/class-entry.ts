/**
 * One class compiled against a theme — its rule, or why it has none — and the
 * per-theme memo the compile loop replays and the class inspector reads.
 *
 * A class resolves through resolveClass, is placed under each branch of its
 * variants by placeUnderBranch, and is printed as rule text (engine/rule-printer.ts).
 * What it reported and which tokens its rule reads are captured with it, so a
 * replay gives each compile what the class gave the first time.
 */

import { escapeSelector } from "../css/escape.js";
import {
	createTokenUsage,
	type ReadonlyTokenUsage,
	recordTokenReferences,
} from "../theme/tokens/token-refs.js";
import type { Diagnostic } from "../diagnostics.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { perThemeCache } from "../memo.js";
import type { CSSDeclaration } from "../utilities/result.js";
import { resolveUtility } from "../utilities/index.js";
import { parseUtility } from "../utilities/parser.js";
import type { ParsedUtility } from "../utilities/result.js";
import { unresolvedArbitraryWarning } from "./arbitrary-warning.js";
import { collect } from "../report.js";
import { type CascadeKey, compareRules } from "../cascade/ordering.js";
import { resolveClass, unresolvedInMarkup } from "../cascade/resolve-class.js";
import { resolveVariantStack } from "../cascade/variants.js";
import {
	type AppliedVariants,
	applyVariantWrappers,
	placeUnderBranch,
	type VariantWrapper,
} from "../cascade/wrappers.js";
import { compareCodeUnits } from "../text.js";
import { printRule } from "./rule-printer.js";
import { SUPPORT_BLOCKS, type SupportBlock } from "./support-blocks.js";

/**
 * One class's rule. Rules emit in cascade order, then selector order
 * (`compareRules`, cascade/ordering.ts), by a key the memo entry holds
 * ({@link CascadeKey}) and no rule publishes.
 */
export interface CompiledRule {
	/** The rule's selector: the escaped class under the first branch of its variants. */
	selector: string;
	/** The whole rule: each branch of its variants, inside the at-rules they wrap around it. */
	css: string;
}

/** What one class reported and which tokens its rule reads, as the memo shares them. */
export type ClassRecord = ReadonlyTokenUsage & { readonly diagnostics: readonly Diagnostic[] };

interface EntryBase {
	readonly parsed: ParsedUtility;
	/** What the class recorded, or null when it reported nothing and its rule
	 *  reads no token, which is most classes. */
	readonly recorded: ClassRecord | null;
}

/**
 * Everything compiling one class comes to, captured once per (theme, class)
 * and replayed on hits, so nothing in it is ever mutated.
 *
 * A class can be valid and ruleless: a marker (`group`, `peer/item`), or a
 * defined class that declares nothing. Each is its own case here rather than a
 * reader's to tell apart, and what every reader asks of the kinds — whether the
 * class is valid ({@link isValidEntry}), where it sorts ({@link compareEntries})
 * — is answered below, once.
 */
export type ClassCompileEntry =
	| (EntryBase & {
			readonly kind: "rule";
			readonly rule: CompiledRule;
			/** Where the rule sits in the cascade (cascade/ordering.ts). */
			readonly order: CascadeKey;
			/** Root declarations as the utility resolved them: before variant
			 *  wrapping, and before the rule's CSS functions are compiled. */
			readonly declarations: readonly CSSDeclaration[];
			/** The SUPPORT_BLOCKS rows that want the rule (`wantedByRule`). */
			readonly support: readonly SupportBlock[];
	  })
	/** A marker, or a defined class that declares nothing: valid, and ruleless (cascade/resolve-class.ts). */
	| (EntryBase & {
			readonly kind: "marker" | "empty";
			/**
			 * The selector the class shows in place of a rule: a marker's anchor, the
			 * one a `group-*` or `peer-*` variant matches on its element (`.group`);
			 * for a class that declares nothing, the selector its rule would have.
			 */
			readonly selector: string;
	  })
	| (EntryBase & {
			readonly kind: "unknown-utility";
			/** RI-1002, held back because it is only emitted for authored classes.
			 *  Kept off `recorded` so one memo entry serves both provenances. */
			readonly arbitraryWarning: Diagnostic | null;
	  })
	| (EntryBase & {
			readonly kind: "unknown-variant";
			/** The variant no theme or built-in defines. */
			readonly variant: string;
	  });

/** What a class reported and which tokens `tokenReading` reads, or null when it did neither. */
function recordOf(diagnostics: readonly Diagnostic[], tokenReading: string): ClassRecord | null {
	const tokens = createTokenUsage();
	const readsTokens = recordTokenReferences(tokenReading, tokens);
	return diagnostics.length > 0 || readsTokens ? { ...tokens, diagnostics } : null;
}

/** The class's selector under each branch of its variants. */
function branchesOf(parsed: ParsedUtility, wrappers: readonly VariantWrapper[]): AppliedVariants[] {
	return applyVariantWrappers(`.${escapeSelector(parsed.raw)}`, wrappers);
}

/**
 * Compile one class. A variant carrying an `alternate` — dark/light under the
 * appearance strategy — yields more than one branch, and the class emits one rule
 * per branch.
 */
function compileClassEntry(raw: string, theme: ResolvedTheme): ClassCompileEntry {
	const heard = collect();
	const parsed = parseUtility(raw);
	const resolved = resolveClass(parsed, theme, (p) => resolveUtility(p, theme, heard));

	if (!resolved.ok) {
		const unresolved = unresolvedInMarkup(resolved, parsed);
		if (unresolved !== null) heard.report(unresolved);
		const recorded = recordOf(heard.found, "");
		switch (resolved.reason) {
			case "unknown-variant":
				return { kind: resolved.reason, parsed, variant: resolved.variant, recorded };
			case "unknown-utility":
				return {
					kind: resolved.reason,
					parsed,
					arbitraryWarning: unresolvedArbitraryWarning(parsed),
					recorded,
				};
			case "marker":
				return { kind: "marker", parsed, selector: `.${escapeSelector(parsed.utility)}`, recorded };
			case "empty": {
				// Its variants resolved, or the class would be an unknown variant.
				const stack = resolveVariantStack(parsed.variants, theme);
				const wrappers = stack.ok ? stack.wrappers : [];
				const selector = branchesOf(parsed, wrappers)[0].selector;
				return { kind: "empty", parsed, selector, recorded };
			}
		}
	}

	const branches = branchesOf(parsed, resolved.wrappers);
	const text = printRule(
		branches.map((branch) => placeUnderBranch(resolved.result, branch)),
		theme,
		heard,
	);
	return {
		kind: "rule",
		parsed,
		rule: { selector: branches[0].selector, css: text.css },
		order: resolved.order,
		declarations: resolved.result.declarations,
		support: SUPPORT_BLOCKS.filter((block) => block.wantedByRule(text.tokenReading)),
		recorded: recordOf(heard.found, text.tokenReading),
	};
}

/**
 * Whether a class is valid: it has a rule, or it is ruleless by design — a
 * marker, or a defined class that declares nothing.
 */
export function isValidEntry(
	entry: ClassCompileEntry,
): entry is Extract<ClassCompileEntry, { kind: "rule" | "marker" | "empty" }> {
	return entry.kind === "rule" || entry.kind === "marker" || entry.kind === "empty";
}

/** Where an entry sorts before anything else is compared: see {@link compareEntries}. */
function placeOf(entry: ClassCompileEntry): number {
	return entry.kind === "rule" ? 2 : entry.kind === "marker" ? 1 : 0;
}

/**
 * The emission order of two classes. Rules sort by their cascade key, then
 * their selector (`compareRules`), then their text, so the order classes were
 * listed in never reaches the output. A class with no rule sorts before every
 * rule: first one nothing places — unknown, or declaring nothing — which keeps
 * the place it was written in, then a marker, by the anchor it puts on its
 * element. Two classes this leaves equal are one class, or two with no place.
 */
export function compareEntries(a: ClassCompileEntry, b: ClassCompileEntry): number {
	if (a.kind === "rule" && b.kind === "rule") {
		return compareRules(a, b) || compareCodeUnits(a.rule.css, b.rule.css);
	}
	if (a.kind === "marker" && b.kind === "marker") return compareCodeUnits(a.selector, b.selector);
	return placeOf(a) - placeOf(b);
}

/**
 * Per-theme, per-class compile memo. A class's compile output is a pure
 * function of (raw class, theme) — the utility/variant resolvers read no other
 * mutable state — and entries (including CompiledRule objects) are never
 * mutated after creation, so sharing them across compilations and compiler
 * instances is safe. Watch rebuilds present the same theme identity (see
 * `keptThemeAnalysis` in compile/analyze.ts) and skip re-parsing and
 * re-resolving every unchanged class.
 *
 * Steady-state size is the project's whole scanned token vocabulary, so the
 * cap sits well above it — a lower cap would clear mid-compile on every
 * rebuild and defeat the memo.
 */
export const CLASS_COMPILE_MEMO_CAP = 50_000;
const classMemoOf = perThemeCache<ResolvedTheme, string, ClassCompileEntry>(CLASS_COMPILE_MEMO_CAP);

/**
 * One class compiled against a theme, from the memo: what the compile loop
 * replays for it, and what the class inspector reads its answer off.
 */
export function compileClassMemo(raw: string, theme: ResolvedTheme): ClassCompileEntry {
	return classMemoOf(theme).getOrCreate(raw, (key) => compileClassEntry(key, theme));
}
