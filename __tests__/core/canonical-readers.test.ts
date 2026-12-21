/**
 * The canonical CSS readers, made mandatory.
 *
 * Each concept the compiler reads out of CSS text has its reader: a number, a
 * dimension or an angle (`css/numbers.ts`), an opacity (`css/alpha.ts`), CSS
 * whitespace (`css/whitespace.ts`), a name (`css/names.ts`'s `CSS_NAME_CLASS`),
 * a `var()` reference found in text (`theme/tokens/token-refs.ts`'s
 * `varReference`) and a `var()` call's argument (`css/calls.ts`' `varArgument`),
 * and the lexing mode a walk runs in (`css/lexer.ts`'s presets). A private
 * reader is a second grammar, wrong at its edges in its own way — `parseFloat` reads `50x` as 50,
 * `String#trim` takes a no-break space CSS reads as text, `[\w-]` reads `café`
 * as `caf` — so this reads the source for the spellings that bypass them, and
 * fails on a new one.
 *
 * Every rule reads each line of code in the whole of `src/` but what reads no
 * CSS text at all, which is listed with what it reads instead, and the
 * reader's own module. A list of the modules that do read CSS would miss the
 * next one; this way a new module is read from the day it lands. A class
 * value's number is the one rule read by folder: the class readers are the
 * vocabulary, the utility families and `ri()`, and the folder takes in a new
 * module of theirs the same way.
 *
 * A match that is right where it stands is listed with the reason. A file
 * whose matches are a migration still to make is listed as pending, with how
 * many lines and where they are going; a count that no longer matches fails
 * either way, so a new bypass cannot hide in a pending file and the list
 * shrinks as the readers move over rather than going stale. The bookkeeping is
 * the kit's (`holdCanonical`, helpers/checkout/policy.ts).
 */

import { describe, it } from "vitest";
import { type Canonical, holdCanonical, type Scope } from "../helpers/checkout/policy.js";

/**
 * What reads no CSS text, so no rule here is its business: a module, or a
 * directory under `src/`, with what it reads instead. One that no longer
 * exists fails (`holdCanonical`).
 */
const READS_NO_CSS: readonly Scope[] = [
	{ under: "scanner/", why: "JavaScript, markup and globs: the source a class is found in" },
	{ under: "js/", why: "JavaScript: the source the scanner and the CLI read" },
	{ under: "diagnostics.ts", why: "the docs origin, a URL" },
	{ under: "project/specifiers.ts", why: "module specifiers" },
	{ under: "paths.ts", why: "file paths" },
	{ under: "project/config.ts", why: "rainbowindex.json values" },
	{ under: "project/preset.ts", why: "playground preset tokens and the links that hold them" },
	{ under: "cli/optimize.ts", why: "lightningcss's error text, for the paths in it" },
	{ under: "cli/vite-config.ts", why: "a Vite config's JavaScript" },
	{ under: "integrations/snapshot-module.ts", why: "a JavaScript module's imports" },
	{ under: "integrations/lint/rules.ts", why: "JavaScript source, for the lint rules" },
];

/** Each line of code under `src/` that matches, once, its text the trimmed line. */
const SRC = { root: "src", line: true } as const;

/** What reads CSS text: all of `src/` but what {@link READS_NO_CSS} lists. */
const READS_CSS = { ...SRC, scope: READS_NO_CSS } as const;

/** A spelling that bypasses a canonical reader, named for what it bypasses. */
type Rule = Canonical & { readonly name: string };

