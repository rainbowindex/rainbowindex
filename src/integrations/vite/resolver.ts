/**
 * An `@import` read the way Vite's own CSS pipeline reads it, so what the
 * PostCSS plugin decides about a stylesheet — what it is, where its theme is —
 * rests on the files Vite inlines into it.
 */

import type { Alias, ResolvedConfig } from "vite";
import { aliasNames } from "../../project/config.js";
import { createNodeImportResolver } from "../../project/node/resolve-import.js";
import { type ImportResolver, isImportMiss, lookUpImport } from "../../project/resolver.js";
import { isLocalSpecifier, isRootRelativeSpecifier } from "../../project/specifiers.js";

/**
 * Vite's resolver is asynchronous and the entry model is not (a lint rule asks
 * it synchronously), so this restates the resolver Vite configures for a CSS
 * `@import` (`createCSSResolvers` and the postcss-import `resolve` hook in
 * Vite's css plugin) for the specifiers a stylesheet is written with, in its
 * order: a path from the root that names a file in `publicDir` is that file;
 * the first `resolve.alias` entry that matches rewrites the specifier, by
 * @rollup/plugin-alias's own test; a bare name is tried beside the importing
 * file before it is tried as a package (`preferRelative`); and what is left
 * resolves as the Node resolver rooted at Vite's `root` resolves it — a path
 * from the root under the root, then as the absolute path an alias made it.
 *
 * Vite reads nothing else, so neither does this: not tsconfig `paths`, which
 * Vite applies to no stylesheet's `@import`, and not `aliases` in
 * `rainbowindex.json`, which is for the tools that have no bundler config to
 * read (project/path-aliases.ts).
 *
 * What it cannot restate is resolution only a plugin knows — an alias's
 * `customResolver`, another plugin's `resolveId` — and there the PostCSS plugin
 * judges the tree Vite handed it, which is the fallback it has always had.
 */
export function viteImportResolver(
	config: Pick<ResolvedConfig, "root" | "publicDir"> & {
		readonly resolve: { readonly alias: readonly Alias[] };
	},
): ImportResolver {
	const node = viteNodeResolver(config.root);
	const publicFiles = config.publicDir === "" ? null : viteNodeResolver(config.publicDir);
	return (specifier, from) => {
		if (publicFiles !== null && isRootRelativeSpecifier(specifier)) {
			const served = lookUpImport(publicFiles, `.${specifier}`, undefined);
			if (!isImportMiss(served)) return served;
		}
		const aliased = viteAlias(specifier, config.resolve.alias);
		if (!isLocalSpecifier(aliased) && from !== undefined) {
			const beside = lookUpImport(node, `./${aliased}`, from);
			if (!isImportMiss(beside)) return beside;
		}
		// The last place tried says why nothing answered: a file over the size a
		// stylesheet may be, or one that could not be read, is not a missing one.
		return node(aliased, from);
	};
}

/**
 * The Node lookup rooted at `cwd`, reading what Vite reads of a stylesheet's
 * `@import` past its own aliases: a path, a path from the root, a package —
 * none of the aliases a project declares in files.
 */
function viteNodeResolver(cwd: string): ImportResolver {
	return createNodeImportResolver({ cwd, declaredAliases: false });
}

/** The specifier the first matching alias makes of it — @rollup/plugin-alias's test and rewrite. */
function viteAlias(specifier: string, aliases: readonly Alias[]): string {
	for (const { find, replacement } of aliases) {
		const matches = typeof find === "string" ? aliasNames(find, specifier) : find.test(specifier);
		if (matches) return specifier.replace(find, replacement);
	}
	return specifier;
}
