/**
 * Where a stylesheet declares each name its directives define — a custom
 * utility, a custom variant, a token of a scale — for a host that goes to a
 * declaration or renames one. Each directive is read as the resolver reads it
 * (directives/reading.ts), so a site names what the theme holds: a key by its
 * theme spelling (`--DEFAULT` is `DEFAULT`), a block a body lifts by the
 * utility it defines, and nothing the reading refuses. A commented-out
 * directive declares nothing. What is the editor's own is where each name and
 * value stands as written.
 */

import { CC_SEMICOLON } from "../chars.js";
import { firstStop, VALUE_TEXT } from "../css/lexer.js";
import { trimSpan } from "../css/top-level.js";
import { colorHalfSpans } from "../directives/color-entry-value.js";
import type { BodyEntry } from "../directives/entries/scan.js";
import { extractDirectives } from "../directives/extract.js";
import type { ExtractedDirective } from "../directives/foundation.js";
import type { DirectiveType } from "../directives/names.js";
import { type DirectiveReading, readDirective } from "../directives/reading.js";
import { acceptsKey } from "../directives/report.js";
import type { LiftedUtility } from "../directives/utility.js";
import { DISCARD } from "../report.js";

/** One name a stylesheet declares, and where. */
export interface DeclarationSite {
	/** What the name is: a custom utility (`@utility`, or a block a scale lifts), a custom variant, or a token. */
	readonly kind: "utility" | "variant" | "token";
	/** The directive it is declared in, without its `@`. */
	readonly directive: DirectiveType;
	/**
	 * The name as the theme holds it: a utility's class name without its `-*`
	 * (`rounded-roof` for `roof-*` inside `@rounded`), a variant's, a token's key
	 * (`DEFAULT` for `--DEFAULT`).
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

/**
 * Every name `css` declares, in the order it declares them. A name declared
 * twice is two sites; the theme keeps the later one.
 */
export function declarationSites(css: string): DeclarationSite[] {
	const sites: DeclarationSite[] = [];
	for (const directive of extractDirectives(css, DISCARD)) {
		const reading = readDirective(directive, DISCARD);
		if (reading !== null) sites.push(...sitesOf(css, directive, reading));
	}
	return sites;
}

/** The sites one directive declares, in the order its body states them. */
function sitesOf(
	css: string,
	directive: ExtractedDirective,
	reading: DirectiveReading,
): DeclarationSite[] {
	const named = preludeSite(css, directive, reading);
	if (named !== null) return [named];
	const sites = [
		...reading.utilities.map((lifted) => utilitySite(directive.type, lifted)),
		...tokenSites(css, directive.type, reading),
	];
	return sites.sort((a, b) => a.span[0] - b.span[0]);
}

/** `@utility name { … }` or `@custom name { … }`: the name the prelude declares. */
function preludeSite(
	css: string,
	{ type, span, bodyStart }: ExtractedDirective,
	{ spec, prelude }: DirectiveReading,
): DeclarationSite | null {
	const { preludeName } = spec;
	if (preludeName === undefined || prelude === undefined) return null;
	const name = preludeName.nameOf(prelude);
	if (name === null) return null;
	const at = css.indexOf(name, span[0] + type.length + 1);
	if (at === -1 || at >= bodyStart) return null;
	return { kind: preludeName.kind, directive: type, name, span: [at, at + name.length] };
}

/** A utility's `-*`, as a block's selector writes it: `-\*`. */
const ESCAPED_FUNCTIONAL_SUFFIX = "-\\*";

/** A block a body lifts: the utility it defines, at its name as written, `-\*` left off. */
function utilitySite(
	directive: DirectiveType,
	{ utility, entry: { at, written } }: LiftedUtility,
): DeclarationSite {
	const length =
		utility.functional && written.endsWith(ESCAPED_FUNCTIONAL_SUFFIX)
			? written.length - ESCAPED_FUNCTIONAL_SUFFIX.length
			: written.length;
	return { kind: "utility", directive, name: utility.name, span: [at[0], at[0] + length] };
}

/**
 * The tokens a body declares: each `key: value` or `name { … }` entry of a
 * body whose keys name tokens or variants, under a key the row's name check
 * takes. A body of options declares none.
 */
function tokenSites(
	css: string,
	directive: DirectiveType,
	{ spec, entries, report }: DirectiveReading,
): DeclarationSite[] {
	if (spec.keys === "options") return [];
	const sites: DeclarationSite[] = [];
	for (const entry of entries) {
		const site = tokenSite(css, directive, entry);
		// The reading reports nowhere, so the check answers in silence.
		if (site !== null && acceptsKey(report, site.name)) sites.push(site);
	}
	return sites;
}

/** The token one entry declares, or `null` for one that declares none: a stray, an unclosed one. */
function tokenSite(
	css: string,
	directive: DirectiveType,
	entry: BodyEntry,
): DeclarationSite | null {
	const [start, end] = entry.at;
	if (entry.kind === "block") {
		return {
			kind: "token",
			directive,
			name: entry.name,
			span: [start, start + entry.written.length],
		};
	}
	if (entry.kind !== "declaration") return null;
	const text = css.slice(start, end);
	// The colon the scanner ends the key at: the first outside a string, an
	// escape and any bracket.
	const colon = firstStop(text, 0, ":", VALUE_TEXT, (parens, brackets) => parens + brackets === 0);
	const keyEnd = trimSpan(text, [0, colon === -1 ? text.length : colon])[1];
	const site: DeclarationSite = {
		kind: "token",
		directive,
		name: entry.key,
		span: [start, start + keyEnd],
	};
	const value = colon === -1 ? null : valueSpan(text, colon, start);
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

/**
 * Where a `key: value` entry's value stands in the stylesheet: past the colon
 * at `colon` in `entry`, trimmed of CSS whitespace and of the `;` that ends it;
 * null when there is none to read.
 */
function valueSpan(entry: string, colon: number, at: number): readonly [number, number] | null {
	const [from, end] = trimSpan(entry, [colon + 1, entry.length]);
	const [, to] = trimSpan(entry, [
		from,
		entry.charCodeAt(end - 1) === CC_SEMICOLON ? end - 1 : end,
	]);
	return from === to ? null : [at + from, at + to];
}
