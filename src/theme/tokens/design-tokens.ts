/**
 * The theme as design tokens: every variable `:root` writes from the
 * variables table (theme/tokens/variables.ts), filed as a tree by family and path,
 * each with its W3C type and resolved value. What `generate-tokens` writes
 * (cli/generate-tokens.ts), and what any other writer of the theme as data
 * reads, without importing a command.
 */

import { compareCodeUnits } from "../../text.js";
import type { ResolvedTheme } from "../resolved-theme.js";
import type { DesignTokenType } from "../scales.js";
import { THEME_VARIABLES } from "./variables.js";

/** Leaves by name, at any depth: a ramp is its stops, by stop. */
export type Tree<L> = { readonly [name: string]: L | Tree<L> };

/** One token: the variable that holds it, and what a W3C file writes of it. */
export interface Token {
	readonly variable: string;
	/**
	 * Its W3C `$type` — `color`, `dimension`, `fontWeight`, … — and its
	 * `$value` resolved, or null for a token a design-token file leaves out: an
	 * animation's shorthand and a font's feature settings have no W3C type, and
	 * a colour no swatch resolves or a font slot with no family has no value.
	 */
	readonly json: { readonly $type: DesignTokenType; readonly $value: string } | null;
}

function isToken(node: Token | Tree<Token>): node is Token {
	return typeof node.variable === "string";
}

/** A tree as it is filled in. Holds no inherited key, so a token may be named anything. */
type TokenBranch = { [name: string]: Token | TokenBranch };

/**
 * Where a token goes when its name is a branch too: `--color-paper` beside
 * `--color-paper-500`, since `paper` is a semantic colour and a ramp can be named
 * for it. `:root` writes both, so both are tokens.
 *
 * The export format's own key, and no relation of the theme's bare-scale key
 * (theme/scales.ts' `BARE_SCALE_KEY`), which is spelled the same: that one names
 * the value a bare class reads (`rounded`), this one a branch's own value in
 * the exported tree. Either may change without the other.
 */
const OWN_VALUE_KEY = "DEFAULT";

/** The branch at `step`, made when there is none, with a token already there filed inside it. */
function branchAt(tree: TokenBranch, step: string): TokenBranch {
	const found = tree[step];
	if (found !== undefined && !isToken(found)) return found;
	const branch: TokenBranch = Object.create(null);
	if (found !== undefined) branch[OWN_VALUE_KEY] = found;
	tree[step] = branch;
	return branch;
}

function fileToken(tree: TokenBranch, path: readonly string[], token: Token): void {
	let node = tree;
	for (const step of path.slice(0, -1)) node = branchAt(node, step);
	const name = path[path.length - 1];
	const found = node[name];
	if (found !== undefined && !isToken(found)) found[OWN_VALUE_KEY] = token;
	else node[name] = token;
}

function sorted(tree: Tree<Token>): Tree<Token> {
	return Object.fromEntries(
		Object.entries(tree)
			// An object keeps its integer keys first, ascending, whatever order
			// they are set in, so the colour stops read 50, 100, …, 950.
			.sort(([a], [b]) => compareCodeUnits(a, b))
			.map(([name, node]) => [name, isToken(node) ? node : sorted(node)]),
	);
}

/**
 * Every family of the theme's tokens, sorted, for both files, out of the rows
 * `:root` writes from (theme/tokens/variables.ts): each variable a row lists is a token,
 * filed where its row puts it (`ThemeVariable.path`) under the row's prefix and
 * typed as its row types it — so a module reference never names a variable `:root`
 * does not write, and nothing is read back out of a variable's name.
 *
 * A size is `text.lg`, and the line height beside it `text["lg-leading"]`. A ramp,
 * which writes no variable of its own name, is its stops: `color.brand[500]`. A
 * setting the family is one variable of, `--spacing`, is the group itself.
 *
 * Not pruned by usage — what reads the files is code the scanner never sees — and
 * a family with no variable is left out of both. A colour is its light form only,
 * because a design token has one value and the dark form belongs to a mode the
 * spec models separately.
 */
export function designTokenTree(theme: ResolvedTheme): Tree<Token> {
	const tree: TokenBranch = Object.create(null);
	for (const row of THEME_VARIABLES) {
		for (const variable of row.variables(theme)) {
			const { name, type } = variable;
			// A value only where a design-token file writes one, which is where a type is.
			const value = type === null ? undefined : row.tokenValue(theme, variable);
			const json = type === null || value === undefined ? null : { $type: type, $value: value };
			fileToken(tree, [row.prefix, ...variable.path], { variable: name, json });
		}
	}
	return sorted(tree);
}

/** Each token as `make` writes it, leaving out what it makes nothing of and what is left empty. */
export function mapTree<M extends object | string>(
	tree: Tree<Token>,
	make: (token: Token) => M | undefined,
): Tree<M> {
	const entries: [string, M | Tree<M>][] = [];
	for (const [name, node] of Object.entries(tree)) {
		if (isToken(node)) {
			const value = make(node);
			if (value !== undefined) entries.push([name, value]);
			continue;
		}
		const branch = mapTree(node, make);
		if (Object.keys(branch).length > 0) entries.push([name, branch]);
	}
	return Object.fromEntries(entries);
}
