// @ts-check

/**
 * Whether a stylesheet holds a rule for exactly one class: the question the
 * benchmark asks of three engines, the examples ask of their builds, and the
 * engine's tests ask of its rules. It is asked here once, so all of them agree
 * on how a class is spelled in a selector and on where its name ends.
 */

import { escapeRegExp } from "./text.mjs";

/**
 * A class name as a selector spells it, by `CSS.escape`'s rule, which Tailwind,
 * UnoCSS and rainbowindex follow (`escapeSelector`, src/css/escape.ts):
 * `__tests__/core/text-parity.test.ts` holds this to rainbowindex's. ASCII letters
 * and digits, `_`, `-` and everything from U+0080 up stand as they are, and any
 * other character takes a backslash. A digit that would open the name, or follow
 * a `-` that does, is a hex escape and its terminating space: `.\32 xl\:flex`.
 *
 * @param {string} name
 */
function escapeClass(name) {
	return name
		.replace(/[^\w\u{80}-\u{10FFFF}-]/gu, (character) => `\\${character}`)
		.replace(/^(-?)(\d)/, (_, sign, digit) => `${sign}\\3${digit} `);
}

/**
 * A regex matching the selector for exactly this class and no other, wherever
 * it sits in the selector.
 *
 * A plain `css.includes("." + escaped)` is wrong, and wrong in the flattering
 * direction: `.transform` is a prefix of `.transform-gpu` and `.w-4` of
 * `.w-48`, so an engine that implements only the longer one would be credited
 * with both. The lookahead pins the end of the class name: the next character
 * cannot continue an identifier, which rules out a word character, a `-`, a
 * character from U+0080 up, and a backslash starting another escape.
 *
 * @param {string} name
 */
function classRule(name) {
	const escaped = escapeRegExp(escapeClass(name));
	return new RegExp(`\\.${escaped}(?![\\w\\\\\\-\\u{80}-\\u{10FFFF}])`, "u");
}

/**
 * Whether `css` holds a rule for `name`.
 *
 * @param {string} css
 * @param {string} name
 */
export function hasRuleFor(css, name) {
	return classRule(name).test(css);
}
