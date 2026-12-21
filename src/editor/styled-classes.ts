/**
 * The class names a stylesheet's own rules style, read textually: what the
 * editor treats as the author's own classes, so the lint rules do not report
 * one as an unknown utility (session.ts).
 */

import { CC_BRACE_OPEN } from "../chars.js";
import { stopsAt, VALUE_TEXT, walk } from "../css/lexer.js";
import { CSS_NAME_CLASS, CSS_NAME_START_CLASS } from "../css/names.js";
import { blankCommentsAndStrings } from "../css/comments.js";

/** A class in a selector: `.card`, `.is-open`, `.ふわっ`. An escaped one
 *  (`.w-\[3px\]`) stops at the backslash, and is a utility the inspector already
 *  answers for.
 *
 *  Its name characters are {@link CSS_NAME_CLASS}, the set the markup scanner
 *  reads: a stylesheet that styles `.ふわっ` for itself has to be seen to do so,
 *  or the lint rules report the author's own class as an unknown utility. */
const SELECTOR_CLASS_RE = new RegExp(
	String.raw`\.(-?${CSS_NAME_START_CLASS}${CSS_NAME_CLASS}*)`,
	"gu",
);

/** Where a run of selector text ends: the `{` it opens, or the end of a statement or block before it. */
const SELECTOR_ENDS = stopsAt("{};");

/**
 * The class names a stylesheet's own rules style: `.card { … }` → `card`.
 *
 * Selector text only — each run between the end of the last declaration or
 * block and the `{` that opens one. A class-shaped token in a value
 * (`url(./icons.css)`, `.5rem`) is not a selector, and reading preludes rather
 * than the whole file is what keeps it out; a token inside a comment or a
 * string (`[data-id=".card"]`) is blanked before the selectors are read.
 * Nesting counts: a `.card` under a `@media` styles that class as much as one
 * at the top level.
 *
 * Textual, like the rest of this module. The caller has raw CSS and no parse
 * tree, and a name that only exists after a preprocessor runs was never this
 * function's to find.
 */
export function styledClassNames(css: string): Set<string> {
	// Comments and strings as spaces, so a class-shaped token inside one is not
	// read, while every offset stays where it was. Found under the preset the walk
	// below reads with, so the two agree on what a comment is.
	const code = blankCommentsAndStrings(css, VALUE_TEXT);

	const names = new Set<string>();
	let from = 0;
	walk(
		code,
		0,
		(ch, i) => {
			if (ch === CC_BRACE_OPEN) {
				for (const match of code.slice(from, i).matchAll(SELECTOR_CLASS_RE)) names.add(match[1]);
			}
			from = i + 1;
		},
		VALUE_TEXT,
		{ stops: SELECTOR_ENDS },
	);
	return names;
}
