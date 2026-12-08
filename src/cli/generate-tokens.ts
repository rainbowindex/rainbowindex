/**
 * `rainbowindex generate-tokens` — the theme as data, for the places CSS
 * cannot reach.
 *
 * A class name is the right way to style an element, and the wrong way to feed
 * a chart library a series color, tell a canvas what to paint, or hand Figma a
 * palette. Those need the token's value, not a utility that applies it.
 *
 * Two files, because the two audiences want different shapes:
 *
 * - `rainbowindex-tokens.ts` — `tokens.color.brand[500]` as a `var()`
 *   reference, typed `as const` so a typo is a compile error and the editor
 *   completes the names. A `var()` rather than a literal so the value still
 *   follows the cascade: a `[data-theme]` override or a dark-mode flip changes
 *   what it resolves to, which a baked literal could not do.
 * - `tokens.json` — the same theme in the W3C Design Tokens format, which is
 *   what Style Dictionary, Figma plugins, and the rest of that ecosystem read.
 *   Here the values ARE resolved, because a design tool has no cascade to
 *   resolve a `var()` against.
 *
 * Both are deterministic: sorted, derived from the CSS entry alone, so
 * re-running on an unchanged theme rewrites nothing.
 */

import { dirname, join } from "node:path";
import { stop } from "../diagnostics.js";
import { designTokenTree, mapTree, type Tree } from "../theme/tokens/design-tokens.js";
import { docComment, jsonDescription } from "./generated.js";
import { themeFilePlan } from "./theme-read.js";

/** `rainbowindex generate-tokens`'s options. */
export interface GenerateTokensOptions {
	cssFile?: string;
	/** The token module; `tokens.json` lands beside it. */
	output?: string;
}

const TOKENS_FILE = "rainbowindex-tokens.ts";
const TOKENS_JSON_FILE = "tokens.json";

/** A JS identifier can be written `a.b`; anything else needs `a["b"]`. */
const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function key(name: string): string {
	return IDENT_RE.test(name) ? name : JSON.stringify(name);
}

/** A tree of `var()` references as TypeScript source, in the order it holds them. */
function printObject(tree: Tree<string>, indent: string): string {
	const entries = Object.entries(tree);
	if (entries.length === 0) return "{}";
	const inner = entries
		.map(([name, node]) => {
			const value =
				typeof node === "string" ? JSON.stringify(node) : printObject(node, `${indent}\t`);
			return `${indent}\t${key(name)}: ${value},`;
		})
		.join("\n");
	return `{\n${inner}\n${indent}}`;
}

/** How a token module this command wrote, whatever theme it holds, is told from a person's. */
const TOKENS_MODULE = docComment("generate-tokens");

/**
 * How a `tokens.json` this command wrote is told from a person's: by its first
 * key, the W3C format's own `$description`, since JSON has no comments.
 */
const TOKENS_JSON = jsonDescription("generate-tokens");

/**
 * The token module, where `-o` says inside the project, and `tokens.json` beside
 * it, neither over a file of a person's without a copy (`generatedFile`). `-o` onto
 * the name the JSON goes by stops with RI-1621: one file would lose to the other.
 */
export const planTokens = themeFilePlan<GenerateTokensOptions>({
	file: TOKENS_FILE,
	format: TOKENS_MODULE,
	files({ theme, path, source, importPath }) {
		const jsonPath = join(dirname(path), TOKENS_JSON_FILE);
		if (path === jsonPath) {
			throw stop(
				"RI-1621",
				`-o can't name ${TOKENS_JSON_FILE}: that file goes beside the token module. Name the module something else.`,
			);
		}
		const tree = designTokenTree(theme);
		const header = TOKENS_MODULE.header({
			from: source,
			body: `
Every value is a \`var()\` reference, not a literal, so it still follows the
cascade: a \`[data-theme]\` override or a dark-mode flip changes what it
resolves to. Use these where a class can't go: a chart's series colors, a
canvas fill, an inline style computed at runtime.

  import { tokens } from "${importPath}";
  <Chart color={tokens.color.brand[500]} />`,
		});
		const module = `${header}
export const tokens = ${printObject(
			mapTree(tree, (token) => `var(${token.variable})`),
			"",
		)} as const;

export type Tokens = typeof tokens;
`;
		const json = mapTree(tree, (token) => token.json ?? undefined);
		return [
			{ path, content: module },
			{ path: jsonPath, format: TOKENS_JSON, content: TOKENS_JSON.wrap(source, json) },
		];
	},
});
