/**
 * The at-rules in CSS as written, over the walk (css/lexer.ts): where one may
 * begin, its name (css/names.ts), and its prelude and body.
 *
 * The case of an at-rule's name, one policy for the engine:
 *
 * - A CSS at-rule — `@import`, `@media`, `@layer`, `@charset`, … — is named
 *   ASCII case-insensitively, as CSS names it: `@IMPORT "rainbowindex"` is an
 *   `@import`, to the activation check, the text strippers, the import
 *   inliner, the PostCSS plugin and the CLI alike. Every reader asks
 *   {@link isCSSAtRuleNamed}, never `name === "import"`.
 * - A Rainbow Index directive — `@color`, `@apply`, `@reference`, … — is
 *   named as written. `@Color` is no directive to the parser, the activation
 *   check, the strippers or the plugin: it is an unknown at-rule, which a
 *   browser drops, and which every other tool reads as one too. A reader
 *   compares a directive's name with `===` (or a set of names).
 * - The Tailwind migrator (migrate/) reads a Tailwind stylesheet's at-rules
 *   as Tailwind does, as written, but for the inliner output it reads back
 *   (migrate/imports.ts), which it folds as the inliner does.
 */

import {
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_SEMICOLON,
	CC_SLASH,
	CC_STAR,
	isUnicodeSpaceCode,
	trimCSSWhitespace,
} from "../chars.js";
import { withoutComments } from "./comments.js";
import { keyword } from "./keywords.js";
import { closingBrace, preludeEnd, stopsAt, STYLESHEET, walk, type WalkOptions } from "./lexer.js";
import { nameEnd } from "./names.js";

const AT = stopsAt("@");

/**
 * Whether the at-rule name `written` names the CSS at-rule `name` (written in
 * lower case): CSS's comparison, ASCII case-insensitive. For a CSS at-rule
 * only; a directive's name is compared as written (the policy above).
 */
export function isCSSAtRuleNamed(written: string, name: string): boolean {
	return keyword(written) === name;
}

export interface AtRule {
	name: string;
	/** Everything between the name and the `{` or `;`, comments removed, trimmed of CSS whitespace. */
	prelude: string;
	/** Block contents as written, or null for a statement at-rule. */
	body: string | null;
	start: number;
	end: number;
}

/**
 * Whether an `@` at `idx` sits where an at-rule may begin: at the start of the
 * text, after whitespace, after `;`, `{` or `}`, or straight after a comment.
 * Anything else — the escaped selector `.\@color\:red`, an address in a value —
 * is text.
 */
function isAtRuleBoundary(css: string, idx: number): boolean {
	if (idx === 0) return true;
	const prev = css.charCodeAt(idx - 1);
	// Any space in front of it, the Unicode ones included. This is not a trim: CSS
	// reads an at-keyword after any character at all, and the test is only narrower
	// than that to keep an escaped selector or an address out. Neither ends in a
	// no-break space, so one in front of an `@` — pasted with the text around it —
	// leaves the at-rule CSS would read.
	if (
		isUnicodeSpaceCode(prev) ||
		prev === CC_SEMICOLON ||
		prev === CC_BRACE_OPEN ||
		prev === CC_BRACE_CLOSE
	) {
		return true;
	}
	// Straight after a block comment: /* … */@directive
	return prev === CC_SLASH && idx >= 2 && css.charCodeAt(idx - 2) === CC_STAR;
}

/**
 * Every at-rule in `css` from `from`, in source order, each handed to
 * `onAtRule` with its name, where its `@` is and where its name ends. It
 * returns `true` to stop the walk (the result is then true), a number to
 * resume past what it read, or nothing to go on from the end of the name —
 * which reads a block at-rule's body for more at-rules, as a directive nested
 * in `@media` wants.
 */
export function atRules(
	css: string,
	onAtRule: (name: string, start: number, afterName: number) => boolean | number | undefined,
	options: WalkOptions,
	from = 0,
): boolean {
	let found = false;
	walk(
		css,
		from,
		(_code, i) => {
			if (!isAtRuleBoundary(css, i)) return undefined;
			const end = nameEnd(css, i + 1);
			if (end === -1) return undefined;
			const result = onAtRule(css.slice(i + 1, end), i, end);
			if (result === true) {
				found = true;
				return true;
			}
			return typeof result === "number" ? result : end;
		},
		{ ...options, stops: AT },
	);
	return found;
}

/**
 * The prelude of the at-rule whose name ends at `afterName`, as {@link AtRule}
 * holds it, and where it stops: at its `{` or `;`, or -1 when nothing ends it
 * and the prelude runs to the end of `css`.
 */
export function atRulePrelude(
	css: string,
	afterName: number,
): { readonly prelude: string; readonly stop: number } {
	const stop = preludeEnd(css, afterName, STYLESHEET);
	const written = css.slice(afterName, stop === -1 ? css.length : stop);
	return { prelude: trimCSSWhitespace(withoutComments(written, STYLESHEET)), stop };
}

/**
 * The at-rules in `css`, in source order, each with its prelude and body.
 *
 * A block at-rule's body is skipped, so an `@keyframes` inside `@media` belongs
 * to the `@media`. A plain rule's body is not: `@variant` is written inside
 * one, and the migrator has to see it. An at-rule a block closes before it
 * ends is a statement that stops at that `}`.
 */
export function scanAtRules(css: string): AtRule[] {
	const rules: AtRule[] = [];
	atRules(
		css,
		(name, start, afterName) => {
			const { prelude, stop } = atRulePrelude(css, afterName);
			if (stop === -1) return true;
			if (css.charCodeAt(stop) !== CC_BRACE_OPEN) {
				const end = css.charCodeAt(stop) === CC_SEMICOLON ? stop + 1 : stop;
				rules.push({ name, prelude, body: null, start, end });
				return end;
			}
			const close = closingBrace(css, stop, STYLESHEET);
			if (close === -1) return true;
			rules.push({ name, prelude, body: css.slice(stop + 1, close), start, end: close + 1 });
			return close + 1;
		},
		STYLESHEET,
	);
	return rules;
}
