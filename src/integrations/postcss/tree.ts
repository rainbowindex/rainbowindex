/**
 * The PostCSS plugin's surgery on the tree it was handed: the applying imports
 * it inlines ahead of the decision, the generated stylesheet it splices in
 * after the preamble, and the directives it takes out before anything is
 * emitted. Every function here rewrites `root` in place, and none decides
 * what to compile.
 *
 * At-rule names are read by the engine's one policy (css/at-rules.ts): a CSS
 * at-rule — `@import`, a leading statement — is ASCII case-insensitive, as CSS
 * and the bundler that takes over what is left read it, so `@IMPORT` is an
 * import here as on every text surface; a directive is its name as written.
 */

import postcss, { type AtRule, type ChildNode, type Root } from "postcss";
import { importsEnd, isLeadingStatement, readImportPrelude } from "../../css/imports.js";
import { atRules, isCSSAtRuleNamed } from "../../css/at-rules.js";
import { asciiLowercase } from "../../chars.js";
import { STYLESHEET } from "../../css/lexer.js";
import { hasApplyLikeDirective } from "../../directives/activation.js";
import { isRIImportSpecifier } from "../../directives/package-imports.js";
import { REFERENCE_DIRECTIVE } from "../../directives/names.js";
import { isStrippedAtRule } from "../../directives/strip.js";
import { type ImportResolver, isImportMiss } from "../../project/resolver.js";
import { isLocalSpecifier, specifierFile } from "../../project/specifiers.js";
import type { InlinedTree, Input } from "./decide.js";

/** Whether an at-rule is an `@import`, in any case. */
function isImport(atRule: AtRule): boolean {
	return isCSSAtRuleNamed(atRule.name, "import");
}

/** An `@import` of the package, read the one way every surface reads an import's target. */
function isRainbowIndexImport(atRule: AtRule): boolean {
	if (!isImport(atRule)) return false;
	const target = readImportPrelude(atRule.params)?.target;
	return target !== undefined && isRIImportSpecifier(target);
}

/**
 * The file an unconditional `@import` of the project's own names, from its
 * prelude; null for a package, a URL or a condition.
 */
function readLocalImport(prelude: string): string | null {
	const read = readImportPrelude(prelude);
	if (read === null || read.condition !== "" || !isLocalSpecifier(read.target)) return null;
	return specifierFile(read.target);
}

/**
 * Whether a top-level node belongs to the preamble the generated rules go
 * under: a leading statement ({@link isLeadingStatement}), so an import this
 * plugin leaves for the bundler — a local stylesheet, a remote font — stays
 * above them, and so does a `@namespace`, which a rule above it would make the
 * browser drop, and every `svg|circle` selector in the file with it.
 */
function isPreambleAtRule(node: ChildNode): node is AtRule {
	return (
		node.type === "atrule" &&
		isLeadingStatement(asciiLowercase(node.name), node.nodes !== undefined)
	);
}

/**
 * Whether a stylesheet's text has an `@import` of its own, read where CSS reads
 * one — not in a comment, not in a string, any case.
 */
function hasOwnImport(css: string): boolean {
	return atRules(css, (name) => isCSSAtRuleNamed(name, "import"), STYLESHEET);
}

/**
 * Whether a node is a directive this plugin takes out of the tree before
 * anything is emitted ({@link stripRIDirectiveNodes}): a `@color`, a `@text`,
 * any directive the parser reads, and `@reference` — what the text surfaces
 * strip (directives/strip.ts' `isStrippedAtRule`), less the `@import` that
 * {@link isRainbowIndexImport} reads. What is left in the tree is what
 * `processApply` expands where it stands: `@apply`, its aliases and `@slot`,
 * which are nested inside rules by nature.
 */
function isDirectiveNode(node: ChildNode): boolean {
	return node.type === "atrule" && isStrippedAtRule(node.name) && !isImport(node);
}

/**
 * The preamble of `root`: its leading statements ({@link isPreambleAtRule}), in
 * order, and the index just past the last one, or 0 with none. Comments are looked
 * through, and so are directives, which are taken out of the tree before anything
 * is emitted: an `@import` written after a `@color` block still leads the
 * stylesheet the browser reads. Both callers read it this way, so whether the
 * directives have been stripped yet changes neither answer.
 */
