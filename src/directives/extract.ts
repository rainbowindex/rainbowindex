/**
 * The directives in a stylesheet: each found by the recognizer the stripper
 * shares (at-rules.ts), with its prelude and body read once.
 */

import {
	CC_NEWLINE,
	CC_RETURN,
	CC_SLASH,
	isCSSLineBreak,
	isCSSWhitespace,
	skipWhile,
} from "../chars.js";
import { trimCSSWhitespace } from "../css/whitespace.js";
import { stripDirectiveComments } from "../css/comments.js";
import { closingBrace, preludeEnd, STYLESHEET } from "../css/lexer.js";
import { type Diagnostic, diagnostic, placedAt } from "../diagnostics.js";
import type { Report } from "../report.js";
import { megabytes } from "../text.js";
import { type DirectiveAtRule, walkDirectives } from "./at-rules.js";
import type { ExtractedDirective } from "./foundation.js";
import { type DirectiveType, DIRECTIVE_TYPES } from "./names.js";
import { removedLayerRule } from "./removed.js";

/** Maximum source size for raw directive extraction (5 MB). */
export const MAX_DIRECTIVE_INPUT_SIZE = 5_242_880;

/** RI-1019: `length` characters of CSS is past {@link MAX_DIRECTIVE_INPUT_SIZE}. */
export function inputTooLarge(length: number): Diagnostic {
	return diagnostic(
		"RI-1019",
		`CSS input exceeds ${megabytes(MAX_DIRECTIVE_INPUT_SIZE)} MB limit (${megabytes(length)} MB). Processing was skipped. Split the stylesheet.`,
	);
}

/**
 * Extract every directive from CSS source text, in source order, each with its
 * modifier and its body as written:
 *
 * - `@color { ... }`, `@font { sans { … } }` — a block
 * - `@preflight;`, `@preflight off;`, `@rounded bevel;` — a statement
 * - `@rounded squircle { ... }`, `@color dark { ... }` — a modifier and a block
 *
 * A directive nested in any standard block at-rule — `@media`, `@supports`,
 * `@scope`, `@layer` — is extracted and reported (RI-1036). One that never
 * ends is skipped and reported (RI-1012), and like any at-rule CSS cannot
 * close it takes the rest of the stylesheet with it, so nothing after it is
 * read — which is what the stripper, walking the same recognizer, sees too. A
 * standard `@layer` that is a shape RI once read as its own is reported.
 *
 * Every warning is reported to `report` with the `[start, end)` span of what
 * it is about: the at-rule that could not be read, the one nested where it
 * should not be, the comment that is not CSS. Each emission is its own
 * diagnostic, so two at-rules raising the same text each carry their own span.
 */
export function extractDirectives(src: string, report: Report): ExtractedDirective[] {
	const emit = (found: Diagnostic, start: number, end: number): void => {
		report.report(placedAt(found, [start, end]));
	};

	if (src.length > MAX_DIRECTIVE_INPUT_SIZE) {
		emit(inputTooLarge(src.length), 0, src.length);
		return [];
	}

	const directives: ExtractedDirective[] = [];
	// Body ranges of block-form standard at-rules (e.g. @media/@supports) seen
	// so far. RI directives are still extracted inside them, but apply globally —
	// RI-1036 tells the author the enclosing condition is ignored.
	const standardBlockRanges: Array<{ start: number; end: number; name: string }> = [];

	// Incremental line counter — avoids O(n) rescan per warning. Positions are
	// visited monotonically, so each call only scans the gap since the last one.
	// A line ends where CSS ends one: at a line feed, a carriage return or a form
	// feed, and a CR LF pair is one break.
	let currentLine = 1;
	let lastLineCountPos = 0;
	const lineNum = (pos: number) => {
		for (let p = lastLineCountPos; p < pos; p++) {
			const code = src.charCodeAt(p);
			if (!isCSSLineBreak(code)) continue;
			if (code === CC_RETURN && src.charCodeAt(p + 1) === CC_NEWLINE) continue;
			currentLine++;
		}
		lastLineCountPos = pos;
		return currentLine;
	};

	walkDirectives(src, DIRECTIVE_TYPES, {
		directive: (rule) => {
			const directive = readDirective(src, rule);
			if (directive === null) {
				emit(
					diagnostic(
						"RI-1012",
						`@${rule.name} directive at line ${lineNum(rule.start)} couldn't be parsed. Balance the braces and add the semicolons. The directive was skipped.`,
					),
					rule.start,
					rule.nameEnd,
				);
				return;
			}
			const enclosing = standardBlockRanges.find((r) => rule.start > r.start && rule.start < r.end);
			if (enclosing) {
				emit(
					diagnostic(
						"RI-1036",
						`@${rule.name} at line ${lineNum(rule.start)} is nested inside @${enclosing.name}. Directives are resolved globally at build time, so the @${enclosing.name} condition is ignored. Move the directive to the top level of the stylesheet. If a conditioned @import put it there, import its file without the condition.`,
					),
					rule.start,
					rule.nameEnd,
				);
			}
			directives.push({ ...directive, span: [rule.start, rule.end] });
		},
		// Any other at-rule is CSS's own. One that opens a block is remembered
		// for RI-1036, and a `@layer` is asked whether it is a shape RI once read
		// as its own. Its body is still walked, so a directive nested in it is found.
		other: (name, start, nameEnd) => {
			const stop = preludeEnd(src, nameEnd, STYLESHEET);
			const close = stop !== -1 && src[stop] === "{" ? closingBrace(src, stop, STYLESHEET) : -1;
			if (close !== -1) standardBlockRanges.push({ start: stop, end: close, name });
			if (name !== "layer") return;
			const removed = removedLayerRule(
				src.slice(nameEnd, stop === -1 ? src.length : stop),
				close === -1 ? null : src.slice(stop + 1, close),
				stop !== -1 && src[stop] === ";",
			);
			if (removed) emit(removed, start, nameEnd);
		},
		comment: (start) => {
			if (src.charCodeAt(start + 1) !== CC_SLASH) return;
			emit(
				diagnostic(
					"RI-1011",
					`Line ${lineNum(start)}: single-line comment (//). CSS only has /* */ comments, so the rest of this line is skipped. Use /* … */ instead.`,
				),
				start,
				start + 2,
			);
		},
	});

	return directives;
}

/**
 * Read a directive at-rule: its prelude — the modifier, with its comments
 * dropped once so every reader sees the same text (`@color dark /* class
 * strategy *\/ { … }` is `@color dark`) — and its block or `;`.
 *
 * Null when it never ends, or when an enclosing block closes before it does.
 * A bare `@preflight;` carries no modifier at all; the shape is the same
 * either way, with `modifier` undefined.
 *
 * The body is what the editor API returns, so it is trimmed here rather than
 * left to the parser, and as CSS trims it (`trimCSSWhitespace`): a no-break
 * space at its edge is text.
 */
function readDirective(
	src: string,
	rule: DirectiveAtRule,
): Omit<ExtractedDirective, "span"> | null {
	const { ending, block } = rule;
	if (ending !== "statement" && ending !== "block") return null;
	const type = rule.name as DirectiveType;
	const modifier = trimCSSWhitespace(stripDirectiveComments(rule.prelude)) || undefined;
	if (block === null) return { type, body: "", bodyStart: rule.end, modifier };
	return {
		type,
		body: trimCSSWhitespace(src.slice(block.open + 1, block.close)),
		bodyStart: skipWhile(src, block.open + 1, isCSSWhitespace),
		modifier,
	};
}
