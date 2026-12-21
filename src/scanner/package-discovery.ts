/**
 * Auto-discovery of `safelist()` source globs from the consumer's installed
 * dependencies.
 *
 * A library opts in by declaring this in its own `package.json`:
 *
 *   {
 *     "rainbowindex": {
 *       "safelistSources": ["./dist/**\/*.{js,mjs}"]
 *     }
 *   }
 *
 * At compile time, this module reads the consumer's `package.json`, walks
 * each declared dependency (`dependencies` + `peerDependencies` —
 * `devDependencies` are intentionally skipped to avoid scanning toolchain
 * packages), resolves the dep's own `package.json`, and turns each glob
 * into an absolute path relative to the dep's install location.
 *
 * The returned globs are scanned beside the user's `@source` directives
 * (scanner/sources.ts, `collectProjectClasses`), in the scan's dependency
 * pass, and trusted there: their patterns are checked here instead.
 *
 * Resolution uses a direct filesystem walk for the dep's `package.json`,
 * starting at `<cwd>/node_modules/<dep>/package.json` and walking up the
 * directory tree until found or root is reached. This intentionally
 * bypasses Node's `require.resolve("<dep>/package.json")` path — modern
 * packages with a strict `exports` field don't expose `./package.json`
 * (the JSON file itself isn't in the export map), so going through the
 * resolver throws `ERR_PACKAGE_PATH_NOT_EXPORTED`. The filesystem walk
 * handles all common layouts: npm, yarn classic, yarn workspaces (hoisting
 * upward), and pnpm symlinks (`existsSync` follows the symlink at
 * `node_modules/<dep>`). Yarn PnP is out of scope.
 */