function preamble(root: Root): { readonly statements: readonly AtRule[]; readonly end: number } {
	const statements: AtRule[] = [];
	let end = 0;
	for (const [index, node] of root.nodes.entries()) {
		if (node.type === "comment" || isDirectiveNode(node)) continue;
		if (!isPreambleAtRule(node)) break;
		statements.push(node);
		end = index + 1;
	}
	return { statements, end };
}

/**
 * Inline each local stylesheet the preamble imports that applies classes, so
 * its `@apply` expands against the theme of the stylesheet importing it.
 *
 * Vite inlines every `@import` before this plugin runs. A bundler that does not,
 * such as Next.js, compiles each of those files on its own, where no theme is in
 * scope: every role the file applies is dropped. The inlined rules land after
 * the preamble, so an import left in place stays where CSS reads it, as Vite
 * also hoists it.
 *
 * This does not use `inlineDirectiveImports`, which `compileScannedProject`
 * then runs on the imports that are left. That inliner splices text so that
 * directives can be read, and the text is dropped after analysis. Here the
 * inlined rules are the output, and a text splice would change the output in
 * two ways. A tree rebuilt from text loses each node's source: the file a rule
 * came from, and whatever an earlier plugin mapped. And a rule spliced where
 * its import stood comes before the imports after it, which CSS then ignores.
 * The two inliners still share how an import is read and resolved:
 * {@link readLocalImport} reads the prelude and classifies the specifier with
 * the readers the text inliner uses, and both use the pass's one lookup.
 *
 * Returns the path of every file it inlined, each a dependency of `from`.
 *
 * One level deep, by decision: a file with an `@import` of its own is left to
 * the bundler, which resolves that import as it resolves every other. Inlined
 * here, its import would have to be moved to the preamble of the importing
 * file, ahead of rules it was written after, and nothing yet needs that.
 */
function inlineApplyingImports(root: Root, from: string, imports: ImportResolver): string[] {
	const files: string[] = [];
	const parsed: ChildNode[] = [];
	let kept: ChildNode | undefined;
	// An `@import` written after a `@color` block is in the preamble, and is
	// inlined like one written above it.
	for (const node of preamble(root).statements) {
		const specifier = isImport(node) ? readLocalImport(node.params) : null;
		const file = specifier === null ? null : imports(specifier, from);
		if (
			file === null ||
			isImportMiss(file) ||
			!hasApplyLikeDirective(file.content) ||
			hasOwnImport(file.content)
		) {
			kept = node;
			continue;
		}
		files.push(file.path);
		// Its `@reference` stays behind: it names the theme that file expands
		// against when the bundler compiles it alone, and inlined here it names
		// nothing — the text inliner drops a nested one for the same reason.
		parsed.push(
			...postcss
				.parse(file.content, { from: file.path })
				.nodes.filter((child) => !(child.type === "atrule" && child.name === REFERENCE_DIRECTIVE)),
		);
		node.remove();
	}
	if (parsed.length > 0) {
		// Its own line, after the import it now follows.
		if (!parsed[0].raws.before) parsed[0].raws.before = "\n";
		if (kept === undefined) root.prepend(parsed);
		else kept.after(parsed);
	}
	return files;
}

/**
 * `root` with its applying imports inlined, as the decision and the compile
 * read it: the files that went in, and the text — the tree serialized again
 * only where something went in, because the text read off it before
 * (`input.raw`) is that same text otherwise. `input` is `inputOf(root)`, read
 * before this rewrites the tree. Input from nowhere has no file to resolve an
 * import against, so nothing is inlined into it.
 */
export function inlinedTreeOf(root: Root, input: Input, imports: ImportResolver): InlinedTree {
	const files = input.from === undefined ? [] : inlineApplyingImports(root, input.from, imports);
	return { css: files.length > 0 ? root.toString() : input.raw, files };
}

