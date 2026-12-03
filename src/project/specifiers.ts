/**
 * What an `@import` specifier is, read off its spelling — a URL, a file of the
 * project's own, a package's or an alias — and the file it names. What a
 * specifier means to the engine, a marker or a preset, is the activation layer's
 * (`classifySpecifier`, directives/activation.ts). IO-free.
 */

import type { ImportResolution } from "./resolver.js";

/** Targets the browser fetches. Inlining these would need the network. */
export function isRemoteTarget(target: string): boolean {
	return target.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(target);
}

/**
 * `/src/tokens.css`: a file from the project's root, as Vite and webpack 5 read
 * it (docs/editor-api.md#reading-imported-files).
 */
export function isRootRelativeSpecifier(specifier: string): boolean {
	return specifier.startsWith("/") && !specifier.startsWith("//");
}

/**
 * One of the project's own files: relative to the importer, or root-relative
 * ({@link isRootRelativeSpecifier}). Past remote targets, the rest are package
 * specifiers.
 */
export function isLocalSpecifier(specifier: string): boolean {
	return (
		specifier.startsWith("./") || specifier.startsWith("../") || isRootRelativeSpecifier(specifier)
	);
}

/**
 * The specifier css-loader's `~` asks for: `~pkg/x.css` and `~@/x.css` are
 * `pkg/x.css` and `@/x.css`, looked up as modules. `~/…` is not that spelling —
 * it is an alias of its own, and stays as written.
 */
export function stripModuleTilde(specifier: string): string {
	return /^~(?!\/)/.test(specifier) ? specifier.slice(1) : specifier;
}

/**
 * How a bare specifier no file answered is written, for the hint: an alias (a
 * first segment no package can have — `@/…`, `@`, `~/…`, `#…`, `$lib/…`), a
 * scoped name (`@styles/x.css`, a package's spelling and an alias's), or none.
 */
export function aliasShape(specifier: string): "alias" | "scoped" | "none" {
	if (isLocalSpecifier(specifier) || isRemoteTarget(specifier)) return "none";
	const [first = "", second] = stripModuleTilde(specifier).split("/");
	if (first.startsWith("@")) {
		return /^@[a-z0-9][\w.-]*$/i.test(first) && second !== undefined ? "scoped" : "alias";
	}
	return /^[a-z0-9][\w.-]*$/i.test(first) ? "none" : "alias";
}

/**
 * Whether an import reached a package's file: the resolver's `fromPackage`
 * ({@link ImportResolution}), else the specifier's shape. It decides whether the
 * inliner drops the file's comments and whether its activation says where the
 * project's stylesheet is built (project/entry-kind.ts).
 */
export function isPackageImport(specifier: string, resolved: ImportResolution): boolean {
	return resolved.fromPackage ?? !isLocalSpecifier(specifier);
}

/**
 * The file an `@import` or `@reference` specifier names, without its query or
 * fragment: `./tokens.css?v=2` opens `./tokens.css`, as in webpack and Vite.
 * Only a suffix is dropped — a leading `#` is a Node subpath import, resolved
 * whole. Every place a specifier becomes a file asks this, so a resolver is
 * handed the file, never the query.
 */
export function specifierFile(specifier: string): string {
	const suffix = specifier.search(/[?#]/);
	return suffix > 0 ? specifier.slice(0, suffix) : specifier;
}
