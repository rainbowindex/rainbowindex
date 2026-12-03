// ---------------------------------------------------------------------------
// Attribute sites — the class lists an attribute, a binding or a key is assigned
// ---------------------------------------------------------------------------
// The sites a file writes a class list as an assignment — `class="…"`,
// `className={…}`, `:class="…"`, Svelte's `class:name`, a `className:` key — as
// {@link SiteKind}s, one list per dialect for the file types to take
// (class-extraction.ts). An assigned value is an attribute context: a quoted
// one is a class list, and code is read as an expression (expression.ts). A
// site is read where the file's regions say it stands (sites.ts): in code, a
// tag or a literal it is written, and in a comment or prose it is not.

import { CSS_NAME_CHARS } from "../css/names.js";
import { isWhitespaceCode, skipWhile, skipWhileBack } from "../chars.js";
import type { ScriptText } from "../js/cursor.js";
import { expressionEnd, trimmedRange } from "../js/scan.js";
import { blank } from "../text.js";
import { readAssignedValue, valueStartAfter } from "./assigned-value.js";
import { collectClassishExpression, collectExpression, type ValueVisitor } from "./expression.js";
import type { Regions } from "./regions.js";
import { type SiteKind, siteAt, startsValue } from "./sites.js";
import { type CandidateSink, openSite } from "./sinks.js";
import { scanClassList } from "./token-scan.js";

/** A static `class=` attribute — not `:class=`, `x-bind:class=` or `data-class=`. */
const STATIC_CLASS_ATTRIBUTE_RE = /(?<![:\w-])class\s*=/g;
/** The same for `.html`, where a `-class` attribute is read as well.
 *  `popper-class="p-2 flex"`, `content-class=`, `item-class=` — the idiom
 *  component libraries use to pass a class list down to an inner element — has
 *  always been a class attribute here, and a plain HTML file has no binding
 *  syntax that would make `-class` mean anything else. `:class` and
 *  `x-bind:class` are still excluded: those are expressions, and
 *  `collectBoundExpression` reads them. */
const HTML_CLASS_ATTRIBUTE_RE = /(?<![:\w])class\s*=/g;
/** A class binding: Vue's `:class`/`v-bind:class`, Alpine's `:class`/`x-bind:class`.
 *  The long forms end in the short one, so one pattern reads all four. */
const CLASS_BINDING_RE = /:class\s*=/g;
/** A script file's class attributes: JSX's `className=`, Preact's and Solid's `class=`, twin.macro's `tw=`. */
const SCRIPT_CLASS_ATTRIBUTE_RE = /\b(?:className|class|tw)\s*=/g;
/** Solid's `classList=`. */
const CLASS_LIST_ATTRIBUTE_RE = /\bclassList\s*=/g;
/** A `className`/`class` object key: `{ className: "…" }` in a props object. */
const OBJECT_KEY_RE = /\b(?:className|class)\s*:/g;
/** Svelte's `class:` directive and the class it names — `.` included, so
 *  `class:p-0.5={x}` names `p-0.5`, and a name character past ASCII, as the
 *  token grammar reads one (css/names.ts). */
const SVELTE_CLASS_DIRECTIVE_RE = new RegExp(String.raw`class:([\w${CSS_NAME_CHARS}.-]+)`, "gu");
/** Svelte's `class=` attribute, whose value may be an expression. */
const SVELTE_CLASS_ATTRIBUTE_RE = /\bclass\s*=/g;
/** Astro's `class:list=`, which takes the expressions a `clsx()` call does. */
const ASTRO_CLASS_LIST_RE = /\bclass:list\s*=/g;

/** Reads nothing: for a value that holds no class list unless it is quoted. */
const NOOP_VISITOR: ValueVisitor = () => undefined;

/** A value an assignment site was read to: where it stands, trimmed, and whether it is a class list as written. */
interface AssignedSite {
	/** Where the next site of its kind may start: past the value. */
	readonly next: number;
	/** The value, for the caller to read, or null when the site is only spelled and its value was read as prose. */
	readonly value: {
		readonly from: number;
		readonly to: number;
		readonly isClassList: boolean;
	} | null;
}

/**
 * The name a directive site captures — Svelte's `class:p-0.5={on}` names the
 * class `p-0.5` — as an attribute context and a class list; in a comment or
 * prose, as a sentence's words ({@link collectAssignedValue}).
 */
function collectDirectiveName(sink: CandidateSink, regions: Regions, match: RegExpExecArray): void {
	const name = match[1];
	if (!name) return;
	// The capture holds no whitespace, so it ends where the match does.
	const captureStart = match.index + match[0].length - name.length;
	const written = siteAt(regions, match.index).written;
	const end = captureStart + name.length;
	scanClassList(openSite(sink, written, captureStart, end, "attribute", null), name, captureStart);
}

