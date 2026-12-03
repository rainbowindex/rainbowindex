/**
 * Activation detection: whether a stylesheet is Rainbow Index's, and whether
 * it is an entry.
 *
 * String scanning over the lexer and the import reader, and the directive names,
 * so IO-free consumers (the `rainbowindex/editor` entry, browser bundles) can
 * import activation checks without pulling the directive resolver — whose graph
 * reaches Node-only font machinery — into their module graph.
 * __tests__/directives/activation.test.ts holds that list.
 *
 * Every question here is answered from one walk of the text
 * ({@link activationProfile}), which a caller asking several of them of one
 * stylesheet pays for once.
 */

import { isCSSAtRuleNamed } from "../css/at-rules.js";
import { readImportTarget } from "../css/imports.js";
import type { Span } from "../css/top-level.js";
import { BoundedMap } from "../memo.js";
import { walkStylesheet } from "./at-rules.js";
import {
	APPLY_LIKE,
	CONSUMING_DIRECTIVE_NAMES,
	DIRECTIVE_NAMES_SET,
	isApplyLikeAt,
	REFERENCE_DIRECTIVE,
} from "./names.js";
import { isRIImportSpecifier } from "./package-imports.js";

/** One at-rule of a stylesheet, as activation reads it. */
interface ActivationAtRule {
	/** Its name as written, but `import` for an `@import` in any case (css/at-rules.ts' policy). */
	readonly name: string;
	/**
	 * What an `@import` or a `@reference` names, read the way css/imports.ts reads
	 * a prelude, so the two name a stylesheet in the same shapes; null for any other
	 * at-rule, and for one that names nothing readable.
	 */
	readonly target: string | null;
	/** `[start, end)` of the at-rule, from its `@` to just past what its prelude read. */
	readonly span: Span;
}

/**
 * Every at-rule in `src`, in order, outside comments and strings — the walk
 * every question below is answered from. An `@apply` is one as PostCSS reads it.
 * Held for the last text asked about: the compiler asks several of them of one
 * stylesheet in a row (compile/analyze.ts, project/entry-kind.ts).
 */
function activationProfile(src: string): readonly ActivationAtRule[] {
	return PROFILES.getOrCreate(src, (text) => {
		const found: ActivationAtRule[] = [];
		walkStylesheet(text, (name, start, nameEnd) => {
			if (APPLY_LIKE.has(name) && !isApplyLikeAt(text, name, nameEnd)) return undefined;
			const isImport = isCSSAtRuleNamed(name, "import");
			if (!isImport && name !== REFERENCE_DIRECTIVE) {
				found.push({ name, target: null, span: [start, nameEnd] });
				return undefined;
			}
			const { target, nextIndex } = readImportTarget(text, nameEnd);
			found.push({ name: isImport ? "import" : name, target, span: [start, nextIndex] });
			return undefined;
		});
		return found;
	});
}

const PROFILES = new BoundedMap<string, readonly ActivationAtRule[]>(1);

/** Whether an `@import` names the package's CSS. */
function importsRI(rule: ActivationAtRule): boolean {
	return rule.name === "import" && rule.target !== null && isRIImportSpecifier(rule.target);
}

/**
 * Whether an at-rule activates RainbowIndex: an RI directive token, or an
 * `@import` of the package CSS.
 */
function activatesRI(rule: ActivationAtRule): boolean {
	return DIRECTIVE_NAMES_SET.has(rule.name) || importsRI(rule);
}

/** Whether an at-rule asks for an entry: activation by anything but the consuming directives. */
function activatesEntry(rule: ActivationAtRule): boolean {
	return !CONSUMING_DIRECTIVE_NAMES.has(rule.name) && activatesRI(rule);
}

/**
 * Detect whether source activates RainbowIndex: any RI directive token
 * (including the PostCSS-only `@apply`, `@slot` and `@reference`) or an
 * `@import` of the package CSS, outside comments/strings.
 */
export function hasRIActivation(src: string): boolean {
	return activationProfile(src).some(activatesRI);
}

/**
 * Detect whether source asks to be compiled as an entry: activation by anything
 * but the {@link CONSUMING_DIRECTIVE_NAMES}.
 *
 * An entry owns a theme and a generated stylesheet. A stylesheet that only
 * consumes — `Button.module.css` with an `@apply` in it — owns neither: it
 * expands against an entry's theme and emits its own rules alone
 * (compile/reference.ts). Both are activation, so `hasRIActivation` stays the
 * question "is this file ours"; this is the question "is it an entry".
 */
export function hasEntryActivation(src: string): boolean {
	return activationProfile(src).some(activatesEntry);
}

/**
 * What made `src` an entry: the directive name, or the `@import` specifier, of
 * the first at-rule that answers {@link hasEntryActivation}. `null` when
 * nothing does.
 *
 * Only a diagnostic needs this — RI-1617 names it, so "this stylesheet declares
 * a theme of its own" points at the line that does rather than leaving the
 * author to find it.
 */
export function entryActivationSource(src: string): string | null {
	const found = activationProfile(src).find(activatesEntry);
	if (found === undefined) return null;
	return found.name === "import" ? `@import "${found.target ?? ""}"` : `@${found.name}`;
}

/**
 * Whether an `@import` of the package itself activates `src`: `rainbowindex`,
 * `rainbowindex/tailwind.css`, one of the shipped themes.
 *
 * That import is the one statement in the language that means "build a
 * stylesheet here" and nothing else — every documented entry carries it, and
 * nothing that only consumes a theme has a reason to. {@link referenceSettlesKind}
 * reads it as the signal it is.
 */
export function hasRIImportActivation(src: string): boolean {
	return activationProfile(src).some(importsRI);
}

/** Whether `src` applies classes: `@apply`, one of its aliases, or `@slot`. */
export function consumesTheme(src: string): boolean {
	return activationProfile(src).some(
		({ name }) => name !== REFERENCE_DIRECTIVE && CONSUMING_DIRECTIVE_NAMES.has(name),
	);
}

/** One target a `@reference` names, and `[start, end)` of the at-rule, so a diagnostic can point at it. */
export interface ReferenceTarget {
	readonly target: string;
	readonly span: Span;
}

/** Every `@reference` that names a target, in source order, outside comments and strings. */
export function readReferenceTargets(src: string): ReferenceTarget[] {
	return activationProfile(src).flatMap(({ name, target, span }) =>
		name === REFERENCE_DIRECTIVE && target !== null ? [{ target, span }] : [],
	);
}

/**
 * Whether `src` holds an `@apply` (or alias) statement outside comments and
 * strings. A `/* @apply *\/` or a `content: "@a"` is not one, which matters
 * because the CLI turns a yes into RI-1009.
 */
export function hasApplyLikeDirective(src: string): boolean {
	return activationProfile(src).some(({ name }) => APPLY_LIKE.has(name));
}
