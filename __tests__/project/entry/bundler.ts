/**
 * A bundler double for the entry model: what a bundler does with the
 * stylesheets the PostCSS plugin hands back, and what a stylesheet holds once
 * it has.
 *
 * It reads an `@import` with a reader of its own rather than the compiler's,
 * so the bundle it assembles is not the compiler's code agreeing with itself.
 * Two bundlers are modelled, and they differ where the real ones do:
 *
 * - a per-file pipeline (css-loader, postcss-cli's import step) runs after
 *   the plugin and inlines each `@import` left in its output: a resource query
 *   or a fragment is dropped for resolution, and a condition wraps the file;
 * - Vite resolves `@import`s before the plugin runs, the way postcss-import
 *   does, and leaves one with a query, or one naming no file, for the browser.
 *
 * Paths are compared as the file they open, through every symlink and in
 * whatever case they are spelled (`realpathSync.native`), which is what a
 * bundler's resolution amounts to and what the compiler compares paths by
 * (src/project/node/file-identity.ts). Spelled two ways, one file would be inlined
 * twice, and the bundle would hold two of everything for the harness's reason
 * rather than the compiler's.
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import postcss, { type ChildNode, type Plugin, type Root } from "postcss";
import { DIRECTIVE_NAMES_SET } from "../../../src/directives/names.js";
import { declared, preflightsIn, rootBlocksIn } from "../../helpers/engine/compiled-css.js";

/** An at-rule a condition on an `@import` wraps the imported file in. */
interface Wrapper {
	readonly name: string;
	readonly params: string;
}

/** An `@import` prelude as a bundler reads it. */
interface BundlerImport {
	/** The file part of the specifier: no query, no fragment. */
	readonly specifier: string;
	/** Whether the specifier carried a resource query or a fragment. */
	readonly query: boolean;
	/** The at-rules the condition spells, outermost first. */
	readonly wrappers: readonly Wrapper[];
}

/**
 * An `@import` prelude as postcss-import reads it: the specifier, and the
 * at-rules its condition spells — `@media` outermost, then `@supports`, then
 * `@layer`. Null for a URL with a scheme or a protocol-relative one, which no
 * bundler inlines; which file the specifier is, is {@link fileOf}'s to say.
 */
