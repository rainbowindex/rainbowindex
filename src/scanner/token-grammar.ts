// ---------------------------------------------------------------------------
// Token grammar — what a class looks like
// ---------------------------------------------------------------------------
// The class-token grammar (CLASS_RE and friends), and the one table of what it
// matches and a class never is ({@link notAClass}). The scan that drives it is
// token-scan.ts; the minified-input guard over a file's lines is long-lines.ts.

import { CC_AT } from "../chars.js";
import { CSS_NAME_CHARS as NAME } from "../css/names.js";
import { utilityOf } from "../vocabulary/class-parts.js";
import { findVariantColon } from "../vocabulary/grammar.js";

/**
 * How a scanned text was written: as a class list — an attribute value, a helper
 * or safelist argument — or as a file's text, which the token grammar also
 * matches prose in.
 */
export type ScannedAs = "class-list" | "text";

const BOUNDARY = /(?:^|[\s"'`{;:,=+(|])/.source;
const NEGATIVE = /-?/.source;
const IMPORTANT_SUFFIX = /!?/.source;
// `NAME` is spliced into every name class below, one answer to "what is a name
// character", and it is why CLASS_RE carries the `u` flag: a CSS identifier may
// be non-ASCII (see CSS_NAME_CHARS in css/names.ts). The flag changes what
// matches, never how `match.index` counts.

/**
 * A bracketed span — an arbitrary value, property or variant — has one level
 * of nesting inside it: `[&[href^="/x"]]`, `[[data-x]]`,
 * `grid-cols-[[full-start]_1fr_[full-end]]`. Deeper nesting is not expressible
 * in a regex and is not a shape anyone writes. The group expander reads the same
 * bracket by depth through the compiler's own matcher (vocabulary/grammar.ts,
 * `bracketClose`); this is the regex approximation of it, and every bracket the
 * grammar and its filters spell is one of the three bodies below.
 *
 * - A variant's bracket nests over anything but a line break (`SPACED_BODY`), so
 *   `group-[&[a b]]:flex` is one token, whose whitespace is reported whole
 *   (RI-1412).
 * - A value's bracket nests only where it holds no whitespace (`CLASS_BODY`),
 *   which no class does, and is otherwise read flat to its first `]`
 *   (`FLAT_BODY`, {@link valueBracket}). A JavaScript array read nested would be
 *   one rejected token, and `content-['[']` holds a `[` that opens nothing.
 *
 * Every span ends on its line, as a parenthesised one does (`PAREN_BODY`): no
 * class holds a line break.
 */
const SPACED_BODY = /(?:[^[\]\n\r]|\[[^\]\n\r]*\])/.source;
const CLASS_BODY = /(?:[^[\]\s]|\[[^\]\s]*\])/.source;
const FLAT_BODY = /[^\]\n\r]/.source;
/** The spelling `span` makes of a value's bracket: nested, or failing that flat. */
function valueBracket(span: (body: string) => string): string {
	return `(?:${span(CLASS_BODY)}|${span(FLAT_BODY)})`;
}
/** A variant's bracketed span, `[` to its `]`. */
const VARIANT_BRACKET = String.raw`\[${SPACED_BODY}*\]`;
/** A value's bracketed span, `[` to its `]`. */
const BRACKET = valueBracket((body) => String.raw`\[${body}*\]`);
/** A parenthesised span's body: anything to its `)`, on its line. */
const PAREN_BODY = /[^)\n\r]/.source;
/** The `/name` of a named group or a named container: `group-hover/item`, `@sidebar/sm`. */
const VARIANT_NAME_SUFFIX = String.raw`(?:/[\w${NAME}-]+)?`;
/** `*` is a variant name character, anywhere in the name: `*:py-2`, `**:flex`, and a
 *  spelling the engine rejects (`not-*:p-1`) stays one token and is rejected whole. */
// A bracket-enclosed arbitrary variant is a segment too: [&_p]: or [@media(...)]:
const VARIANT_SEGMENT = `(?:[\\w${NAME}.@*-]+(?:${VARIANT_BRACKET})?|${VARIANT_BRACKET})${VARIANT_NAME_SUFFIX}:`;
const VARIANT_PREFIX = `(?:${VARIANT_SEGMENT})*`;
/**
 * A run of the characters a token's name is made of, which is every character a
 * token starts with but a bracket. Blanked, code gives no token.
 */
