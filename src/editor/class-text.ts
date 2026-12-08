/**
 * The members of a class list as the compiler reads it, for a host that edits
 * a class list itself: sorting it, collapsing it into a group, writing it into
 * `@apply`.
 *
 * Read by the group walk (vocabulary/grammar.ts, `walkGroupText`), so a member
 * a host moves is one the scanner reads whole: an escape is a character, a
 * bracket is a value whose delimiters close nothing, and a variant group is one
 * member however much whitespace it holds.
 */

import { isCSSWhitespace } from "../chars.js";
import { walkGroupText } from "../vocabulary/grammar.js";

/** [start, end) of one member of a class list. */
export interface ClassListSpan {
	readonly start: number;
	readonly end: number;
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