/**
 * A stretch of a quoted value's text between its expressions, with the word
 * that runs into one blanked, at the end or ends `after` and `before` say an
 * expression touches: `text-` in `text-{size}`, `-row` in `{dir}-row`. The
 * expression completes that class as the code runs, so it is none as written.
 */
function textBetween(stretch: string, after: boolean, before: boolean): string {
	const isWord = (code: number) => !isWhitespaceCode(code);
	const first = after ? skipWhile(stretch, 0, isWord) : 0;
	const last = before ? skipWhileBack(stretch, stretch.length - 1, isWord) + 1 : stretch.length;
	if (first >= last) return blank(stretch);
	return blank(stretch.slice(0, first)) + stretch.slice(first, last) + blank(stretch.slice(last));
}

/**
 * A quoted attribute value, which is a class list — but for the `{…}` a
 * dialect interpolates inside quotes, Svelte's `class="p-2 {on ? 'flex' :
 * ''}"`, which the file's regions read as code (markup-regions.ts). Such an
 * expression is read as one: its string literals are classes, each equality
 * operand among them flagged, and its identifiers and operators are code, so
 * `on` is no class an author wrote. Its braces are no brace group either:
 * `hover:{extra}` writes no `hover:extra`, and no `hover` (see
 * {@link textBetween}).
 *
 * The text around the expressions is scanned as the one class list it is,
 * each expression blanked to spaces (text.ts) so every class keeps its offset
 * and the list its span — a class list's line breaks are whitespace like its
 * spaces, and no long-line guard counts them — which is what a conflict between two of its classes is judged
 * within (editor/class-checks.ts). A `{` the regions leave in the literal —
 * HTML's, Vue's — is text, and is scanned with the rest: a brace group there is
 * reported and read past (token-grammar.ts).
 */
function scanQuotedValue(
	sink: CandidateSink,
	regions: Regions,
	text: ScriptText,
	value: string,
	base: number,
): void {
	const expressions: Array<readonly [start: number, end: number]> = [];
	let blanked = "";
	let from = 0;
	let open = value.indexOf("{");
	while (open !== -1) {
		if (regions.kindAt(base + open) !== "code") {
			open = value.indexOf("{", open + 1);
			continue;
		}
		// It ends where the regions' own JavaScript walk ends it, or with the value.
		const close = expressionEnd(value, open);
		const end = close === -1 ? value.length : close + 1;
		blanked +=
			textBetween(value.slice(from, open), expressions.length > 0, true) +
			blank(value.slice(open, end));
		expressions.push([open + 1, close === -1 ? end : close]);
		from = end;
		open = value.indexOf("{", end);
	}
	if (expressions.length === 0) {
		scanClassList(sink, value, base);
		return;
	}
	scanClassList(sink, blanked + textBetween(value.slice(from), true, false), base);
	for (const [start, end] of expressions) {
		collectExpression(text, base + start, base + end, { values: sink, keys: null });
	}
}

/**
 * The non-empty value assigned after the site `match` found, for the caller to
 * read, and where the next site of its kind may start: past the value. The value span is recorded as an
 * attribute context first.
 *
 * Where the match stands decides how it is read (`siteAt`, regions.ts). In
 * code, a tag or a literal it is a site, and its value is read by that
 * region's quote rule — and has to start where a value can: the backtick
 * after `class:` in a Markdown code span closes the span, and opens no
 * template. In a comment or prose it is no site — a JSDoc paragraph, a `//`
 * aside, a documentation table — and its value, read within that comment or
 * paragraph, is downgraded rather than dropped: it takes no class context,
 * earns no diagnostic and is no value for the caller to read, but its tokens are still
 * read the way the whole-file scan reads the rest of the sentence. Dropping it
 * outright lost its classes wherever the whole-file scan could not cover for
 * it — over `MAX_LINE_LENGTH` that scan drops the line, so on such a line this
 * reading is the only one.
 */
function readAssignedSite(
	sink: CandidateSink,
	text: ScriptText,
	regions: Regions,
	match: RegExpExecArray,
): AssignedSite | undefined {
	const { source } = text;
	const site = siteAt(regions, match.index);
	const after = match.index + match[0].length;
	if (site.written && !startsValue(regions, valueStartAfter(source, after, site))) return;
	const parsed = readAssignedValue(text, after, site);
	if (!parsed) return;
	const valueStart = parsed.valueStart;
	const end = valueStart + parsed.value.length;
	const trimmed = trimmedRange(source, valueStart, end);
	if (!trimmed) return;
	const reader = openSite(sink, site.written, valueStart, end, "attribute", null);
	const next = parsed.end + 1;
	if (site.written) {
		return { next, value: { from: trimmed[0], to: trimmed[1], isClassList: parsed.isClassList } };
	}
	scanClassList(reader, source.slice(trimmed[0], trimmed[1]), trimmed[0]);
	return { next, value: null };
}