export const TOKEN_WORD_RE = new RegExp(`[\\w${NAME}.@*-]+`, "gu");
// A `/` segment: a bare modifier (`/50`, `/tight`, `/50%`), a bracketed one
// (`/[1.3]`), or a custom property (`/(--opacity)`), whose `--` tells it from a
// function call.
const MODIFIER = String.raw`/(?:[\w${NAME}.]+%?|${BRACKET}|\(${PAREN_BODY}*--${PAREN_BODY}*\))`;
// The value-position paren must follow a `-` (`bg-(--brand)`), so a bare function
// call in scanned text (`cva(...)`) does not swallow its argument list. A value
// may end in `%` (`from-50%`) and carry more than one `/` segment
// (`text-fluid-sm/3xl/tight`). A `/` never starts a token, so a longer run of
// segments can only keep a class whole.
const UTILITY_VALUE = `[\\w${NAME}.@-]+%?(?:${BRACKET}|(?<=-)\\(${PAREN_BODY}*\\))?(?:${MODIFIER})*`;
/**
 * The `{` a variant prefix runs into, in `hover:{a b}`: a form no class list
 * has (see {@link readBraceAfterPrefix}). The brace itself isn't taken, because
 * it's the boundary of the word after it when what it opens is no group.
 */
const BRACE_AFTER_PREFIX = /(?<=:)(?=\{)/.source;
// Arbitrary properties: [color:red], [-webkit-box-decoration-break:clone]
const ARBITRARY_PROPERTY = `${valueBracket((body) => String.raw`\[[a-z-]${body}*:${body}+\]`)}(?:${MODIFIER})?`;
const CLASS_RE_SOURCE = `${BOUNDARY}(${NEGATIVE}${VARIANT_PREFIX}(?:${BRACE_AFTER_PREFIX}|(?:${UTILITY_VALUE}|${ARBITRARY_PROPERTY})${IMPORTANT_SUFFIX}))`;
// Compiled once rather than once per collected string value: the alternation
// is large, and `forEachMatch` keeps no position in it between scans.
export const CLASS_RE = new RegExp(CLASS_RE_SOURCE, "gu");

/** Lines longer than this are dropped from the whole-file token scan — a
 *  guard against minified input. Real minified dists run 100KB+ per line,
 *  while hand-written lines (inline SVG path data, long attribute stacks)
 *  stay well under this, so the guard keeps its target without eating real
 *  source. Exported for the long-line drop (long-lines.ts), the extractors' skip
 *  diagnostics and tests. It is the grammar's, beside what a class looks
 *  like, so every reader of the limit imports it from one place. */
export const MAX_LINE_LENGTH = 10_000;

// The filters {@link notAClass} names, module-level so the scan's match loop never
// evaluates a regex literal per token. AUTHORED_SPAN_RE is g-flagged for
// `.replace()`, which ignores its lastIndex: it matches the spans whose case
// belongs to the author, a bracketed value (`h-[var(--headerHeight)]`) and a custom
// property in parens (`w-(--sidebarWidth)`). A paren span without `--` keeps its
// case: `total-(Margin)` is JavaScript.
const AUTHORED_SPAN_RE = new RegExp(String.raw`${BRACKET}|\(${PAREN_BODY}*--${PAREN_BODY}*\)`, "g");
const HAS_UPPERCASE_RE = /[A-Z]/;
const BRACKET_WHITESPACE_RE = new RegExp(String.raw`\[${SPACED_BODY}*\s${SPACED_BODY}*\]`);
// `items[0]`, `rows[12]`: a subscript, whose bracket follows neither `-` nor `/`.
// `z-[60]` and `text-lg/[6]` are classes. A bracket-only `[0]` is never tokenized:
// the arbitrary-property branch requires a letter or `-` after the bracket.
const INDEX_ACCESS_RE = /[^-/]\[\d+\]$/;

// `string[]`, `Props[]`, and `p-[]`, a typo that would emit `padding: ;`.
const EMPTY_BRACKET_RE = /\[\]$/;
// `rest["aria-invalid"]`. The name part admits a colon: every colon the compiler
// reads as a variant is gone by the time this runs, and `ui.state:rest["x"]` reads
// as none, since a dot is no variant-name character.
const PROPERTY_ACCESS_RE = new RegExp(
	String.raw`^[\w${NAME}.@:]+${valueBracket((body) => String.raw`\[${body}+\]`)}$`,
	"u",
);

/**
 * Framework directive namespaces — the `name:` half of an attribute that is
 * syntax, not a variant: `class:hidden={!open}` is Svelte, `client:visible` and
 * `is:inline` are Astro, `x-bind:hidden` and `v-bind:hidden` are Alpine and Vue.
 * Read as a variant plus a utility, each would resolve and then report the
 * namespace as an unknown variant (RI-1004). Gating RI-1004 on authored classes
 * instead would hide real typos in markup, so the namespaces are named.
 *
 * A file's own tags are blanked before the whole-file scan reads them
 * (class-extraction.ts), so this is for the attributes that scan still sees:
 * markup in a literal, and a file with no dialect. A class list never applies it:
 * a token there is a class by position, and a project may declare `@custom use { … }`.
 */
const DIRECTIVE_NAMESPACES = new Set([
	"class",
	"client",
	"is",
	"set",
	"define",
	"bind",
	"on",
	"use",
	"transition",
]);
/** Vue's `v-*` and Alpine's `x-*`: `v-bind:`, `v-on:`, `v-slot:`, `x-on:`,
 *  `x-transition:`. No built-in or documented RI variant starts with either. */
const DIRECTIVE_NAMESPACE_PREFIX_RE = /^[xv]-/;
/** A variant segment written as a plain name, in the same name characters the
 *  grammar above matches — anything else is a bracket or a named group. */
const PLAIN_SEGMENT_RE = new RegExp(String.raw`^[\w${NAME}@-]+$`, "u");
/** The namespace of a token, or "" when it carries no variant segment. Only the
 *  first segment can be a directive name: `class:hover:flex` is not a spelling
 *  any framework writes. The segment is the compiler's (findVariantColon), so
 *  the scan skips exactly the names the engine would have read as a variant. */
function firstVariantSegment(cls: string): string {
	const colon = findVariantColon(cls);
	if (colon <= 0) return "";
	const name = cls.slice(0, colon);
	// A bracketed or named-group segment is an RI variant shape, never an
	// attribute name: `[&_p]:`, `group-hover/item:`.
	return PLAIN_SEGMENT_RE.test(name) ? name : "";
}

/** Why a token the grammar matched is no class: see {@link notAClass}. */
type NotAClass =
	| "whitespace-in-bracket"
	| "directive-attribute"
	| "identifier"
	| "empty-bracket"
	| "subscript"
	| "property-access";

/**
 * Whether the token `cls`, a file's text and followed by `next`, is a framework
 * directive attribute: see {@link DIRECTIVE_NAMESPACES}.
 *
 * Vue's `@update:visible="…"` is the `@` case, the one namespace that cannot be
 * recognized by name: `@sm:flex` and `@container/main:block` are RI's own
 * container variants. An event name is an attribute name, so a `=` follows it.
 */
function isDirectiveAttribute(cls: string, next: string | undefined): boolean {
	const namespace = firstVariantSegment(cls);
	if (namespace === "") return false;
	return (
		DIRECTIVE_NAMESPACES.has(namespace) ||
		DIRECTIVE_NAMESPACE_PREFIX_RE.test(namespace) ||
		(namespace.charCodeAt(0) === CC_AT && next === "=")
	);
}

/**
 * Why the token `cls` is no class, or null when it may be one: the scan's one
 * table of what the grammar matches and a class never is. `as` is how its text
 * was written, and `next` the character after it. The variants are stripped by
 * the compiler's grammar, so all but the first two rows read the base the engine
 * would resolve.
 *
 * - `whitespace-in-bracket`: tested on the whole token, since a space in a
 *   variant's own bracket (`group-[&[a b]]:flex`) makes the class as unreachable
 *   as one in a value does.
 * - `directive-attribute`: {@link isDirectiveAttribute}, in a file's text alone.
 *   In a class list the same token is a class, and a project's own `@custom use
 *   { … }` has to survive being written there.
 * - `identifier`: a capital outside the author's spans marks a JS identifier
 *   (`FooBar`, `useState`). The spans are stripped only once a capital turns up,
 *   so the common all-lowercase token pays one test.
 * - `empty-bracket`, `subscript`, `property-access`: {@link EMPTY_BRACKET_RE},
 *   {@link INDEX_ACCESS_RE}, {@link PROPERTY_ACCESS_RE}. A utility's arbitrary
 *   value always follows `-`, or `/` when it is a modifier.
 */
export function notAClass(cls: string, as: ScannedAs, next: string | undefined): NotAClass | null {
	const { utility: base, important } = utilityOf(cls);
	const unbanged = important ? cls.slice(0, -1) : cls;
	if (unbanged.includes("[") && BRACKET_WHITESPACE_RE.test(unbanged)) {
		return "whitespace-in-bracket";
	}
	if (as === "text" && isDirectiveAttribute(unbanged, next)) return "directive-attribute";
	if (HAS_UPPERCASE_RE.test(base) && HAS_UPPERCASE_RE.test(base.replace(AUTHORED_SPAN_RE, ""))) {
		return "identifier";
	}
	if (base.includes("[")) {
		if (EMPTY_BRACKET_RE.test(base)) return "empty-bracket";
		if (INDEX_ACCESS_RE.test(base)) return "subscript";
		if (PROPERTY_ACCESS_RE.test(base)) return "property-access";
	}
	return null;
}
