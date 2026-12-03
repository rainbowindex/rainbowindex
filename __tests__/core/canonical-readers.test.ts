/**
 * The canonical CSS readers, made mandatory.
 *
 * Each concept the compiler reads out of CSS text has one reader: a number, a
 * dimension or an angle (`css/numbers.ts`), opacity (`css/alpha.ts`), CSS
 * whitespace (`src/chars.ts`), a name
 * (`css/names.ts`'s `CSS_NAME_CLASS`), a `var()` reference
 * (`theme/token-refs.ts`'s `varReference`), and the lexing mode a walk runs in
 * (`css/lexer.ts`'s presets). A private reader is a second grammar, wrong at
 * its edges in its own way — `parseFloat` reads `50x` as 50, `String#trim`
 * takes a no-break space CSS reads as text, `[\w-]` reads `café` as `caf` — so
 * this reads the source for the spellings that bypass them, and fails on a new
 * one.
 *
 * Every rule reads the whole of `src/` but what reads no CSS text at all,
 * which is listed with what it reads instead. A list of the modules that do
 * read CSS would miss the next one; this way a new module is read from the
 * day it lands.
 *
 * A match that is right where it stands is listed with the reason. A file
 * whose matches are a migration still to make is listed as pending, with how
 * many lines and where they are going; a count that no longer matches fails
 * either way, so a new bypass cannot hide in a pending file and the list
 * shrinks as the readers move over rather than going stale.
 */

import { describe, expect, it } from "vitest";
import { type Exemptions, holdRule } from "../helpers/policy.js";
import { codeLines, sourceFiles } from "../helpers/repo.js";

/**
 * A spelling that bypasses a canonical reader. An allowed line is picked out by
 * text it contains; a pending file counts its lines.
 */
interface Rule extends Exemptions {
	readonly name: string;
	/** The spelling that bypasses the canonical reader, tested against each line of code. */
	readonly pattern: RegExp;
}

/**
 * What reads no CSS text, so no rule here is its business: a module, or a
 * directory under `src/`, with what it reads instead.
 */
const READS_NO_CSS: ReadonlyArray<{ readonly under: string; readonly reads: string }> = [
	{ under: "src/scanner/", reads: "JavaScript, markup and globs: the source a class is found in" },
	{ under: "src/js/", reads: "JavaScript: the source the scanner and the CLI read" },
	{ under: "src/diagnostics.ts", reads: "the docs origin, a URL" },
	{ under: "src/project/specifiers.ts", reads: "module specifiers" },
	{ under: "src/paths.ts", reads: "file paths" },
	{ under: "src/project/config.ts", reads: "rainbowindex.json values" },
	{
		under: "src/project/preset.ts",
		reads: "playground preset tokens and the links that hold them",
	},
	{ under: "src/cli/optimize.ts", reads: "lightningcss's error text, for the paths in it" },
	{ under: "src/cli/vite-config.ts", reads: "a Vite config's JavaScript" },
	{ under: "src/integrations/snapshot-module.ts", reads: "a JavaScript module's imports" },
	{ under: "src/integrations/lint/rules.ts", reads: "JavaScript source, for the lint rules" },
];

