/**
 * Class-list text as the compiler reads it — where a variant group opens and
 * closes, where an arbitrary value's bracket closes, and where a list's members
 * stand — for a host that edits a class list itself: sorting it, collapsing it
 * into a group, writing it into `@apply`.
 *
 * Each is the class grammar's own reading (vocabulary/grammar.ts,
 * directives/variant-groups.ts), so a group a host writes is a group the
 * expander expands, and a member it moves is one the scanner reads whole: an
 * escape is a character, a bracket is a value whose delimiters close nothing,
 * and a group prefix's segment takes every CSS name character, `café:{…}`
 * included.
 */

import { isCSSWhitespace } from "../chars.js";
import { endOfBracket, walkGroupText } from "../vocabulary/grammar.js";
import { endsGroupPrefix, matchDelimiter } from "../directives/variant-groups.js";

/** [start, end) of one member of a class list. */
export interface ClassListSpan {
	readonly start: number;
	readonly end: number;
}

/**
 * Whether the delimiter at `at` — a group's `{`, or the `(` of `@apply`'s paren
 * group — opens a variant group: a `:` right before it, closing a variant
 * segment. The expander's rule, so `hover:{…}` opens one and `[&]:{…}` and
 * `a{…}` do not.
 */
export function opensGroup(text: string, at: number): boolean {
	return endsGroupPrefix(text, at);
}

/**
 * The delimiter that closes the `{` or `(` at `open` — or -1 when nothing does
 * — read as a group is: a bracket is a value whose delimiters close nothing, the
 * `}` of `content-['a}']` included, and an escape is a character.
 */
export function groupClose(text: string, open: number): number {
	return matchDelimiter(text, open);
}

/**
 * The `]` that closes the `[` at `open`, or -1 when none does: an escape and a
 * closed quoted span are skipped whole, so `content-['\]']` closes after its
 * quote, and `has-[[data-x]]` after its second `]`.
 */
export function bracketClose(text: string, open: number): number {
	return endOfBracket(text, open);
}

/**
 * The members of the class list `text[from, to)`: what runs of whitespace
 * outside every group, paren and bracket separate, in order, none empty. A
 * variant group is one member however much whitespace it holds, with the `!`
 * written after it; an arbitrary value is one member whatever it holds. A
 * delimiter that never closes holds the rest of the list, as the expander
 * reads it.
 */
export function classListSpans(text: string, from = 0, to = text.length): ClassListSpan[] {
	const spans: ClassListSpan[] = [];
	let i = from;
	while (i < to) {
		while (i < to && isCSSWhitespace(text.charCodeAt(i))) i++;
		if (i >= to) break;
		const start = i;
		const stop = walkGroupText(
			text,
			start,
			to,
			(code, _at, parens, _brackets, braces) => parens + braces === 0 && isCSSWhitespace(code),
		);
		i = stop === -1 ? to : stop;
		spans.push({ start, end: i });
	}
	return spans;
}
