/**
 * `@custom`: a variant of the project's own, written inline or as a block.
 *
 * ```
 * @custom hocus (&:hover, &:focus);
 * @custom any-hover (@media (any-hover: hover));
 * @custom hocus { &:hover, &:focus { @slot; } }
 * @custom any-hover { @media (any-hover: hover) { &:hover { @slot; } } }
 * ```
 *
 * This module reads the shape — a name, an optional at-rule, a selector list.
 * Whether the selector itself is one a variant can apply is the variant
 * compiler's question, answered once; see {@link customVariant}. Whether the
 * name is one a built-in variant already answers is asked once the theme is
 * finished ({@link dropShadowedCustomVariants}).
 */

import { compileCustomVariant } from "../cascade/variants/custom.js";
import { isBuiltInVariant } from "../cascade/variants.js";
import { isCSSWhitespace, skipWhile } from "../chars.js";
import { CSS_WHITESPACE_CLASS, oneLine, trimCSSWhitespace } from "../css/whitespace.js";
// A body is comment-stripped before it is read, so it is read as a value is:
// with no comments left, and `//` in it text.
import { stripDirectiveComments } from "../css/comments.js";
import { VALUE_TEXT as BODY_TEXT, closingBrace, firstStop } from "../css/lexer.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import type { CustomVariant, ResolvedTheme, WritableTheme } from "../theme/resolved-theme.js";
import type { PreludeName, ReportAbout } from "./foundation.js";

/**
 * A `@custom` variant's name: a lowercase ASCII letter, then ASCII letters,
 * digits, hyphens and underscores. ASCII by intent, and narrower than a
 * directive key ({@link CSS_NAME_CLASS}): docs/diagnostics.md pins RI-1017 to
 * this alphabet, and a variant name is the head of every class written with
 * it, where the scanner's variant grammar starts on a letter.
 */
const CUSTOM_VARIANT_NAME_RE = /^[a-z][\w-]*$/;

/**
 * The inline form's head: a name, then its selector in parentheses —
 * `hocus (&:hover, &:focus)`. The name is read in every character a name can
 * hold, so a name outside {@link CUSTOM_VARIANT_NAME_RE} is reported as the
 * name it is rather than as the whole prelude.
 */
const INLINE_FORM_RE = new RegExp(
	String.raw`^(${CSS_NAME_CLASS}+)${CSS_WHITESPACE_CLASS}*\((.+)\)$`,
	"su",
);

/**
 * A `@custom` prelude: the variant's name, and — in the inline form,
 * `hocus (&:hover, &:focus)` — what it states in parentheses after it, or null
 * in the block form, where the prelude is the name alone.
 */
function readPrelude(modifier: string): { readonly name: string; readonly inline: string | null } {
	const inline = INLINE_FORM_RE.exec(modifier);
	return inline === null
		? { name: modifier, inline: null }
		: { name: inline[1], inline: inline[2] };
}

/** What a `@custom` prelude names: the variant, by the name the theme holds it by. */
export const CUSTOM_VARIANT_NAME: PreludeName = {
	kind: "variant",
	nameOf: (prelude) => {
		const { name } = readPrelude(prelude);
		return CUSTOM_VARIANT_NAME_RE.test(name) ? name : null;
	},
};

/** `@slot`, with or without its semicolon, and nothing else. */
const SLOT_ONLY_RE = new RegExp(`^@slot${CSS_WHITESPACE_CLASS}*;?$`);

/** The first `{` at or after `from` that is not in a string or escaped, or -1. */
const nextBlock = (text: string, from: number): number => firstStop(text, from, "{", BODY_TEXT);

/**
 * Read a `@custom` block body into the wrapper it describes: an optional
 * at-rule, and a selector list.
 *
 * The shapes, all of which put the utility rule where `@slot;` stands, as the
 * docs say and as Tailwind's `@custom-variant` writes them:
 *
 * ```css
 * @custom any-hover { @media (any-hover: hover) { @slot; } }
 * @custom hocus { &:hover, &:focus { @slot; } }
 * @custom hocus { &:hover { @slot; } &:focus { @slot; } }   // several slots
 * @custom any-hover { @media (any-hover: hover) { &:hover { @slot; } } }
 * ```
 *
 * Null for everything else, and the caller reports it. What "everything else"
 * covers is the shape one variant wrapper cannot hold: a second at-rule around
 * the first (it carries one), a block that is not `<selector> { @slot; }`, and
 * a body with no `@slot` at all. A selector list whose parts are not all
 * written against `&` is the compiler's to refuse ({@link customVariant}),
 * because the inline form can write one too.
 */
function parseCustomVariantBlock(body: string): { atRule?: string; selector: string } | null {
	let rest = trimCSSWhitespace(body);
	let atRule: string | undefined;

	// An at-rule wrapping the whole body. One, because a wrapper holds one.
	while (rest.startsWith("@") && !SLOT_ONLY_RE.test(rest)) {
		if (atRule !== undefined) return null;
		const open = nextBlock(rest, 0);
		if (open === -1) return null;
		const close = closingBrace(rest, open, BODY_TEXT);
		if (close === -1 || trimCSSWhitespace(rest.slice(close + 1)) !== "") return null;
		atRule = oneLine(rest.slice(0, open));
		rest = trimCSSWhitespace(rest.slice(open + 1, close));
	}

	// `@slot;` on its own is the whole of the at-rule form. Without an at-rule
	// there is no variant left to describe.
	if (SLOT_ONLY_RE.test(rest)) return atRule === undefined ? null : { atRule, selector: "" };

	const selectors: string[] = [];
	let at = 0;
	while (at < rest.length) {
		const open = nextBlock(rest, at);
		if (open === -1) return null;
		const close = closingBrace(rest, open, BODY_TEXT);
		if (close === -1) return null;
		const selector = oneLine(rest.slice(at, open));
		if (selector === "" || !SLOT_ONLY_RE.test(trimCSSWhitespace(rest.slice(open + 1, close))))
			return null;
		selectors.push(selector);
		at = close + 1;
		at = skipWhile(rest, at, isCSSWhitespace);
	}
	if (selectors.length === 0) return null;
	// Several slots join into one selector list, which is what the inline form
	// `(&:hover, &:focus)` already is; whether each part says where the utility
	// goes is the variant compiler's to judge, for every form alike.
	const selector = selectors.join(", ");
	return atRule === undefined ? { selector } : { atRule, selector };
}