/**
 * The value assigned at the site `match` found — `class="…"`, `className: …` —
 * as an attribute context, and where the next site of its kind may start. A
 * quoted value, or a bare one in markup, IS a class list and is tokenized here;
 * a template, a bracketed value or a bare word in code carries code, which
 * `visitor` reads.
 */
function collectAssignedValue(
	sink: CandidateSink,
	text: ScriptText,
	regions: Regions,
	match: RegExpExecArray,
	visitor: ValueVisitor,
): number | undefined {
	const read = readAssignedSite(sink, text, regions, match);
	const value = read?.value;
	if (value) {
		// A class list is tokenized here, and only here: the whole-file scan drops
		// lines past MAX_LINE_LENGTH (a `className` sharing a line with inline SVG
		// path data), and a token only that scan found is never eligible for an
		// attribute or helper origin (CandidateCollector.add). The visitor reads
		// code, so it never sees a class list — as code, the `hover:` of
		// `hover:bg-red-500` is an object key.
		const { from, to } = value;
		if (value.isClassList) scanQuotedValue(sink, regions, text, text.source.slice(from, to), from);
		else visitor(sink, text, from, to);
	}
	return read?.next;
}

/**
 * A binding's value — Vue's `:class`/`v-bind:class`, Alpine's
 * `:class`/`x-bind:class` — at the site `match` found, and where the next site
 * of its kind may start. The value is a JavaScript expression whatever quotes
 * it sits in, so unlike a `class="…"` value it is never a class list itself.
 * Reading `[active ? 'underline' : '', 'flex']` as one reported the whole array
 * as a class with whitespace in its brackets (RI-1412) and gave the identifier
 * in `active ? 'underline' : 'flex'` an attribute origin. Only the expression's
 * string literals and object keys are classes.
 */
function collectBoundExpression(
	sink: CandidateSink,
	text: ScriptText,
	regions: Regions,
	match: RegExpExecArray,
): number | undefined {
	const read = readAssignedSite(sink, text, regions, match);
	if (read?.value) collectClassishExpression(sink, text, read.value.from, read.value.to);
	return read?.next;
}

/** Class attributes whose value is assigned at `re`, the value read by `visitor` when it is not quoted. */
function assigned(re: RegExp, visitor: ValueVisitor = NOOP_VISITOR): SiteKind {
	return {
		re,
		read: (reading, match) =>
			collectAssignedValue(reading.sink, reading, reading.regions, match, visitor),
	};
}

/**
 * A class binding — Alpine's `:class`/`x-bind:class`, Vue's `:class`. Its value
 * is an expression, whose literals and object keys are the classes.
 */
const CLASS_BINDING: SiteKind = {
	re: CLASS_BINDING_RE,
	read: (reading, match) => collectBoundExpression(reading.sink, reading, reading.regions, match),
};

/** Svelte's `class:` directive, which names its class. */
const SVELTE_DIRECTIVE: SiteKind = {
	re: SVELTE_CLASS_DIRECTIVE_RE,
	read: ({ sink, regions }, match) => {
		collectDirectiveName(sink, regions, match);
		return undefined;
	},
};

/** A `className:`/`class:` object key, outside the helper calls whose readers own the keys inside them. */
export const OBJECT_KEY: SiteKind = {
	re: OBJECT_KEY_RE,
	read: (reading, match) =>
		match.index < reading.callReach
			? undefined
			: collectAssignedValue(
					reading.sink,
					reading,
					reading.regions,
					match,
					collectClassishExpression,
				),
};

/** `className=`, `class=`, `tw=` and `classList=`, in script, and in Markdown's raw markup. */
export const SCRIPT_ATTRIBUTES: readonly SiteKind[] = [
	assigned(SCRIPT_CLASS_ATTRIBUTE_RE, collectClassishExpression),
	assigned(CLASS_LIST_ATTRIBUTE_RE, collectClassishExpression),
];

/** Each markup dialect's attribute sites, in the order a tie between two at one place goes. */
export const MARKUP_ATTRIBUTES = {
	html: [assigned(HTML_CLASS_ATTRIBUTE_RE), CLASS_BINDING],
	vue: [CLASS_BINDING, assigned(STATIC_CLASS_ATTRIBUTE_RE)],
	svelte: [SVELTE_DIRECTIVE, assigned(SVELTE_CLASS_ATTRIBUTE_RE, collectClassishExpression)],
	astro: [
		assigned(STATIC_CLASS_ATTRIBUTE_RE, collectClassishExpression),
		assigned(ASTRO_CLASS_LIST_RE, collectClassishExpression),
	],
} as const satisfies Readonly<Record<string, readonly SiteKind[]>>;
