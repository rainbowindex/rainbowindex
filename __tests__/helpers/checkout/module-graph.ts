/**
 * The checkout's import graph, for the guards that rule on who imports whom,
 * and the two questions they ask of it: which modules read a name
 * ({@link importersOf}), and which names a set of files reads
 * ({@link namesReadBy}).
 *
 * A specifier is resolved once, to the path of the module it names, by the
 * build scripts' own rule (`sourceOfSpecifier`, scripts/lib/repo.mjs) — the
 * rule the loader hook and the public-API record follow — so a guard and a
 * script never disagree about whether two spellings name the same module. Each
 * edge carries the label a failure prints. The statements are read by
 * `importsOf` (imports.ts), so an `import` quoted in a doc comment is not one.
 */

import { existsSync } from "node:fs";
import { sourceOfSpecifier } from "../../../scripts/lib/repo.mjs";
import { localExports } from "../../../scripts/lib/exports.mjs";
import { type ImportedName, importsOf } from "./imports.js";
import { posixRelative } from "./paths.js";
import { REPO_ROOT, readRepoFile, repoPath, sourceFiles } from "./repo.js";

/** One module a module names: both ends as paths relative to the checkout's root. */
export interface ModuleEdge {
	/** The module that imports. */
	readonly from: string;
	/** The module it names, or null for a package or a builtin. */
	readonly to: string | null;
	/** The specifier as written. */
	readonly specifier: string;
	/** `import type` / `export type` / an `import("…")` type: erased, so never a runtime dependency. */
	readonly typeOnly: boolean;
	/** Whether the statement passes names on: `export … from`, or a binding the module re-exports. */
	readonly reexport: boolean;
	/** What the statement reads, by the named module's own names, or `"*"`. */
	readonly names: readonly ImportedName[] | "*";
	/** The statement's line. */
	readonly line: number;
	/** `from → to` (or the specifier, for a package): the label a failure prints. */
	readonly where: string;
}

/** The extensions a specifier names a module by as written; with none of these, it names the `.ts` source. */
const WRITTEN_EXTENSION = /\.(?:js|ts|tsx|mts|mjs|cjs|json|css)$/;

/**
 * The module a specifier written in `from` names, as a path relative to the
 * root, or null for a package or a builtin. A `.js` specifier names the `.ts`
 * or `.tsx` it is compiled from, or itself with no source beside it
 * (`sourceOfSpecifier`); a specifier with no extension names the `.ts`.
 */
function resolveSpecifier(from: string, specifier: string): string | null {
	const found = sourceOfSpecifier(repoPath(from), specifier, existsSync);
	if (found === null) return null;
	const path = posixRelative(REPO_ROOT, found);
	return WRITTEN_EXTENSION.test(path) ? path : `${path}.ts`;
}

/** The edges of `files` (paths relative to the root), read once each, in file and source order. */
export function moduleGraph(files: readonly string[] = sourceFiles()): ModuleEdge[] {
	return files.flatMap((from) =>
		importsOf(readRepoFile(from), from).map(({ specifier, typeOnly, reexport, names, line }) => {
			const to = resolveSpecifier(from, specifier);
			return {
				from,
				to,
				specifier,
				typeOnly,
				reexport,
				names,
				line,
				where: `${from} → ${to ?? specifier}`,
			};
		}),
	);
}

/** `path` without its leading `src/`: how the layer rules name a module. */
export const underSrc = (path: string): string =>
	path.startsWith("src/") ? path.slice("src/".length) : path;

/**
 * Every edge of the modules under `src/`, both ends as paths under `src/`
 * (a package keeps its specifier as `to`'s null): the engine's own graph.
 */
export function sourceGraph(): ModuleEdge[] {
	return moduleGraph().map((edge) => {
		const from = underSrc(edge.from);
		const to = edge.to === null ? null : underSrc(edge.to);
		return { ...edge, from, to, where: `${from} → ${to ?? edge.specifier}` };
	});
}

/** Whether `edge` reads `name` of the module it names: by that module's own name, or as a whole (`*`). */
const reads = (edge: ModuleEdge, name: string): boolean =>
	edge.names === "*" || edge.names.some((read) => read.name === name);

/**
 * The modules that read `name` from `module`, each once, sorted: by any import
 * or re-export form, a namespace or `export *` read included. Paths are as
 * `edges` names them: under `src/`, by default, as {@link sourceGraph} does.
 *
 *     importersOf("cascade/apply-plan.ts", "planApply") // ["cascade/custom-body.ts", …]
 */
export function importersOf(
	module: string,
	name: string,
	edges: readonly ModuleEdge[] = sourceGraph(),
): string[] {
	const found = edges.filter((edge) => edge.to === module && reads(edge, name));
	return [...new Set(found.map(({ from }) => from))].sort();
}

/** A module whose exports `localExports` can read. */
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/;

/**
 * Each `module#name` that `files` read of the checkout's own modules, through
 * every import, re-export, namespace read and dynamic import, with `module` as
 * a path relative to the root. A read of a script module as a whole reads every
 * value it publishes (helpers/exports.ts' `localExports`).
 */
export function namesReadBy(files: readonly string[]): Set<string> {
	const published = new Map<string, readonly string[]>();
	const everyValue = (module: string): readonly string[] => {
		let values = published.get(module);
		if (values === undefined) {
			values =
				SCRIPT.test(module) && existsSync(repoPath(module))
					? localExports(readRepoFile(module), module).values
					: [];
			published.set(module, values);
		}
		return values;
	};
	const read = new Set<string>();
	for (const { to, names } of moduleGraph(files)) {
		if (to === null) continue;
		const taken = names === "*" ? everyValue(to) : names.map(({ name }) => name);
		for (const name of taken) read.add(`${to}#${name}`);
	}
	return read;
}

/**
 * Every module of the checkout that loading `file` loads, `file` included: its
 * runtime imports, theirs, and so on, as paths relative to the root. A
 * type-only import is erased and loads nothing; a package or a builtin is not
 * followed. `edges` is the graph to walk, read from disk as it goes when none
 * is given.
 */
export function runtimeImportsReachableFrom(
	file: string,
	edges?: readonly ModuleEdge[],
): Set<string> {
	const edgesOf = (from: string): readonly ModuleEdge[] =>
		edges === undefined
			? existsSync(repoPath(from))
				? moduleGraph([from])
				: []
			: edges.filter((edge) => edge.from === from);
	const seen = new Set([file]);
	const queue = [file];
	for (const from of queue) {
		for (const { to, typeOnly } of edgesOf(from)) {
			if (to === null || typeOnly || seen.has(to)) continue;
			seen.add(to);
			queue.push(to);
		}
	}
	return seen;
}
