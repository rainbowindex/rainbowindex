/**
 * Canonical token references and the reader that records them, shared by the
 * engine's usage scan (engine/index.ts) and the token-layer assembler
 * (compile/assembly.ts). Which variables a token becomes is the theme's
 * (theme/variables.ts); this module reads a reference to one of them, under
 * the family the theme gives it, so what a stylesheet reads and what `:root`
 * writes are named by the same rows.
 *
 * `g`-flag / lastIndex contract: every consumer iterates these with
 * `String.prototype.matchAll()`, which requires the `g` flag and clones the
 * regex before iterating — the shared instances' `lastIndex` is never
 * mutated, so module-level sharing is safe. Do not drive them with
 * `exec()`/`test()` loops without resetting `lastIndex` to 0 first.
 */

import { CSS_WHITESPACE_CLASS } from "../chars.js";
import { THEME_VARIABLES, type UsageSet } from "./variables.js";
import { withoutComments } from "../css/comments.js";
import { keyword } from "../css/keywords.js";
import { STYLESHEET } from "../css/lexer.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { parseDeclaration, parseRuleBody, type RuleBodyNode } from "../css/rule-body.js";

/**
 * `var(--<prefix><name>)` references, `g` and `u` flagged; group 1 is the name
 * after `--<prefix>`, and `varReference("")` reads every custom property.
 *
 * As CSS reads a call: the function's name in any case, whitespace inside its
 * parentheses. The custom property's name is case-sensitive, as CSS has it, and
 * a comment is the caller's to take out first.
 *
 * The name class is {@link CSS_NAME_CLASS}, matched to `CSS_NAME_RE`
 * (css/names.ts), which is what validates a directive's key, so a name a
 * directive accepts is read whole: `var(--duration-café)` is not
 * `--duration-caf`, and `var(--shadow-DEFAULT)` is what bare `shadow` reads.
 *
 * The reference ends at `,` or `)` after any CSS whitespace: a `var()` may carry
 * a fallback, and `var(--color-surface, red)` references the variable as much
 * as `var(--color-surface)` does.
 */
function varReference(prefix: string): RegExp {
	// The function's name folds as CSS folds it, ASCII only, and the variable's
	// does not fold at all: an `i` flag would fold both, and under `u` it folds
	// the Kelvin sign into `k` as well, so the three letters are spelled out.
	const open = String.raw`[vV][aA][rR]\(${CSS_WHITESPACE_CLASS}*--`;
	return new RegExp(`${open}${prefix}(${CSS_NAME_CLASS}+?)${CSS_WHITESPACE_CLASS}*[,)]`, "gu");
}

/** Every `var(--<name>)` reference; group 1 is the name after `--`. */
export const VARIABLE_REF_RE = varReference("");

/** `var(--color-<name>)` references; group 1 is the WHOLE token name. */
export const COLOR_VAR_REF_RE = varReference("color-");

/**
 * The two properties that paint TEXT: `color`, and `-webkit-text-fill-color`,
 * which overrides it wherever both are set and is how a gradient-clipped heading
 * picks its fallback color.
 *
 * What a reference alone cannot answer, and the APCA check
 * (`checkPaletteContrast`, theme/contrast.ts) is its reader: a color is measured
 * against paper and ink where the build writes it as text, and a fill is not,
 * because the color of the label on it is a token of its own.
 */
const TEXT_PROPERTIES: ReadonlySet<string> = new Set(["color", "-webkit-text-fill-color"]);

/** A family of token variables, `--<prefix>-<name>`, that a stylesheet can read. */
interface TokenFamily {
	readonly prefix: string;
	/** What a reference may add after a token's name and still read the token. */
	readonly suffixes: readonly string[];
	/** The {@link TokenUsage} set that records the names a stylesheet reads. */
	readonly used: UsageSet;
}

/**
 * The reference side of every family of {@link THEME_VARIABLES} whose tokens
 * `:root` writes only when something reads them, in the table's order.
 */
const TOKEN_FAMILIES: readonly TokenFamily[] = THEME_VARIABLES.flatMap((row): TokenFamily[] =>
	row.used === null
		? []
		: [
				{
					prefix: row.prefix,
					suffixes: row.suffixes ?? [],
					used: row.used,
				},
			],
);

