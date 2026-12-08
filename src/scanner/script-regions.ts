// ---------------------------------------------------------------------------
// Script regions — JavaScript, the JSX elements in it, and every dialect's tags
// ---------------------------------------------------------------------------
// A script's code, literals and comments, read on js/cursor.ts's
// `CodeCursor`, so a file's regions end a literal, a comment and a regular
// expression where an expression's walk ends them; and in JSX, an element's
// tags, attribute values and text, read here as the cursor's JSX reader. A `<`
// that does not turn out to open an element — a comparison, a TypeScript type
// parameter list ({@link typeParametersAt}) — is read on as code. A tag is
// read here in every dialect, JSX's and markup's, each by its grammar
// ({@link TagGrammar}): its expressions are script, and a JSX tag's value may
// be an element.

import {
	CC_BRACE_OPEN,
	CC_EQUALS,
	CC_GREATER_THAN,
	CC_LESS_THAN,
	CC_PAREN_OPEN,
	CC_SLASH,
	isDigitCode,
	isQuoteCode,
	isUnicodeSpaceCode,
	skipWhile,
} from "../chars.js";
import { isJSIdentifierCode } from "../js/chars.js";
import { CodeCursor } from "../js/cursor.js";
import {
	closingMarkupQuote,
	CODE,
	COMMENT,
	type Failed,
	failed,
	indexOfBefore,
	isFailed,
	LITERAL,
	nextTurn,
	type RegionKind,
	type RegionReader,
	TAG,
	TEXT,
	TEXT_TURNS,
} from "./region-reader.js";

/** Read the script block `source[from, to)`, with JSX elements when `jsx`, into `out`. */
export function lexScript(out: RegionReader, from: number, to: number, jsx: boolean): void {
	out.nested(
		() => readCode(out, from, to, jsx, false),
		() => readCode(out, from, to, false, false),
	);
}

/**
 * Read the expression that opens at `open`, its delimiter `opener` characters
 * long: code, to the `}` that closes it, or to `to` when none does, which the
 * reading records ({@link RegionReader.container}). What follows it is `next`,
 * from the index returned, just past it.
 */
export function lexExpression(
	out: RegionReader,
	open: number,
	to: number,
	{ jsx, next, opener = 1 }: { jsx: boolean; next: RegionKind; opener?: number },
): number {
	out.mark(open, CODE);
	const from = open + opener;
	const closed = out.nested(
		() => readCode(out, from, to, jsx, true),
		() => readCode(out, from, to, false, true),
	);
	out.container(open, closed === -1 ? -1 : closed - 1);
	const end = closed === -1 ? to : closed;
	out.mark(end, next);
	return end;
}

/**
 * Read `source[from, to)` as JavaScript — with JSX elements when `jsx` — into
 * `out`, on the JavaScript lexer (js/cursor.ts), so a file's regions end a
 * literal, a comment and a regular expression where an expression's walk ends
 * them. Its recovery is the regions' own ("braces-only"): a `}` closes an
 * expression past a `(` that never closed. When `closesAtBrace`, the code is
 * an expression container, and the `}` that closes it ends the read: the index
 * just past it is returned, or -1 when it never closes. The read starts where
 * an operand is expected, as an expression does.
 */
function readCode(
	out: RegionReader,
	from: number,
	to: number,
	jsx: boolean,
	closesAtBrace: boolean,
): number {
	const s = out.source;
	out.mark(from, CODE);
	const cursor = new CodeCursor(s, from, to, {
		closers: "braces-only",
		expression: closesAtBrace,
		// A `<` that turns out to open no element — a comparison, a type
		// parameter list — is code after all.
		jsx: jsx
			? (lt) => (opensJSX(s, lt + 1) ? out.attempt(lt, () => readJSXElement(out, lt, to)) : -1)
			: undefined,
	});
	while (cursor.next()) {
		const { start, end } = cursor;
		switch (cursor.kind) {
			case "quoted":
				out.mark(start + 1, LITERAL);
				out.mark(cursor.terminated ? end - 1 : end, CODE);
				break;
			case "regex":
				out.mark(start + 1, LITERAL);
				out.mark(end - 1, CODE);
				break;
			case "comment":
				out.mark(start, COMMENT);
				out.mark(end, CODE);
				break;
			case "template-open":
				out.mark(end, LITERAL);
				break;
			case "interpolation-open":
			case "template-close":
				out.mark(start, CODE);
				break;
			case "interpolation-close":
				if (closesAtBrace && cursor.depth === 0) return end;
				out.mark(end, LITERAL);
				break;
			case "jsx":
				out.mark(end, CODE);
				break;
			default:
			// Code, and its braces: already marked.
		}
	}
	return -1;
}

/** Whether the character at `at` may follow a `<` that opens a JSX element: a tag name's first character, or the `>` of a fragment. */
function opensJSX(s: string, at: number): boolean {
	const code = s.charCodeAt(at);
	if (code === CC_GREATER_THAN) return true;
	return isJSIdentifierCode(code) && !isDigitCode(code);
}