const RULES: readonly Rule[] = [
	{
		name: "a name read with an ASCII character class instead of CSS_NAME_CLASS",
		pattern: /\[[^\]]*(?:\\w|a-z|A-Z)[^\]]*\]/,
		allowed: [
			{ where: "src/css/names.ts", text: "CSS_NAME_CLASS =", why: "the class itself" },
			{
				where: "src/css/names.ts",
				text: "CSS_CUSTOM_IDENT_RE =",
				why: "ASCII by intent: the injection guard for container and anchor names",
			},
			{
				where: "src/css/numbers.ts",
				text: "DIMENSION_RE =",
				why: "a unit, which CSS spells in ASCII letters",
			},
			{
				where: "src/directives/package-imports.ts",
				text: "RI_THEME_IMPORT_PATTERN =",
				why: "ASCII by intent: a shipped theme's file name, narrow so nothing climbs out of the directory",
			},
			{
				where: "src/directives/report.ts",
				text: "/[A-Z]/.test(name)",
				why: "not a name: whether a name holds an uppercase letter",
			},
			{
				where: "src/directives/custom.ts",
				text: "CUSTOM_VARIANT_NAME_RE =",
				why: "ASCII by intent: docs/diagnostics.md pins RI-1017 to an ASCII variant name",
			},
			{
				where: "src/cli/generate-tokens.ts",
				text: "IDENT_RE =",
				why: "not a CSS name: a JavaScript identifier, for a token's export",
			},
			{
				where: "src/migrate/keyframes.ts",
				text: "NOT_NAME_CHARS_WIDE_RE =",
				why: "wider than a name on purpose: a false no here deletes a rule",
			},
			{
				where: "src/migrate/sources.ts",
				text: "/^[A-Za-z]:/",
				why: "not a name: a Windows drive letter in a path",
			},
			{
				where: "src/vocabulary/class-parts.ts",
				text: "ARBITRARY_PROPERTY_RE =",
				why: "a standard property's name, which is ASCII; a custom one reads CSS_VAR_NAME_SRC",
			},
			{
				where: "src/vocabulary/grammar.ts",
				text: "VARIANT_NAME_RE =",
				why: "a variant name in class text, built on CSS_NAME_CLASS",
			},
		],
		pending: [],
	},
	{
		name: "a `var()` reference read by a grammar other than varReference",
		pattern: /var\\\(/,
		allowed: [],
		pending: [{ where: "src/utilities/parser.ts", count: 1, to: "varReference" }],
	},
	{
		name: "a number read with parseFloat or a private grammar instead of css/numbers.ts",
		// `parseFloat`/`parseInt`, and a regex that spells a decimal point
		// beside a digit: `\d+\.`, `\d+(?:\.`, `\.\d`.
		pattern: /parse(?:Float|Int)\(|\\d[*+]?(?:\(\?:)?\\\.|\\\.\\d/,
		allowed: [
			{ where: "src/css/numbers.ts", text: "CSS_NUMBER =", why: "the grammar itself" },
			{ where: "src/css/numbers.ts", text: "CLASS_NUMBER =", why: "the grammar itself" },
			{
				where: "src/css/escape.ts",
				text: "Number.parseInt(hex, 16)",
				why: "not a CSS number: an escape's hex code point",
			},
			{
				where: "src/theme/color-text.ts",
				text: "Number.parseInt(pair(i), 16)",
				why: "not a CSS number: a hex colour's channel",
			},
		],
		pending: [],
	},
	{
		name: "CSS text trimmed or split by `\\s`, which takes a no-break space CSS reads as text",
		pattern: /\\s/,
		allowed: [
			{
				where: "src/chars.ts",
				text: "JS_WHITESPACE_RE =",
				why: "not CSS: JavaScript's whitespace, the class `isJSWhitespace` reads",
			},
		],
		pending: [],
	},
	{
		name: "CSS text trimmed with String#trim instead of trimCSSWhitespace",
		pattern: /\.trim(?:Start|End|Left|Right)?\(\)/,
		allowed: [],
		pending: [],
	},
];

/** Every module under `src/` that reads CSS text: all of them, but those listed as reading none. */
const READ = sourceFiles().filter(
	(file) => !READS_NO_CSS.some(({ under }) => file.startsWith(under)),
);

describe("the canonical CSS readers have no bypass", () => {
	it("exempts only modules that exist", () => {
		const gone = READS_NO_CSS.filter(({ under }) =>
			sourceFiles().every((file) => !file.startsWith(under)),
		).map(({ under }) => under);
		expect(gone, "listed as reading no CSS, but no longer there: drop the entry").toEqual([]);
	});

	for (const rule of RULES) {
		it(rule.name, () => {
			const found = READ.flatMap((file) =>
				codeLines(file)
					.filter(([, text]) => rule.pattern.test(text))
					.map(([line, text]) => ({ where: file, text, line })),
			);
			holdRule(found, rule, "read through the canonical reader instead");
		});
	}

	it("a CSS word compared with String#toLowerCase instead of keyword()", () => {
		// `toLowerCase` folds past ASCII — the Kelvin sign to `k` — and CSS
		// compares ASCII case-insensitively (css/keywords.ts' `keyword`; an
		// HTML tag name or a file extension folds through chars.ts'
		// `asciiLowercase`). Held for the whole of `src/`, scanner and
		// integrations included: a word any reader compares is ASCII-folded.
		const found = sourceFiles().flatMap((file) =>
			codeLines(file)
				.filter(([, text]) => /\.toLowerCase\(\)/.test(text))
				.map(([line, text]) => ({ where: file, text, line })),
		);
		holdRule(
			found,
			{
				allowed: [
					{
						where: "src/project/tsconfig.ts",
						text: "CONFIG_DIR.toLowerCase()",
						why: "not CSS: TypeScript's own case-insensitive configDir compare, folded as TypeScript folds it",
					},
				],
				pending: [],
			},
			"compare it as a keyword() instead",
		);
	});
});
