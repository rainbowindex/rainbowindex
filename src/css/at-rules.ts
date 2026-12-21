/**
 * The at-rules in CSS as written, over the walk: where one may begin, its
 * name, and its prelude and body.
 *
 * The case of an at-rule's name, one policy for the engine:
 *
 * - A CSS at-rule — `@import`, `@media`, `@layer`, `@charset`, … — is named
 *   ASCII case-insensitively, as CSS names it: `@IMPORT "rainbowindex"` is an
 *   `@import` to every reader, each of which asks {@link isCSSAtRuleNamed},
 *   never `name === "import"`.
 * - A Rainbow Index directive — `@color`, `@apply`, `@reference`, … — is
 *   named as written. `@Color` is no directive to any reader: it is an
 *   unknown at-rule, which a browser drops, and which every other tool reads
 *   as one too. A reader compares a directive's name with `===` (or a set of
 *   names).
 */

import {
	asciiLowercase,
	CC_BRACE_CLOSE,
	CC_BRACE_OPEN,
	CC_SEMICOLON,
	CC_SLASH,
	CC_STAR,
	isUnicodeSpaceCode,
} from "../chars.js";
import { trimCSSWhitespace } from "./whitespace.js";
import { withoutComments } from "./comments.js";
import {
	closingBrace,
	type LexOptions,
	preludeEnd,
	stopsAt,
	STYLESHEET,
	walk,
	type WalkHooks,
} from "./lexer.js";
import { nameEnd } from "./names.js";

const AT = stopsAt("@");

/**
 * Whether the at-rule name `written` names the CSS at-rule `name` (written in
 * lower case): CSS's comparison, ASCII case-insensitive. For a CSS at-rule
 * only; a directive's name is compared as written (the policy above).
 */
export function isCSSAtRuleNamed(written: string, name: string): boolean {
	return asciiLowercase(written) === name;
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

/** What {@link atRules} hands each at-rule: return `true` to stop, a number to resume there. */
type OnAtRule = (name: string, start: number, afterName: number) => boolean | number | undefined;

/**
 * Every at-rule in `css` from `from`, read in the mode `lex`, in source order,
 * each handed to `onAtRule` with its name, where its `@` is and where its name
 * ends. It returns `true` to stop the walk (the result is then true), a number
 * to resume past what it read, or nothing to go on from the end of the name —
 * which reads a block at-rule's body for more at-rules, as a directive nested
 * in `@media` wants. `hooks` hears the comments and strings walked over; `lex`
 * is read as `walk` reads it.
 */
export function atRules(
	css: string,
	onAtRule: OnAtRule,
	lex: LexOptions,
	from = 0,
	hooks: Pick<WalkHooks, "comment" | "string"> = {},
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
		lex,
		{ comment: hooks.comment, string: hooks.string, stops: AT },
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
 * Where a statement at-rule whose prelude stops at `stop` (as `preludeEnd`
 * answers) ends: past its `;`, at the `}` of a block that closes before it
 * ends, or at the end of `css` when nothing ends it; `null` where `stop` is the
 * `{` of a block at-rule.
 */
function statementEnd(css: string, stop: number): number | null {
	if (stop === -1) return css.length;
	const code = css.charCodeAt(stop);
	if (code === CC_BRACE_OPEN) return null;
	return code === CC_SEMICOLON ? stop + 1 : stop;
}

/**
 * The statement at-rule whose name ends at `afterName`, as written: where its
 * prelude stops and where it ends ({@link statementEnd}), both at the end of
 * `css` when nothing ends it; `null` for a block at-rule. Read by the lexer, so
 * `url(a;b.css)` does not end the statement early.
 */
export function statementAtRule(
	css: string,
	afterName: number,
): { readonly preludeEnd: number; readonly end: number } | null {
	const stop = preludeEnd(css, afterName, STYLESHEET);
	const end = statementEnd(css, stop);
	return end === null ? null : { preludeEnd: stop === -1 ? css.length : stop, end };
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
			const end = statementEnd(css, stop);
			if (end !== null) {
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
