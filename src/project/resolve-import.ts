/**
 * The Node resolver for `@import` inlining — the only IO half of the feature,
 * kept apart from imports.ts so the inliner stays importable from the editor
 * entry and browser bundles. Shapes, in order: relative (to the importer, or
 * `cwd` for an entry with no path); root-relative, under `root` and then as the
 * absolute path an alias to a folder produces; an alias (path-aliases.ts),
 * before the package, since TypeScript and Vite let an alias shadow one; a
 * package through `require.resolve`, so its `exports` map decides. Remote URLs
 * never reach it (docs/cli.md#import).
 */

import { createRequire } from "node:module";
import { dirname, join, resolve as resolvePath, sep } from "node:path";
import { readStylesheetFile, readTextFile, stampOnDisk } from "./disk.js";
import { canonicalPath } from "./file-identity.js";
import { MISSING } from "./file-miss.js";
import { createPathAliases } from "./path-aliases.js";
import {
	type ImportMiss,
	type ImportResolution,
	type ImportResolver,
	isImportMiss,
} from "./resolver.js";
import { isLocalSpecifier, isRootRelativeSpecifier } from "./specifiers.js";
import type { StampLog } from "./stamps.js";

/**
 * The alias reader every Node resolver shares, so configs are kept across
 * compiles until their mtime changes. An unreadable config declares no alias
 * here: the entry lookup reads `rainbowindex.json` too, and says why (RI-1613).
 */
const aliases = createPathAliases({
	readFile: (path) => {
		try {
			return readTextFile(path);
		} catch {
			return undefined;
		}
	},
	stamp: stampOnDisk,
});

/** The file at `path`, read, or why not; a folder is nothing, since no stylesheet is one. */
function readIfSmallEnough(path: string, fromPackage: boolean): ImportResolution | ImportMiss {
	const read = readStylesheetFile(path);
	// The file this opened, not the specifier's spelling: the entry model compares
	// these (project/file-identity.ts), and each side canonicalises alike.
	if (typeof read === "string") return { path: canonicalPath(path), content: read, fromPackage };
	switch (read.reason) {
		case "missing":
		case "not-a-file":
			return MISSING;
		case "too-large":
		case "unreadable":
			return { ...read, path };
	}
}

/** Whether a read ends a search of several places: a file, or one too large to take. */
function endsSearch(
	read: ImportResolution | ImportMiss,
): read is ImportResolution | Extract<ImportMiss, { reason: "too-large" }> {
	return !isImportMiss(read) || read.reason === "too-large";
}

/**
 * The first of `paths` that opens, or why none did: too large ends the search
 * as reading it would; unreadable beats missing when nothing later opens.
 */
function firstThatOpens(
	paths: readonly string[],
	fromPackage: boolean,
): ImportResolution | ImportMiss {
	let why: ImportMiss = MISSING;
	for (const path of paths) {
		const read = readIfSmallEnough(path, fromPackage);
		if (endsSearch(read)) return read;
		if (read.reason === "unreadable" && why.reason === "missing") why = read;
	}
	return why;
}

/**
 * A root-relative specifier's files, in Vite's order: under the root, then as
 * the absolute path an alias to a folder produces — alone when inside the root.
 */
function underRoot(root: string, specifier: string): string[] {
	const absolute = resolvePath(specifier);
	return absolute.startsWith(`${resolvePath(root)}${sep}`)
		? [absolute]
		: [join(root, specifier), absolute];
}

export interface NodeImportResolverOptions {
	cwd: string;
	root?: string | null;
	aliases?: Readonly<Record<string, string>>;
	declaredAliases?: boolean;
	onAliasConfigs?: (files: readonly string[]) => void;
}

/**
 * What a caller that keeps the answers hears, to stamp them: every file tried,
 * and every package lookup that found nothing, which no stamp covers.
 */
export type ResolverReads = Pick<StampLog, "tried" | "unstampable">;

/**
 * A resolver rooted at `cwd` (docs/node-api.md#import-inlining): the file, or
 * why there is none, which the inliner's RI-1041 says. `root` defaults to
 * `cwd`, the project's folder for every command, the PostCSS plugin (Vite hands
 * its `root` as `cwd`) and the lint rules. `null` names no project, for a `cwd`
 * that only holds the entry: a root-relative specifier is then left as a URL,
 * and only tsconfig `paths`, found from the importing file, map an alias.
 *
 * `reads` hears every file tried, for the project model to stamp what it read.
 */
export function createNodeImportResolver(
	options: NodeImportResolverOptions,
	reads?: ResolverReads,
): ImportResolver {
	const root = options.root === undefined ? options.cwd : options.root;
	const scope = { root, aliases: options.aliases, declared: options.declaredAliases };
	const open = (paths: readonly string[], fromPackage: boolean): ImportResolution | ImportMiss => {
		for (const path of paths) reads?.tried(path);
		return firstThatOpens(paths, fromPackage);
	};
	return (specifier, from) => {
		if (isRootRelativeSpecifier(specifier)) {
			return root === null ? MISSING : open(underRoot(root, specifier), false);
		}
		const base = from === undefined ? options.cwd : dirname(from);
		if (isLocalSpecifier(specifier)) return open([resolvePath(base, specifier)], false);
		const bare = aliases.lookup(specifier, base, scope);
		if (bare.restsOn.length > 0) {
			try {
				options.onAliasConfigs?.(bare.restsOn);
			} catch {
				// A throw from a caller's callback: the import is not read, as for any
				// specifier nothing answers.
				return MISSING;
			}
		}
		// An unreadable aliased file is passed over for the package, and said if
		// that finds nothing either; too large ends the search.
		const aliased = open(bare.files, false);
		if (endsSearch(aliased)) return aliased;
		// createRequire needs a file to resolve from; only its directory need
		// exist, which is how a bare specifier finds the nearest node_modules.
		const anchor = from ?? resolvePath(options.cwd, "__ri_import_anchor__.js");
		let file: string;
		try {
			file = createRequire(anchor).resolve(bare.packageName);
		} catch {
			reads?.unstampable();
			if (aliased.reason === "unreadable") return aliased;
			return bare.matches.length > 0 ? { reason: "alias", matches: bare.matches } : MISSING;
		}
		return open([file], true);
	};
}
