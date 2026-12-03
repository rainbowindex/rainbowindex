/**
 * Where a stylesheet declares each name its directives define — a custom
 * utility, a custom variant, a token of a scale — for a host that goes to a
 * declaration or renames one: read by the directive parser's own reading of the
 * stylesheet (directives/extract.ts) and of each body (directives/entries/scan.ts),
 * so a commented-out directive declares nothing, and a block a scale lifts into
 * a utility is that utility's declaration.
 */

import { CC_SEMICOLON, isCSSWhitespace, trimCSSWhitespaceEnd } from "../chars.js";
import { readDirectiveText } from "../css/comments.js";
import { colorHalfSpans } from "../directives/color-entry-value.js";
import { type ScannedEntry, scanEntries } from "../directives/entries/scan.js";
import { extractDirectives } from "../directives/extract.js";
import { type BodySpec, type ExtractedDirective, isEntriesBody } from "../directives/foundation.js";
import type { DirectiveType } from "../directives/names.js";
import { DIRECTIVES } from "../directives/registry.js";
import { variantOf } from "../directives/resolver.js";
import { DISCARD } from "../report.js";

/** One name a stylesheet declares, and where. */
export interface DeclarationSite {
	/** What the name is: a custom utility (`@utility`, or a block a scale lifts), a custom variant, or a token. */
	readonly kind: "utility" | "variant" | "token";
	/** The directive it is declared in, without its `@`. */
	readonly directive: DirectiveType;
	/**
	 * The name as the theme holds it: a utility's class name without its `-*`
	 * (`rounded-roof` for `roof-*` inside `@rounded`), a variant's, a token's key.
	 */
	readonly name: string;
	/** [start, end) of the name as written in the stylesheet. */
	readonly span: readonly [start: number, end: number];
	/**
	 * A `key: value` token's value as written, [start, end) in the stylesheet,
	 * trimmed of the whitespace and the `;` around it. Absent for every other
	 * site: a utility, a variant, a token declared by a block.
	 */
	readonly value?: readonly [start: number, end: number];
	/**
	 * For a `@color` token whose value is a light/dark pair — `a / b`, or one
	 * `light-dark(a, b)` — where each half stands, [start, end) in the
	 * stylesheet: what the directive parser reads as the light and the dark
	 * colour (directives/color-entry-value.ts' `colorHalfSpans`).
	 */
	readonly halves?: readonly [
		light: readonly [start: number, end: number],
		dark: readonly [start: number, end: number],
	];
}

/** A utility name's `-*`, as written in a prelude (`-*`) or as a block's selector (`-\*`). */
const FUNCTIONAL_SUFFIX_RE = /-\\?\*$/;

/**
 * Every name `css` declares, in the order it declares them. A name declared
 * twice is two sites; the theme keeps the later one.
 */
export function declarationSites(css: string): DeclarationSite[] {
	const sites: DeclarationSite[] = [];
	for (const directive of extractDirectives(css, DISCARD)) {
		sites.push(...sitesOf(css, directive));
	}
	return sites;
}

/** The sites one directive declares. */
function sitesOf(css: string, directive: ExtractedDirective): DeclarationSite[] {
	const { type, modifier } = directive;
	// A prelude that names what the directive defines. A `@utility` group's
	// blocks are its row's utility blocks, which name themselves.
	if (modifier && (type === "utility" || type === "custom")) {
		return preludeSite(css, directive, type === "utility" ? "utility" : "variant", modifier);
	}
	const row = DIRECTIVES[type];
	// A prelude keyword names a body of another grammar — `@color dark`'s
	// options — which declares nothing.
	if (modifier && variantOf(row.prelude, modifier) !== undefined) return [];
	if (!isEntriesBody(row.body) || row.keys === "options") return [];
	return blockSites(css, directive, row.body);
}

