/**
 * The migrator's questions to the engine: what migrated text means once the
 * compiler reads it. Asking is how the translation stays honest, and every
 * step asks here, of the real engine:
 *
 * - a shadow size is the body the engine emits for the family's arbitrary
 *   utility (shadows.ts), asked under the theme an entry with no directives
 *   resolves to;
 * - a `@font` entry is what the resolver says of it (theme-place.ts);
 * - a `@custom-variant` is what the compiler reads a `@custom` as, and one a
 *   built-in answers is compared with that built-in (variants.ts).
 *
 * A directive question is asked by printing the text the migrated file will
 * hold (print.ts) and resolving it, rather than by assembling a theme by hand
 * that has to track every field the resolver fills.
 */

import { isBuiltInVariant, resolveVariant } from "../cascade/variants.js";
import { compileCustomVariant } from "../cascade/variants/custom.js";
import {
	type AppliedVariants,
	applyVariantWrappers,
	type VariantWrapper,
} from "../cascade/wrappers.js";
import type { Declaration as CSSDeclaration } from "../css/rule-body.js";
import type { Diagnostic } from "../diagnostics.js";
import { parseCustomVariantDirective } from "../directives/custom.js";
import { extractDirectives } from "../directives/extract.js";
import { resolveDirectives } from "../directives/resolver.js";
import { collect, DISCARD } from "../report.js";
import type { DarkVariantStrategy } from "../theme/dark-mode.js";
import type { CustomVariant, ResolvedTheme } from "../theme/resolved-theme.js";
import { resolveUtility } from "../utilities/index.js";
import { parseUtility } from "../utilities/parser.js";
import { encodeArbitraryValue } from "../vocabulary/rule-text.js";
import type { Bucket, Entry } from "./model.js";
import { printBucket, printDarkBlock, printScaleEntry, printSourceBlock } from "./print.js";
import { PRESET_BREAKPOINTS } from "./preset-scales.js";

let empty: ResolvedTheme | undefined;

/**
 * The theme an entry with no directives resolves to, which a question about a
 * value alone is asked under. Built on first use: a translation that asks
 * nothing of the engine never builds it.
 */
function resolvedEmptyTheme(): ResolvedTheme {
	empty ??= resolveDirectives([]);
	return empty;
}

/** Directive `text` as the compiler resolves it, and what the resolver said about it. */
function resolveDirectiveText(text: string): {
	readonly theme: ResolvedTheme;
	readonly said: readonly Diagnostic[];
} {
	const said = collect();
	const theme = resolveDirectives(extractDirectives(text, DISCARD), said);
	return { theme, said: said.found };
}

/**
 * The declarations the engine emits for `utility-[value]`, the arbitrary form
 * of a utility, in emission order: null when the class is not one, or emits
 * nothing for the value.
 */
export function arbitraryUtilityBody(
	utility: string,
	value: string,
): readonly CSSDeclaration[] | null {
	// The question is only what the class emits; a value it cannot read emits
	// nothing, which answers it.
	const result = resolveUtility(
		parseUtility(`${utility}-[${encodeArbitraryValue(value)}]`),
		resolvedEmptyTheme(),
		DISCARD,
	);
	return result === null || result.declarations.length === 0 ? null : result.declarations;
}

/** What the resolver says of `name`'s entry in `@<directive>`, read alone as the migrated file writes it. */
export function saidOfEntry(directive: string, name: string, entry: Entry): readonly Diagnostic[] {
	return resolveDirectiveText(printBucket(`@${directive}`, new Map([[name, entry]]))).said;
}

/** The variant a `@custom` statement declares, read as the compiler reads it, or null where it refuses it. */
export function declaredCustomVariant(statement: string): CustomVariant | null {
	const [directive] = extractDirectives(statement, DISCARD);
	return directive?.type === "custom"
		? parseCustomVariantDirective(directive.body, directive.modifier, DISCARD)
		: null;
}

/**
 * The theme a variant name is asked of in the migrated entry, as the compiler
 * resolves the text that decides it: the preset's breakpoints and then the
 * file's own `@breakpoint` block, removals included; the `@color dark` setting;
 * and the file's own `@custom` statements, which a prefix family reads after
 * its prefix (`group-stylus` is the built-in `group-` test of a `stylus`
 * declared beside it).
 */
export interface VariantProbe {
	readonly theme: ResolvedTheme;
}

/** The {@link VariantProbe} of a migrated entry with `breakpoints`, `dark` and the `@custom` statements `customs`. */
export function variantProbe(
	breakpoints: Bucket | undefined,
	dark: DarkVariantStrategy | null,
	customs: readonly string[],
): VariantProbe {
	const text = [
		printSourceBlock(
			"@breakpoint",
			[...PRESET_BREAKPOINTS].map(([name, value]) => printScaleEntry(name, value)),
		),
		breakpoints === undefined ? "" : printBucket("@breakpoint", breakpoints),
		dark?.kind === "selector" ? printDarkBlock(dark.selector) : "",
		...customs,
	].join("\n");
	return { theme: resolveDirectiveText(text).theme };
}

/** Whether a built-in variant answers `name` in the migrated entry, where it is asked before any `@custom`. */
export function builtInAnswers(name: string, probe: VariantProbe): boolean {
	return isBuiltInVariant(name, probe.theme);
}

/** Whether two applications of a variant put a rule under the same selector and the same at-rules. */
function sameApplied(a: readonly AppliedVariants[], b: readonly AppliedVariants[]): boolean {
	return (
		a.length === b.length &&
		a.every(
			(branch, index) =>
				branch.selector === b[index].selector &&
				branch.startingStyle === b[index].startingStyle &&
				branch.atRules.length === b[index].atRules.length &&
				branch.atRules.every((atRule, at) => atRule === b[index].atRules[at]),
		)
	);
}

/** Whether two wrappers do the same to a rule, or are both missing. */
function sameEffect(a: VariantWrapper | null, b: VariantWrapper | null): boolean {
	if (a === null || b === null) return a === b;
	return sameApplied(applyVariantWrappers("&", [a]), applyVariantWrappers("&", [b]));
}

/** Whether the built-in that answers `name` does to a rule what the file's own `variant` does. */
export function builtInDoesTheSame(
	name: string,
	variant: CustomVariant,
	probe: VariantProbe,
): boolean {
	const own = compileCustomVariant(variant);
	return sameEffect(resolveVariant(name, probe.theme), "wrapper" in own ? own.wrapper : null);
}