/** {@link TOKEN_FAMILIES} by prefix. A prefix is one word, so a variable's first dash ends it. */
const FAMILY_BY_PREFIX: ReadonlyMap<string, TokenFamily> = new Map(
	TOKEN_FAMILIES.map((family) => [family.prefix, family]),
);

/**
 * The token a reference to `name` reads: `lg-leading` is the size `lg`, because
 * `:root` writes a size's line height with the size, and `sans--features` the
 * slot `sans`, whose output writes its settings. A name that is nothing but a
 * suffix is a name.
 */
function tokenOf(name: string, suffixes: readonly string[]): string {
	for (const suffix of suffixes) {
		if (name.length > suffix.length && name.endsWith(suffix)) return name.slice(0, -suffix.length);
	}
	return name;
}

/** The names a stylesheet reads, one set per {@link TOKEN_FAMILIES} row. */
export type TokenFamilyUsage = { [U in UsageSet]: Set<string> };

/**
 * Every token a stylesheet reads: one set of names per family — a colour by its
 * whole name, `red-500`, which a writer splits into a ramp's stop where it needs
 * one (`stopsByRamp`, vocabulary/colors.ts) — and the colours read as text.
 */
export interface TokenUsage extends TokenFamilyUsage {
	/** The subset of `usedColorNames` a `color:` declaration reads — the colors
	 *  this stylesheet writes as text. */
	usedTextColorNames: Set<string>;
}

/** A {@link TokenUsage} that is read, never written. */
export type ReadonlyTokenUsage = { readonly [U in keyof TokenUsage]: ReadonlySet<string> };

export function createTokenUsage(): TokenUsage {
	// The family sets come from the table's rows, which the type system cannot
	// follow, so the object is asserted whole here and filled in the next line
	// rather than listed family by family.
	const usage = { usedTextColorNames: new Set() } as TokenUsage;
	for (const { used } of TOKEN_FAMILIES) usage[used] = new Set();
	return usage;
}

/** Add to `set`, and say whether it grew. */
function add<T>(set: Set<T>, value: T): boolean {
	if (set.has(value)) return false;
	set.add(value);
	return true;
}

/** Add everything `from` read to `into`. */
export function mergeTokenUsage(into: TokenUsage, from: ReadonlyTokenUsage): void {
	for (const name of from.usedTextColorNames) into.usedTextColorNames.add(name);
	for (const { used } of TOKEN_FAMILIES) {
		for (const name of from[used]) into[used].add(name);
	}
}

/** Record the colors each text declaration at or under `node` reads, and say whether that added any. */
function recordTextColors(node: RuleBodyNode, usage: TokenUsage): boolean {
	let grew = false;
	for (const statement of node.statements) {
		const declaration = parseDeclaration(statement);
		if (declaration === null || !TEXT_PROPERTIES.has(keyword(declaration.property))) continue;
		for (const [, name] of declaration.value.matchAll(COLOR_VAR_REF_RE)) {
			grew = add(usage.usedTextColorNames, name) || grew;
		}
	}
	for (const block of node.blocks) grew = recordTextColors(block, usage) || grew;
	return grew;
}

/**
 * Record every token `css` reads into `usage`, and say whether that added
 * anything. One pass over its `var()`s, each dispatched on its variable's first
 * dash, with the comments gone first: uncommenting a read is an edit, and the
 * edit is compiled again.
 */
export function recordTokenReferences(css: string, usage: TokenUsage): boolean {
	const text = withoutComments(css, STYLESHEET);
	let grew = false;
	let readsColor = false;
	for (const [, variable] of text.matchAll(VARIABLE_REF_RE)) {
		const dash = variable.indexOf("-");
		const name = variable.slice(dash + 1);
		if (dash === -1 || name === "") continue;
		const prefix = variable.slice(0, dash);
		readsColor ||= prefix === "color";
		const family = FAMILY_BY_PREFIX.get(prefix);
		if (family !== undefined) {
			grew = add(usage[family.used], tokenOf(name, family.suffixes)) || grew;
		}
	}
	return readsColor ? recordTextColors(parseRuleBody(text), usage) || grew : grew;
}