/** `@utility name { … }` or `@custom name { … }`: the name in the prelude. */
function preludeSite(
	css: string,
	{ type, span, bodyStart }: ExtractedDirective,
	kind: DeclarationSite["kind"],
	written: string,
): DeclarationSite[] {
	// A `@custom`'s inline form holds its selector after the name: `hocus (&:hover)`.
	const [own = ""] = written.split(/[\t\n\f\r (]/, 1);
	const name = own.replace(FUNCTIONAL_SUFFIX_RE, "");
	if (name === "") return [];
	const at = css.indexOf(name, span[0] + type.length + 1);
	if (at === -1 || at >= bodyStart) return [];
	return [{ kind, directive: type, name, span: [at, at + name.length] }];
}

/**
 * The names a body's entries declare: a block the row lifts is a utility of its
 * family (`spec.utilityBlocks`), or of its own name in a `@utility` group; any
 * other block or `key: value` is a token.
 */
function blockSites(
	css: string,
	{ type, body, bodyStart }: ExtractedDirective,
	spec: BodySpec,
): DeclarationSite[] {
	const { text, place } = readDirectiveText(body, bodyStart);
	const sites: DeclarationSite[] = [];
	for (const entry of scanEntries(text, spec.grammar, place)) {
		const site = entrySite(css, type, entry, spec);
		if (site !== null) sites.push(site);
	}
	return sites;
}

/** The site one entry declares, or `null` for one that declares none: a removal, a stray, an unclosed one. */
function entrySite(
	css: string,
	directive: DirectiveType,
	entry: ScannedEntry,
	spec: BodySpec,
): DeclarationSite | null {
	const [start, end] = entry.at;
	if (entry.kind === "declaration") {
		const text = css.slice(start, end);
		const written = writtenKey(text);
		const value = valueSpan(text, written.length, start);
		const site: DeclarationSite = {
			kind: "token",
			directive,
			name: entry.key,
			span: [start, start + written.length],
		};
		if (value === null) return site;
		const halves = directive === "color" ? colorHalfSpans(css.slice(value[0], value[1])) : null;
		return halves === null
			? { ...site, value }
			: {
					...site,
					value,
					halves: [
						[value[0] + halves[0][0], value[0] + halves[0][1]],
						[value[0] + halves[1][0], value[0] + halves[1][1]],
					],
				};
	}
	if (entry.kind !== "block") return null;
	const lifted = spec.utilityBlocks;
	if (lifted === null || lifted.claims?.(entry.written, entry.block, DISCARD) === true) {
		return {
			kind: "token",
			directive,
			name: entry.name,
			span: [start, start + entry.written.length],
		};
	}
	const written = entry.written.replace(FUNCTIONAL_SUFFIX_RE, "");
	const own = entry.name.replace(FUNCTIONAL_SUFFIX_RE, "");
	const name = lifted.prefix === null ? own : `${lifted.prefix}-${own}`;
	return { kind: "utility", directive, name, span: [start, start + written.length] };
}

/**
 * Where a `key: value` entry's value stands in the stylesheet: past the colon
 * after its key (`keyEnd` into `entry`), trimmed of CSS whitespace and of the
 * `;` that ends it; null when there is none to read.
 */
function valueSpan(entry: string, keyEnd: number, at: number): readonly [number, number] | null {
	const colon = entry.indexOf(":", keyEnd);
	if (colon === -1) return null;
	let from = colon + 1;
	let to = entry.length;
	while (from < to && isCSSWhitespace(entry.charCodeAt(from))) from++;
	if (entry.charCodeAt(to - 1) === CC_SEMICOLON) to--;
	while (to > from && isCSSWhitespace(entry.charCodeAt(to - 1))) to--;
	return from === to ? null : [at + from, at + to];
}

/** A `key: value` entry's key as written: up to its first colon no backslash escapes, trailing whitespace gone. */
function writtenKey(entry: string): string {
	const colon = entry.search(/(?<!\\):/);
	return trimCSSWhitespaceEnd(colon === -1 ? entry : entry.slice(0, colon));
}