/**
 * The variant a `@custom` states, once its shape has been read: where a
 * `@custom` selector is accepted or refused, whichever form it was written in.
 * The variant compiler is the selector's one validator, so a declaration it
 * cannot use is reported once, here, rather than as an unknown variant at every
 * class that names it.
 */
function customVariant(
	name: string,
	block: { atRule?: string; selector: string },
	report: Report,
): CustomVariant | null {
	const variant: CustomVariant =
		block.atRule === undefined
			? { kind: "selector", name, selector: block.selector }
			: block.selector === ""
				? { kind: "at-rule", name, atRule: block.atRule }
				: { kind: "at-rule", name, atRule: block.atRule, selector: block.selector };
	const compiled = compileCustomVariant(variant);
	if ("problem" in compiled) {
		report.report(compiled.problem);
		return null;
	}
	return variant;
}

/** Parse @custom: the inline `name (…)` form or the block form. */
export function parseCustomVariantDirective(
	body: string,
	modifier: string | undefined,
	report: Report,
): CustomVariant | null {
	// Every refusal below says so: a directive the author can see in the file
	// and the theme does not hold is the failure the rest of the pipeline is
	// built to prevent.
	if (!modifier) {
		report.report(
			diagnostic(
				"RI-1017",
				"@custom has no variant name. Write `@custom <name> (<selector>);` or `@custom <name> { <selector> { @slot; } }`. The variant was skipped.",
			),
		);
		return null;
	}
	const isValidCustomVariantName = (name: string): boolean => {
		if (CUSTOM_VARIANT_NAME_RE.test(name)) return true;
		report.report(
			diagnostic(
				"RI-1017",
				`@custom variant name "${name}" is invalid. Use lowercase letters, numbers, hyphens or underscores, and start with a letter.`,
			),
		);
		return false;
	};
	// The modifier holds the variant name, and in the inline form the selector
	// too: `hocus (&:hover, &:focus)`. In the block form it is the name alone
	// and the body says where the rule goes.
	// An empty selector, in either form — `hocus ( )`, or `hocus` with no body —
	// is the compiler's to refuse, as every selector is (RI-1052).
	const { name, inline } = readPrelude(modifier);
	if (!isValidCustomVariantName(name)) return null;
	if (inline !== null) {
		// The inline form spells an at-rule in the selector's place.
		const stated = trimCSSWhitespace(inline);
		return customVariant(
			name,
			stated.startsWith("@") ? { atRule: stated, selector: "" } : { selector: stated },
			report,
		);
	}
	const normalizedBody = trimCSSWhitespace(stripDirectiveComments(body));
	if (!normalizedBody) return customVariant(name, { selector: "" }, report);
	const block = parseCustomVariantBlock(normalizedBody);
	if (block === null) {
		report.report(
			diagnostic(
				"RI-1052",
				`@custom "${name}" has a block this variant can't represent. A variant is one optional at-rule around one selector list, and the rule goes where \`@slot;\` stands. Write \`${name} { &:hover { @slot; } }\`, \`${name} { @media (any-hover: hover) { @slot; } }\` or the two nested. Several \`@slot\`s are a selector list, so each needs its \`&\`. The variant was skipped.`,
			),
		);
		return null;
	}
	return customVariant(name, block, report);
}

/**
 * RI-1017 for a `@custom` whose name a built-in variant answers, which is
 * asked first, so the declaration never applies: `@custom open (…)` leaves
 * `open:` the built-in. The `@custom` row's `settled`, on the finished theme,
 * because only the whole theme can say whether a built-in answers: `md` is one
 * where `@breakpoint` declares it, and `group-thing` the `group-` test of a
 * `@custom thing` wherever that stands.
 *
 * The declaration is reported under the directive that declared it, and taken
 * out of the theme, as every other `@custom` the theme cannot use is, so no
 * listing of the theme's variants names it.
 */
export function dropShadowedCustomVariants(theme: WritableTheme, about: ReportAbout): void {
	if (theme.customVariants.length === 0) return;
	// A copy is asked, not the theme: what is compiled is kept per theme
	// object, and the theme's list is about to change.
	const probe: ResolvedTheme = { ...theme };
	const shadowed = new Set(
		theme.customVariants.map(({ name }) => name).filter((name) => isBuiltInVariant(name, probe)),
	);
	if (shadowed.size === 0) return;
	for (const name of shadowed) {
		about(
			"custom",
			name,
			diagnostic(
				"RI-1017",
				`@custom "${name}" names a variant the built-ins already answer, and they answer "${name}:" first, so this declaration never applies. Rename the variant. The variant was skipped.`,
			),
		);
	}
	theme.customVariants = theme.customVariants.filter(({ name }) => !shadowed.has(name));
}
