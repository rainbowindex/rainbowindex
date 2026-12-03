/**
 * A package stylesheet's comments removed, as an `@import` of a package inlines
 * it (imports.ts, docs/preset-protocol.md): read textually, by the lexer.
 *
 * Nothing here knows a directive: removing the Rainbow Index from a stylesheet
 * is the directive layer's (directives/strip.ts), which knows which at-rules
 * are directives.
 */

import { isCSSWhitespace } from "../chars.js";
import { replaceTrivia } from "../css/comments.js";
import { VALUE_TEXT } from "../css/lexer.js";

/** Characters a joining space would be pointless next to — the token on that
 *  side already ends or begins a value. */
const NO_JOIN_NEEDED = new Set([";", ",", "(", ")", "{", "}", ":"]);

/**
 * Remove every CSS comment, leaving string literals untouched.
 *
 * Applied to the contents of a *package* `@import` and nothing else — see
 * [preset-protocol.md](../../docs/preset-protocol.md). A stylesheet shipped by
 * a package is consumed as CSS; its comments are addressed to whoever opens
 * that package's source, not to whoever reads the build output. The Tailwind
 * preset alone contributed 4.3 KB of section headings to every unminified
 * build. A file the project wrote — anything reached by a relative import, and
 * the entry itself — keeps its comments, because those *are* addressed to the
 * person reading the output.
 *
 * A comment can stand where a separator is required (`1px/*c*\/solid`), so one
 * space replaces it when dropping it outright would weld two value tokens
 * together. Everywhere else it leaves nothing behind.
 *
 * `/*!` survives. That is the convention every CSS minifier already implements
 * for the one kind of comment that must reach the consumer — a licence header
 * or an attribution notice — so honouring it here follows an existing rule
 * rather than inventing a second one, and leaves package authors a way to ship
 * a notice that is not "do not use comments".
 */
export function stripCSSComments(css: string): string {
	if (!css.includes("/*")) return css;
	const stripped = replaceTrivia(css, {
		...VALUE_TEXT,
		comment: (start, end) => {
			if (css.startsWith("/*!", start)) return undefined;
			const before = css[start - 1];
			const after = css[end];
			// Whitespace on either side is CSS whitespace, the separator a comment
			// stood in for; a no-break space is part of the token beside it.
			const welds =
				before !== undefined &&
				after !== undefined &&
				!isCSSWhitespace(before.charCodeAt(0)) &&
				!isCSSWhitespace(after.charCodeAt(0)) &&
				!NO_JOIN_NEEDED.has(before) &&
				!NO_JOIN_NEEDED.has(after);
			return welds ? " " : "";
		},
	});
	if (stripped === css) return css;
	return (
		stripped
			// A comment on its own line leaves the line's indentation and newline
			// behind; without this the saved bytes come back as whitespace and the
			// output ends in the run of blank lines that made this visible.
			.replace(/[ \t]+$/gm, "")
			.replace(/\n{3,}/g, "\n\n")
	);
}