/**
 * The rules a dialect writes its start and end tags by, which {@link lexTag}
 * reads one with: JSX's ({@link JSX_TAG}) and each markup dialect's
 * (markup-regions.ts). In every one, a tag's names are a tag region and its
 * quoted values literals by the markup rule ({@link closingMarkupQuote}).
 */
export interface TagGrammar {
	/** Whether a character is space between a tag's names and values. */
	readonly isSpace: (code: number) => boolean;
	/** A name — the tag's, or an attribute's — as one sticky match. */
	readonly name: RegExp;
	/**
	 * Where a `{…}` in the tag is an expression, which is code: nowhere; as an
	 * attribute (a spread) and as a value; or there and inside a quoted value
	 * too, as Svelte's `class="a {b}"`.
	 */
	readonly braces: "none" | "values" | "quoted";
	/** Whether the tag's expressions hold JSX elements. */
	readonly jsx: boolean;
	/**
	 * Whether the tag is a guess at what its `<` opens, as a JSX tag is, whose
	 * `<` may be a comparison or a type parameter list (`<T,>`): text no tag
	 * holds — no name but a fragment's, a `/` not before the `>`, an attribute
	 * with no name — makes it none, and a value neither quoted nor `{…}` is an
	 * element (`icon=<Icon />`) or makes it none. A markup tag passes over what
	 * it does not know, as an HTML parser recovers, and such a value is bare
	 * text to the next space or `>`.
	 */
	readonly strict: boolean;
}

/** A JSX tag or attribute name: an identifier's characters, or `-`, `:` or `.`. An identifier's past ASCII is anything but whitespace. */
const JSX_NAME_RE = /(?:[\w$.:-]|(?!\s)[\u0080-\uffff])+/y;

/** How JSX writes a tag: a guess, its names identifiers, each `{…}` an expression with elements in it. */
const JSX_TAG: TagGrammar = {
	isSpace: isUnicodeSpaceCode,
	name: JSX_NAME_RE,
	braces: "values",
	jsx: true,
	strict: true,
};

/** Index just past the match of the sticky pattern `name` at `at` in `s`, short of `to`, or `at` when none starts there. */
function stickyEnd(name: RegExp, s: string, at: number, to: number): number {
	name.lastIndex = at;
	return at < to && name.test(s) ? Math.min(name.lastIndex, to) : at;
}

/** What {@link lexTag} read: where the tag ends, the name its `<` is followed by, whether a `/` closes it, and how many attributes it has. */
export interface Tag {
	readonly end: number;
	/** The name right after the `<`: "" for a fragment, `<>`, and for a markup end tag. */
	readonly name: string;
	readonly selfClosing: boolean;
	readonly attributes: number;
}

/**
 * Read the start or end tag whose `<` is at `lt` by `grammar`: its names a tag
 * region, each quoted or bare value a literal, each `{…}` the grammar reads
 * as an expression code. Answers where it stopped ({@link Failed}) when the
 * tag, or a quoted value in it, does not close before `to`, or when a strict
 * grammar meets text no tag holds; what was marked is the caller's to keep or
 * forget.
 */
export function lexTag(
	out: RegionReader,
	lt: number,
	to: number,
	grammar: TagGrammar,
): Tag | Failed {
	const s = out.source;
	out.mark(lt, TAG);
	const tagNameEnd = stickyEnd(grammar.name, s, lt + 1, to);
	const name = s.slice(lt + 1, tagNameEnd);
	let i = tagNameEnd;
	// The one strict tag with no name is a fragment, `<>`.
	if (grammar.strict && name === "" && s.charCodeAt(i) !== CC_GREATER_THAN) {
		return failed(skipWhile(s, i, grammar.isSpace));
	}
	let attributes = 0;
	for (;;) {
		i = skipWhile(s, i, grammar.isSpace);
		if (i >= to) return failed(i);
		const code = s.charCodeAt(i);
		if (code === CC_GREATER_THAN) {
			return { end: i + 1, name, selfClosing: s.charCodeAt(i - 1) === CC_SLASH, attributes };
		}
		if (code === CC_SLASH) {
			// A strict tag's `/` closes it; markup's may stand anywhere, as an end tag's does.
			if (grammar.strict && s.charCodeAt(i + 1) !== CC_GREATER_THAN) return failed(i);
			i++;
			continue;
		}
		if (code === CC_BRACE_OPEN && grammar.braces !== "none") {
			// A spread, or a `{/* comment */}`.
			i = lexExpression(out, i, to, { jsx: grammar.jsx, next: TAG });
			attributes++;
			continue;
		}
		// A markup name is empty only before a `=`, whose value it reads.
		const attributeEnd = stickyEnd(grammar.name, s, i, to);
		if (grammar.strict && attributeEnd === i) return failed(i);
		attributes++;
		i = skipWhile(s, attributeEnd, grammar.isSpace);
		if (s.charCodeAt(i) !== CC_EQUALS) continue;
		i = skipWhile(s, i + 1, grammar.isSpace);
		const value = s.charCodeAt(i);
		if (isQuoteCode(value)) {
			const close = closingMarkupQuote(s, i, to);
			const end = close === -1 ? to : close;
			out.mark(i + 1, LITERAL);
			if (grammar.braces === "quoted") lexQuotedBraces(out, i + 1, end, grammar.jsx);
			out.mark(end, TAG);
			if (close === -1) return failed(to);
			i = close + 1;
		} else if (value === CC_BRACE_OPEN && grammar.braces !== "none") {
			i = lexExpression(out, i, to, { jsx: grammar.jsx, next: TAG });
		} else if (grammar.strict) {
			// An element as the value — `icon=<Icon />` — or no value a tag holds.
			const element =
				value === CC_LESS_THAN
					? out.nested(
							() => readJSXElement(out, i, to),
							() => failed(attributeEnd),
						)
					: failed(attributeEnd);
			if (isFailed(element)) return element;
			out.mark(element, TAG);
			i = element;
		} else {
			// A bare value, to the next space or `>`.
			const start = i;
			while (i < to && !grammar.isSpace(s.charCodeAt(i)) && s.charCodeAt(i) !== CC_GREATER_THAN)
				i++;
			out.mark(start, LITERAL);
			out.mark(i, TAG);
		}
	}
}