import { existsSync, realpathSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { convertPathToPattern } from "tinyglobby";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { readPackageManifest } from "../json-file.js";
import { BoundedMap } from "../memo.js";
import { nodeModulesFolders } from "../paths.js";
import { stampOnDisk } from "../project/node/disk.js";
import { type Kept, kept, type ReadLog } from "../project/stamps.js";
import { validateGlobPattern, withoutDotSlash } from "./glob-utils.js";

/**
 * Result of a discovery pass — globs to scan plus what was wrong along the way
 * (an unreadable manifest, a malformed `safelistSources`). The diagnostics are
 * returned rather than thrown so a single broken dependency can't take down a
 * whole compilation.
 */
export interface SafelistDiscoveryResult {
	/**
	 * Absolute globs into the dependencies' installs, each checked here
	 * (relative to its package, no `..`, inside the package root): the scan
	 * trusts them as they are.
	 */
	readonly globs: readonly string[];
	readonly diagnostics: readonly Diagnostic[];
}

const EMPTY: SafelistDiscoveryResult = Object.freeze({ globs: [], diagnostics: [] });

/** Project roots whose discovery is kept, as the scan caches keep theirs (scan-cache.ts). */
const MAX_DISCOVERIES = 8;

/**
 * A per-cwd memo for discovery results, kept as `project/` keeps what it reads
 * (project/stamps.ts). Discovery runs in the PostCSS `Once` hook on every
 * rebuild, and what it saves is reading and parsing each dependency's manifest:
 * a result is kept while the consumer's manifest, and every place a
 * dependency's manifest was found or looked for, carries the stamp it was read
 * at. A dependency can be installed, or a linked package gain
 * `safelistSources`, with the consumer's manifest untouched.
 *
 * A value rather than module state, so its lifetime is its holder's: a process
 * discovers through {@link DEFAULT_DISCOVERIES}, and a test that wants nothing
 * kept from before it makes one of its own ({@link createSafelistDiscoveries}).
 */
export type SafelistDiscoveries = BoundedMap<string, Kept<SafelistDiscoveryResult>>;

/** An empty discovery memo, bounded at {@link MAX_DISCOVERIES} roots, oldest out first. */
export function createSafelistDiscoveries(): SafelistDiscoveries {
	return new BoundedMap(MAX_DISCOVERIES, { evict: "oldest" });
}

/** The memo every discovery in the process keeps its results in unless it is handed another. */
const DEFAULT_DISCOVERIES = createSafelistDiscoveries();

/**
 * Discover safelist sources from every direct dependency of the project
 * rooted at `cwd`, kept in `discoveries`. Returns an empty result when `cwd`
 * has no `package.json` or no qualifying deps.
 */
export function discoverPackageSafelistSources(
	cwd: string,
	discoveries: SafelistDiscoveries = DEFAULT_DISCOVERIES,
): SafelistDiscoveryResult {
	const cwdAbs = resolve(cwd);
	return kept(discoveries, cwdAbs, stampOnDisk, (log) => {
		const consumer = join(cwdAbs, "package.json");
		log.tried(consumer);
		// No consumer package.json — nothing to discover. Not an error; rainbowindex
		// can be used outside a Node project (e.g. ad-hoc CLI invocation).
		const dependencies = existsSync(consumer) ? runtimeDependencies(cwdAbs) : [];
		const installed = dependencies.map((name) => ({
			name,
			manifest: findDepPackageJson(cwdAbs, name, log),
		}));
		return installed.length === 0 ? EMPTY : runDiscovery(installed);
	}).value;
}

/**
 * What the consumer's manifest declares it runs with: its `dependencies` and
 * `peerDependencies`, never its `devDependencies` (the CLI's
 * `declaredDependencies`, cli/project-info.ts, reads those too). A manifest
 * that cannot be read declares nothing: the project's own package.json is not
 * this tool's to diagnose, and the `@source` directives still name every
 * source the author wrote down.
 */
function runtimeDependencies(cwdAbs: string): readonly string[] {
	const consumer = readPackageManifest(join(cwdAbs, "package.json"));
	if (consumer === undefined) return [];
	return [
		...Object.keys(consumer.dependencies ?? {}),
		...Object.keys(consumer.peerDependencies ?? {}),
	];
}

/** A declared dependency, and its manifest where it is installed, or null where it is not. */
interface Installed {
	readonly name: string;
	readonly manifest: string | null;
}

function runDiscovery(installed: readonly Installed[]): SafelistDiscoveryResult {
	const globs: string[] = [];
	const diagnostics: Diagnostic[] = [];
	const invalid = (text: string): void => {
		diagnostics.push(diagnostic("RI-1410", text));
	};

	for (const { name: depName, manifest: depPkgPath } of installed) {
		if (!depPkgPath) {
			// Dep is declared but not installed under any walked `node_modules`.
			// Common during dev; not a warning.
			continue;
		}

		// The dependency is installed — its manifest is there — so a manifest
		// that does not read is worth a warning: the dependency cannot declare
		// safelist sources until its install is repaired.
		const depPkg = readPackageManifest(depPkgPath);
		if (depPkg === undefined) {
			invalid(
				`Couldn't read ${depName}/package.json during safelist discovery: it's unreadable or not a JSON object. Reinstall the dependency.`,
			);
			continue;
		}

		const patterns = depPkg.rainbowindex?.safelistSources;
		if (patterns == null) continue;
		if (!Array.isArray(patterns)) {
			invalid(`Invalid rainbowindex.safelistSources in ${depName}. Use an array of glob strings.`);
			continue;
		}
		if (patterns.length === 0) continue;

		// Resolve through any symlinks so pnpm-style layouts produce stable
		// absolute paths rather than `<cwd>/node_modules/<dep>/…` paths that
		// point into the `.pnpm` store via a symlink.
		//
		// The root is a filesystem path that becomes the static head of a glob,
		// so its glob syntax is escaped (and a Windows path gets forward slashes).
		// Unescaped, a parent directory such as `Dropbox (Personal)` or
		// `site [v2]` turned into a pattern that matched nothing — and nothing
		// warned, because the consumer's own globs still found files.
		const depRoot = convertPathToPattern(realpathOrFallback(dirname(depPkgPath)));
		for (const pattern of patterns) {
			if (typeof pattern !== "string" || !pattern) {
				invalid(
					`Invalid rainbowindex.safelistSources entry in ${depName}. Use a non-empty glob string.`,
				);
				continue;
			}
			// The resulting glob is scanned as it is, with no validateGlobPattern
			// downstream — so dep-authored patterns must pass the same structural
			// checks HERE (relative, no "..", no null bytes), before they earn
			// that trust.
			if (validateGlobPattern(pattern) !== null) {
				invalid(
					`Invalid rainbowindex.safelistSources entry "${pattern}" in ${depName}. Use a pattern relative to the package root, with no ".." segments.`,
				);
				continue;
			}
			// Resolve the glob against the dep's own (escaped) root, which a
			// relative pattern with no `..` stays inside. tinyglobby accepts
			// absolute globs, so we just join + normalise.
			globs.push(posix.normalize(`${depRoot}/${withoutDotSlash(pattern)}`));
		}
	}

	return { globs, diagnostics };
}

/**
 * Walk up from `cwd` looking for `node_modules/<depName>/package.json`, in
 * each `node_modules` folder Node's resolver would look in
 * ({@link nodeModulesFolders}). Returns the first hit, or null if none found,
 * with every place looked at stamped into `log`. Handles scoped packages
 * because `depName` carries its scope (`@scope/pkg`) and joins cleanly.
 */
function findDepPackageJson(cwd: string, depName: string, log: ReadLog): string | null {
	for (const folder of nodeModulesFolders(cwd)) {
		const candidate = join(folder, depName, "package.json");
		log.tried(candidate);
		if (existsSync(candidate)) return candidate;
	}
	return null;
}

function realpathOrFallback(path: string): string {
	try {
		return realpathSync(path);
	} catch {
		return path;
	}
}
