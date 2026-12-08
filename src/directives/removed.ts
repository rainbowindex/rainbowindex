/**
 * The spellings that still read as CSS and no longer mean what they did.
 *
 * Any other spelling a release drops needs no row here: it fails where every
 * unreadable text does, as a parse error or as what the grammar says of it. These
 * three would fail in silence, so each is reported (RI-1046) and does nothing:
 * `@layer` is the standard at-rule again, and a declaration in `@animate` holds
 * no keyframes.
 */

import {
	CSS_WHITESPACE_CHARS,
	CSS_WHITESPACE_CLASS,
	trimCSSWhitespace,
} from "../css/whitespace.js";
import { blankComments } from "../css/comments.js";
import { DIRECTIVE_TEXT } from "../css/lexer.js";
import { blankBlocks } from "../css/top-level.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";

/** `order:` / `utilities:` / `base:` as a statement: a `@cascade` body. */
const CASCADE_BODY_RE = new RegExp(
	`(?:^|[;{}${CSS_WHITESPACE_CHARS}])(?:order|utilities|base)${CSS_WHITESPACE_CLASS}*:`,
);

/** What makes a `@layer` prelude more than one name: CSS whitespace or a comma. */
const LAYER_LIST_RE = new RegExp(`${CSS_WHITESPACE_CLASS}|,`);

/**
 * RI-1046 for a standard `@layer` that is a shape RI once read as its own, or
 * null for any other. `block` is the block's contents, or null for a statement,
 * and `statement` whether a `;` ended it.
 *
 * `@layer { order: … }` is now `@cascade { order: … }`. Only the block's own
 * statements count: the flexbox `order` in `@layer components { .item { order:
 * 2; } }` belongs to the rule. `@layer <name>;` is now `@cascade <name>;`, and a
 * prelude with whitespace or a comma in it names several layers, which that form
 * never did. A stylesheet whose output stopped being wrapped in a cascade layer
 * is the change nobody notices until production, so both are said out loud.
 */
export function removedLayerRule(
	prelude: string,
	block: string | null,
	statement: boolean,
): Diagnostic | null {
	if (block !== null) {
		const own = blankBlocks(blankComments(block, DIRECTIVE_TEXT), DIRECTIVE_TEXT);
		if (!CASCADE_BODY_RE.test(own)) return null;
		return diagnostic(
			"RI-1046",
			"`@layer { order: … }` was removed. Write `@cascade { order: … }` instead. The old form isn't valid CSS, so a formatter can't read the file. The block was left as the standard CSS at-rule it now is.",
		);
	}
	const layer = trimCSSWhitespace(prelude);
	if (!statement || layer === "" || LAYER_LIST_RE.test(layer)) return null;
	return diagnostic(
		"RI-1046",
		`\`@layer ${layer};\` was removed. Write \`@cascade ${layer};\` instead. \`@layer\` is the standard CSS at-rule again, so this declares a cascade layer and wraps nothing.`,
	);
}

/** RI-1046 for `name: <animation>;` in `@animate`, which names keyframes nothing defines. */
export function removedAnimateDeclaration(key: string): Diagnostic {
	return diagnostic(
		"RI-1046",
		`\`${key}: <animation>;\` in @animate was removed. Write \`${key} { animation: <animation>; @keyframes ${key} { … } }\` instead. A declaration holds no keyframes, so it defines no animation. The entry was skipped.`,
	);
}