export function readAsBundler(prelude: string): BundlerImport | null {
	const read = /^\s*(?:url\(\s*)?["']?([^"')\s]+)["']?\s*\)?\s*(.*?)\s*$/s.exec(prelude);
	if (read === null || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(read[1])) return null;
	const [specifier] = read[1].split(/[?#]/);
	let rest = read[2];
	const inside: Wrapper[] = [];
	const layer = /^layer(?:\(([^)]*)\))?\s*/.exec(rest);
	if (layer !== null) {
		inside.push({ name: "layer", params: (layer[1] ?? "").trim() });
		rest = rest.slice(layer[0].length);
	}
	const supports = /^supports\(((?:[^()]|\([^()]*\))*)\)\s*/.exec(rest);
	if (supports !== null) {
		inside.push({ name: "supports", params: `(${supports[1].trim()})` });
		rest = rest.slice(supports[0].length);
	}
	if (rest !== "") inside.push({ name: "media", params: rest });
	return { specifier, query: specifier !== read[1], wrappers: inside.reverse() };
}

/**
 * The file a bundler opens for a specifier of the project's own: beside the
 * importing file, under the project's root for one spelled from it (`/src/…`,
 * which Vite and webpack 5's `resolve.roots` read there), or through an alias
 * the bundler's config declares. Null for anything else — a package.
 */
export function fileOf(
	specifier: string,
	importer: string,
	root: string,
	alias: Readonly<Record<string, string>> = {},
): string | null {
	if (specifier.startsWith("/")) return join(root, specifier);
	if (/^\.{1,2}\//.test(specifier)) return resolvePath(dirname(importer), specifier);
	for (const [find, folder] of Object.entries(alias)) {
		if (specifier.startsWith(`${find}/`)) return join(root, folder, specifier.slice(find.length));
	}
	return null;
}

/** The file a path opens, or the path itself when it opens nothing. */
export function opens(path: string): string {
	try {
		return realpathSync.native(path);
	} catch {
		return path;
	}
}

/** `css` inside the at-rules `wrappers` spell, outermost first. */
function wrapped(css: string, wrappers: readonly Wrapper[]): string {
	return wrappers.reduceRight(
		(inner, { name, params }) => `@${name}${params === "" ? "" : ` ${params}`} {\n${inner}\n}`,
		css,
	);
}

/**
 * The bundle a per-file pipeline assembles out of the plugin's passes: each
 * `@import` left in an output that names a file the pipeline compiled is
 * replaced by that file's output, inside the at-rules its condition spells;
 * each file is inlined once. `compiled` maps the file each pass was given, as
 * the file it opens, to that pass's output.
 */
export function assemble(
	entryFile: string,
	compiled: ReadonlyMap<string, string>,
	root: string,
): string {
	const seen = new Set<string>();
	const inline = (file: string): string => {
		if (seen.has(file)) return "";
		seen.add(file);
		return (compiled.get(file) ?? "").replace(
			/@import\s+((?:url\(\s*)?["'][^"']+["']\s*\)?[^;]*);/g,
			(whole, prelude: string) => {
				const read = readAsBundler(prelude);
				const named = read === null ? null : fileOf(read.specifier, file, root);
				if (read === null || named === null) return whole;
				const target = opens(named);
				return compiled.has(target) ? wrapped(inline(target), read.wrappers) : whole;
			},
		);
	};
	return inline(entryFile);
}

/**
 * What Vite does to a stylesheet before the plugin runs, as the PostCSS plugin
 * it is there — postcss-import, ahead of every plugin of the project's: each
 * `@import` of the project's own replaced by the nodes of the file it names,
 * which carry their own `source.input.file`, inside the at-rules its condition
 * spells — while `root.source.input.css` stays the file as authored, the only
 * text that still says what it imports. An import with a query, and one naming
 * no file, are left as written; an alias resolves when `alias` declares it, as
 * a Vite config does. A real `vite build` of the same spellings is
 * integrations/vite-css-modules.test.ts's.
 */
export function inliningLikeVite(
	projectRoot: string,
	alias: Readonly<Record<string, string>> = {},
): Plugin {
	return {
		postcssPlugin: "inline-like-vite",
		Once(root) {
			inlineImports(root, root.source?.input.file ?? "", projectRoot, alias, 0);
		},
	};
}

/** `root`, the tree of `file`, with each `@import` {@link inliningLikeVite} reads replaced. */
function inlineImports(
	root: Root,
	file: string,
	projectRoot: string,
	alias: Readonly<Record<string, string>>,
	depth: number,
): Root {
	if (depth > 8) return root;
	for (const node of [...root.nodes]) {
		if (node.type !== "atrule" || node.name !== "import") continue;
		const read = readAsBundler(node.params);
		if (read === null || read.query) continue;
		const named = fileOf(read.specifier, file, projectRoot, alias);
		if (named === null) continue;
		const target = opens(named);
		if (!existsSync(target)) continue;
		const parsed = postcss.parse(readFileSync(target, "utf8"), { from: target });
		const spliced: ChildNode[] = inlineImports(parsed, target, projectRoot, alias, depth + 1).nodes;
		if (spliced.length === 0) {
			node.remove();
			continue;
		}
		let inner: ChildNode[] = spliced;
		for (const { name, params } of [...read.wrappers].reverse()) {
			inner = [postcss.atRule({ name, params }).append(inner)];
		}
		node.replaceWith(inner);
	}
	return root;
}

/**
 * Every directive at-rule there is, as a pattern — from the engine's own name
 * list, so a directive added there is one this counts. Each name is matched
 * whole: `@font` is not `@font-face`, nor `@custom` `@custom-media`.
 */
const DIRECTIVE_AT_RULE_RE = new RegExp(
	[...DIRECTIVE_NAMES_SET].map((name) => `@${name}(?!-)\\b`).join("|"),
	"g",
);

/** What a stylesheet holds of what a compile adds, and of what it must take out. */
export interface Marks {
	/** Preflights (`preflightsIn`, helpers/engine/compiled-css.ts). */
	readonly preflight: number;
	/**
	 * Declarations of the theme's `--color-brand-500`, leaving out the
	 * `:where(:root)` a referencing stylesheet emits.
	 */
	readonly brandToken: number;
	/** Rules on a bare `:root` (`rootBlocksIn`). */
	readonly root: number;
	/**
	 * Directive at-rules left in the output. A `@color {}` that reaches a
	 * browser is an unknown at-rule the browser drops, with the whole theme it
	 * declared — and the counts above cannot see it, because they count what a
	 * compile adds. The one count of the bundler's own.
	 */
	readonly raw: number;
}

/** The {@link Marks} of `css`, read with the markers helpers/engine/compiled-css.ts spells once. */
export function marks(css: string): Marks {
	return {
		preflight: preflightsIn(css),
		brandToken: declared(css, "color-brand-500", { tokenLayer: false }).length,
		root: rootBlocksIn(css),
		raw: (css.match(DIRECTIVE_AT_RULE_RE) ?? []).length,
	};
}