/** A quoted value `[from, to)` whose `{…}` are expressions: literal, but for each of those, which is code. */
function lexQuotedBraces(out: RegionReader, from: number, to: number, jsx: boolean): void {
	const s = out.source;
	for (let open = s.indexOf("{", from); open !== -1 && open < to; open = s.indexOf("{", open)) {
		open = lexExpression(out, open, to, { jsx, next: LITERAL });
	}
}

/**
 * Where the `<` at `lt` turns out to open a TypeScript type parameter list
 * rather than a JSX element, or -1 when nothing says it does. Before its start
 * tag is read (`tag` null): a first attribute named `extends`, `<T extends
 * U>`, which no element writes. After (`tag` read): a bare start tag whose
 * text opens with `(`, `<T>(x: T) => x`. An element written that way is
 * possible, and is read as code: what is lost is that one element's text.
 */
function typeParametersAt(s: string, lt: number, to: number, tag: Tag | null): number {
	if (tag === null) {
		const name = stickyEnd(JSX_NAME_RE, s, lt + 1, to);
		const at = skipWhile(s, name, isUnicodeSpaceCode);
		const end = stickyEnd(JSX_NAME_RE, s, at, to);
		return name > lt + 1 && end === at + 7 && s.startsWith("extends", at) ? end : -1;
	}
	return tag.attributes === 0 &&
		tag.name !== "" &&
		!/[-.:]/.test(tag.name) &&
		s.charCodeAt(skipWhile(s, tag.end, isUnicodeSpaceCode)) === CC_PAREN_OPEN
		? tag.end
		: -1;
}

/** Read the JSX start or end tag whose `<` is at `lt` ({@link lexTag}), or none where it opens a type parameter list. */
export function lexJSXTag(out: RegionReader, lt: number, to: number): Tag | Failed {
	const typeParameters = typeParametersAt(out.source, lt, to, null);
	return typeParameters === -1 ? lexTag(out, lt, to, JSX_TAG) : failed(typeParameters);
}

/**
 * Read the JSX element whose `<` is at `lt`, children included: their text a
 * text region, each `{…}` code, each nested element read in turn. An end tag
 * closes the innermost open element of its name, and one that names none is
 * passed over, as an HTML parser recovers. Answers the index just past the
 * element, or where it stopped ({@link Failed}) when it is not one: its start
 * tag does not read, it is a type parameter list, or the input ends with it
 * open.
 */
function readJSXElement(out: RegionReader, lt: number, to: number): number | Failed {
	const s = out.source;
	const open = lexJSXTag(out, lt, to);
	if (isFailed(open)) return open;
	if (open.selfClosing) return open.end;
	const typeParameters = typeParametersAt(s, lt, to, open);
	if (typeParameters !== -1) return failed(typeParameters);
	const names = [open.name];
	let i = open.end;
	out.mark(i, TEXT);
	while (i < to) {
		// Text runs to the next `{` or `<`.
		i = nextTurn(TEXT_TURNS, s, i, to);
		if (i >= to) break;
		const code = s.charCodeAt(i);
		if (code === CC_BRACE_OPEN) {
			i = lexExpression(out, i, to, { jsx: true, next: TEXT });
			continue;
		}
		if (s.charCodeAt(i + 1) === CC_SLASH) {
			const gt = indexOfBefore(s, ">", i + 2, to);
			if (gt === -1) {
				i = to;
				break;
			}
			out.mark(i, TAG);
			out.mark(gt + 1, TEXT);
			const at = names.lastIndexOf(s.slice(i + 2, gt).trim());
			if (at !== -1) names.length = at;
			i = gt + 1;
			if (names.length === 0) return i;
			continue;
		}
		const child = opensJSX(s, i + 1) ? out.tryRead(() => lexJSXTag(out, i, to)) : null;
		if (child === null || isFailed(child)) {
			// A `<` that opens no tag is text.
			i++;
			continue;
		}
		if (!child.selfClosing) names.push(child.name);
		out.mark(child.end, TEXT);
		i = child.end;
	}
	return failed(i);
}