const RULES: readonly Rule[] = [
	{
		...READS_CSS,
		name: "a name read with an ASCII character class instead of CSS_NAME_CLASS",
		helper: "CSS_NAME_CLASS (css/names.ts)",
		code: /\[[^\]]*(?:\\w|a-z|A-Z)[^\]]*\]/,
		home: "css/names.ts",
		allowed: [
			{
				where: "css/numbers.ts",
				text: "DIMENSION_RE =",
				why: "a unit, which CSS spells in ASCII letters",
			},
			{
				where: "directives/package-imports.ts",
				text: "RI_THEME_IMPORT_PATTERN =",
				why: "ASCII by intent: a shipped theme's file name, narrow so nothing climbs out of the directory",
			},
			{
				where: "directives/report.ts",
				text: "/[A-Z]/.test(name)",
				why: "not a name: whether a name holds an uppercase letter",
			},
			{
				where: "directives/custom.ts",
				text: "CUSTOM_VARIANT_NAME_RE =",
				why: "ASCII by intent: docs/diagnostics.md pins RI-1017 to an ASCII variant name",
			},
			{
				where: "cli/generate-tokens.ts",
				text: "IDENT_RE =",
				why: "not a CSS name: a JavaScript identifier, for a token's export",
			},
			{
				where: "migrate/keyframes.ts",
				text: "NOT_NAME_CHARS_WIDE_RE =",
				why: "wider than a name on purpose: a false no here deletes a rule",
			},
			{
				where: "migrate/sources.ts",
				text: "/^[A-Za-z]:/",
				why: "not a name: a Windows drive letter in a path",
			},
			{
				where: "vocabulary/class-parts.ts",
				text: "ARBITRARY_PROPERTY_RE =",
				why: "a standard property's name, which is ASCII; a custom one reads CSS_VAR_NAME_SRC",
			},
		],
	},
	{
		...READS_CSS,
		name: "a `var()` reference read by a grammar other than varReference",
		helper: "varReference (theme/tokens/token-refs.ts) or varArgument (css/calls.ts)",
		code: /var\\\(/,
		home: ["theme/tokens/token-refs.ts", "css/calls.ts"],
		pending: [{ where: "utilities/parser.ts", count: 1, to: "varReference" }],
	},
	{
		...READS_CSS,
		name: "a number read with parseFloat or a private grammar instead of css/numbers.ts",
		helper: "the number readers (css/numbers.ts)",
		// `parseFloat`/`parseInt`, and a regex that spells a decimal point
		// beside a digit: `\d+\.`, `\d+(?:\.`, `\.\d`.
		code: /parse(?:Float|Int)\(|\\d[*+]?(?:\(\?:)?\\\.|\\\.\\d/,
		home: "css/numbers.ts",
		allowed: [
			{
				where: "css/escape.ts",
				text: "Number.parseInt(hex, 16)",
				why: "not a CSS number: an escape's hex code point",
			},
			{
				where: "theme/color/color-text.ts",
				text: "Number.parseInt(pair(i), 16)",
				why: "not a CSS number: a hex colour's channel",
			},
		],
	},
	{
		// The readers of a class read its numbers with the shared grammars, so
		// `outline-offset--2` is a signed integer on both sides and `aspect-16/9`
		// a ratio. A private `/^-?\d+$/` beside them is a ladder step written a
		// second time.
		...SRC,
		under: ["utilities", "vocabulary", "merge"],
		name: "a class value's number read with a `\\d` of its own instead of the shared grammars",
		helper: "a ladder step, css/numbers.ts or vocabulary/value-types.ts",
		code: /\\d/,
		home: ["css/numbers.ts", "vocabulary/value-types.ts"],
		allowed: [
			{
				where: "vocabulary/colors.ts",
				text: "COLOR_STOP_SRC =",
				why: "a palette stop: a name a colour writes a variable for, never read for its value",
			},
		],
	},
	{
		...READS_CSS,
		name: "CSS text trimmed or split by `\\s`, which takes a no-break space CSS reads as text",
		helper: "the CSS whitespace readers (css/whitespace.ts)",
		code: /\\s/,
		home: "css/whitespace.ts",
		allowed: [
			{
				where: "chars.ts",
				text: "JS_WHITESPACE_RE",
				why: "isUnicodeSpaceCode's own definition: what `\\s` matches past ASCII, named once",
			},
		],
	},
	{
		...READS_CSS,
		name: "CSS text trimmed with String#trim instead of trimCSSWhitespace",
		helper: "trimCSSWhitespace (css/whitespace.ts)",
		code: /\.trim(?:Start|End|Left|Right)?\(\)/,
		home: "css/whitespace.ts",
	},
	{
		// `toLowerCase` folds past ASCII — the Kelvin sign to `k` — and CSS
		// compares ASCII case-insensitively, as HTML compares a tag name. Held
		// for the whole of `src/`, scanner and integrations included: a word any
		// reader compares is ASCII-folded.
		...SRC,
		name: "a CSS word compared with String#toLowerCase instead of asciiLowercase()",
		helper: "asciiLowercase() (chars.ts)",
		code: /\.toLowerCase\(\)/,
		home: "chars.ts",
		allowed: [
			{
				where: "project/tsconfig.ts",
				text: "CONFIG_DIR.toLowerCase()",
				why: "not CSS: TypeScript's own case-insensitive configDir compare, folded as TypeScript folds it",
			},
		],
	},
];

describe("the canonical CSS readers have no bypass", () => {
	for (const { name, ...rule } of RULES) {
		it(name, () => {
			holdCanonical(rule);
		});
	}
});
