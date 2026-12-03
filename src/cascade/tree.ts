/**
 * A class's output as a tree — the declarations of a level, and the blocks
 * nested under it — and the two walks over one: visiting every declaration, and
 * rewriting every declaration into a copy.
 *
 * A utility's result, a placed level (`placeUnderBranch`, cascade/wrappers.ts)
 * and a nested block are all this shape, so `!` (cascade/resolve-class.ts), a
 * custom body's `var(--value)` (utilities/custom.ts) and the cascade key
 * (cascade/ordering.ts) walk them here. A custom body's `/alpha` adds declarations
 * per level, which a rewrite of one declaration cannot, so it recurses on its own
 * (`withAlpha`, utilities/custom.ts).
 */

import type { CSSDeclaration, DeclarationTree } from "../utilities/result.js";

/** Visit every declaration in `tree`: a level's own first, then each nested block's, in order. */
export function forEachDeclaration(
	tree: DeclarationTree,
	visit: (declaration: CSSDeclaration) => void,
): void {
	for (const declaration of tree.declarations) visit(declaration);
	for (const block of tree.nested) forEachDeclaration(block, visit);
}

/**
 * `tree` with `rewrite` applied to every declaration, nested blocks included.
 *
 * Every level is a copy, so nothing the tree shares with a cache — a resolved
 * result, a parsed body — is written through; a declaration `rewrite` returns
 * unchanged is the same object. Fields other than the declarations and the
 * nested blocks are carried over as they are.
 */
export function mapDeclarations<T extends DeclarationTree>(
	tree: T,
	rewrite: (declaration: CSSDeclaration) => CSSDeclaration,
): T {
	return {
		...tree,
		declarations: tree.declarations.map(rewrite),
		nested: tree.nested.map((block) => mapDeclarations(block, rewrite)),
	};
}