/**
 * Move every node of `generated` to the front of `root`, after its preamble. The
 * `@import`s it opens with — a font's — go after the project's own instead,
 * where CSS still reads one ({@link importsEnd}): below a `@namespace` of the
 * preamble, or below a `@layer` statement that follows an import, a browser
 * drops them. `printed` (compile/render.ts) writes the text surfaces' output in
 * the same order.
 */
export function prependGenerated(root: Root, generated: Root): void {
	const nodes = generated.nodes;
	// `generated` is discarded by every caller, so it is emptied wholesale rather
	// than a node at a time ({@link spliceNodes}).
	generated.nodes = [];
	const rules = nodes.findIndex((node) => node.type !== "atrule" || !isImport(node));
	const imports = nodes.slice(0, rules === -1 ? nodes.length : rules);

	// After the last statement of the preamble. With none the generated rules
	// lead the file.
	const { statements, end } = preamble(root);
	const above = importsEnd(statements.map(({ name }) => asciiLowercase(name)));
	const importsAt = above === 0 ? 0 : root.nodes.indexOf(statements[above - 1]) + 1;
	if (importsAt === end) {
		spliceNodes(root, nodes, end);
		return;
	}
	// The later place first, so the earlier one's index still holds.
	spliceNodes(root, nodes.slice(imports.length), end);
	spliceNodes(root, imports, importsAt);
}

/**
 * Put `nodes`, whose own parent has let go of them, into `root` at `at`, in one
 * splice.
 *
 * `root.prepend(nodes)` is quadratic twice over, and the generated stylesheet is
 * the large side of this operation — tens of thousands of top-level rules
 * against a few hundred user ones. PostCSS `unshift`s each node into a growing
 * array, and `normalize` detaches each one from its parent with an `indexOf` +
 * `splice`. Both are O(n) per node.
 *
 * Neither is work this call needs: the nodes are detached already, and the final
 * order is known up front rather than reached by n insertions.
 *
 * The output is byte-identical, which takes one non-obvious step: `Root`
 * overrides `normalize` so that a prepend hands the node that *was* first the
 * separator its successor uses. Skip that and the boundary between generated
 * and user CSS loses its newline — the only visible difference between the
 * two paths, and a silent one.
 *
 * Parsed nodes always carry their own `raws.before`, so `prepend`'s other
 * sampling branch never fires here and is not reproduced.
 *
 * Valid only outside a walk, because it moves no cursor of an open `each`, and
 * before the visitors, because it marks nothing dirty. The plugin calls it in
 * `Once`, which PostCSS runs ahead of both.
 */
function spliceNodes(root: Root, nodes: ChildNode[], at: number): void {
	if (nodes.length === 0) return;
	const first = root.first;
	if (at > 0) {
		// Its own line, after the last import of the preamble.
		if (!nodes[0].raws.before) nodes[0].raws.before = "\n";
	} else if (first !== undefined) {
		if (root.nodes.length > 1) first.raws.before = root.nodes[1].raws.before;
		else delete first.raws.before;
	}

	for (const node of nodes) node.parent = root;
	root.nodes = root.nodes.slice(0, at).concat(nodes, root.nodes.slice(at));
}

/**
 * Take the directives out of the tree, wherever in it they are: what they
 * declared is in the generated sections by now, and a directive left behind is
 * not CSS — it goes to the browser as an unknown at-rule and is dropped there.
 *
 * The whole tree rather than its top level, because a directive is read wherever
 * it is written and has to be removed from wherever it was read: an author's
 * `@media print { @color { … } }`, which the directive scanner reads and reports
 * RI-1036 for, and Vite's `@layer base { … }` around a file imported as
 * `@import "./tokens.css" layer(base);`. The text surfaces strip by range rather
 * than by depth (`stripRIDirectives`, directives/strip.ts), to the same result.
 *
 * `@apply`, its aliases and `@slot` are left where they are: those are nested by
 * nature — inside the rule that applies them — and `processApply` expands them
 * after this runs.
 */
export function stripRIDirectiveNodes(root: Root): void {
	root.walkAtRules((atRule) => {
		if (isRainbowIndexImport(atRule) || isDirectiveNode(atRule)) atRule.remove();
	});
}
