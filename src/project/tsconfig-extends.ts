/**
 * What a tsconfig's `extends` names, resolved TypeScript's way: a relative or
 * absolute path, or a package through its `exports` as `require` would, else
 * its `tsconfig` field, else its `tsconfig.json`. IO-free, like the reader it
 * serves (project/tsconfig.ts): every read goes through the `read` it is handed.
 */

import { isJSONObject, parseJSONC } from "../jsonc.js";
import { isAbsolutePath, joinPath, parentPath, starPattern } from "../paths.js";

/** How a host reads a file: its text, or `undefined` when there is none. */
export type ConfigRead = (path: string) => string | undefined;

/**
 * The conditions a package's `exports` is read with for an `extends`:
 * TypeScript's own for a config lookup, which it resolves as `require` would.
 */
const CONFIG_CONDITIONS: ReadonlySet<string> = new Set(["require", "types", "node", "default"]);

/** The configs `extends` names, resolved from `dir`, in order; one that names nothing is skipped. */
export function extendedConfigs(value: unknown, dir: string, read: ConfigRead): string[] {
	const specifiers = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
	return specifiers.flatMap((specifier) => {
		if (typeof specifier !== "string") return [];
		const resolved = extendedConfig(specifier.replaceAll("\\", "/"), dir, read);
		return resolved === undefined ? [] : [resolved];
	});
}

/**
 * One `extends` entry, TypeScript's way: a relative or absolute path is that
 * file, or — when nothing is there and it does not end in `.json` — that path
 * with `.json` added; anything else is a package, looked up in `node_modules`.
 */
function extendedConfig(specifier: string, dir: string, read: ConfigRead): string | undefined {
	if (isAbsolutePath(specifier) || specifier.startsWith("./") || specifier.startsWith("../")) {
		const path = joinPath(dir, specifier);
		return read(path) !== undefined || path.endsWith(".json") ? path : `${path}.json`;
	}
	const named = /^(@[^/]+\/[^/]+|[^/@][^/]*)(?:\/(.+))?$/.exec(specifier);
	if (named === null) return undefined;
	const [, name, subpath] = named;
	for (let at = dir; ; at = parentPath(at)) {
		if (!at.endsWith("/node_modules")) {
			const found = packageConfig(joinPath(at, `node_modules/${name}`), subpath, read);
			if (found !== undefined) return found;
		}
		if (parentPath(at) === at) return undefined;
	}
}

/**
 * The config a package serves for `subpath`, or its own when there is none:
 * through its `exports` when it has them, which then decide alone; otherwise the
 * file itself, `.json` added when the name has none, and for a folder — the
 * package itself included — the file its `tsconfig` field names, else its
 * `tsconfig.json`.
 */
function packageConfig(
	folder: string,
	subpath: string | undefined,
	read: ConfigRead,
): string | undefined {
	const manifest = manifestAt(folder, read);
	if (manifest?.exports !== undefined && manifest.exports !== null) {
		const targets = exportedPaths(manifest.exports, subpath === undefined ? "." : `./${subpath}`);
		for (const target of targets) {
			const file = joinPath(folder, target);
			if (file.endsWith(".json") && read(file) !== undefined) return file;
		}
		return undefined;
	}
	if (subpath === undefined) return folderConfig(folder, manifest, read);
	const candidate = joinPath(folder, subpath);
	return (
		configFileAt(candidate, read) ?? folderConfig(candidate, manifestAt(candidate, read), read)
	);
}

function manifestAt(
	folder: string,
	read: ConfigRead,
): Readonly<Record<string, unknown>> | undefined {
	// Parsed from the injected reader's text, not through `readJSONFile`: this
	// module runs in the browser too, where the host hands over the files.
	const text = read(joinPath(folder, "package.json"));
	const json = text === undefined ? undefined : parseJSONC(text);
	return isJSONObject(json) ? json : undefined;
}

function folderConfig(
	folder: string,
	manifest: Readonly<Record<string, unknown>> | undefined,
	read: ConfigRead,
): string | undefined {
	const field = manifest?.tsconfig;
	const named = typeof field === "string" ? configFileAt(joinPath(folder, field), read) : undefined;
	return named ?? configFileAt(joinPath(folder, "tsconfig"), read);
}

function configFileAt(path: string, read: ConfigRead): string | undefined {
	const file = path.endsWith(".json") ? path : `${path}.json`;
	return read(file) === undefined ? undefined : file;
}

/**
 * The files a package's `exports` serves for `subpath`, relative to the
 * package, in the order TypeScript tries them: the exact key, else the `*` key
 * with the longest prefix, then the longer key — Node's own order — and within
 * its target every one of {@link CONFIG_CONDITIONS} it names, in the order
 * written. TypeScript moves on from a condition whose file is not a config
 * there, where Node would stop, so each is a candidate.
 */
function exportedPaths(exports: unknown, subpath: string): string[] {
	const map: Readonly<Record<string, unknown>> =
		isJSONObject(exports) && Object.keys(exports).some((key) => key.startsWith("."))
			? exports
			: { ".": exports };
	if (Object.hasOwn(map, subpath) && !subpath.includes("*"))
		return exportTargets(map[subpath], undefined);
	let best: { key: string; prefix: string; star: string } | undefined;
	for (const key of Object.keys(map)) {
		const pattern = starPattern(key);
		if (pattern === null) continue;
		const { prefix, suffix } = pattern;
		if (subpath === prefix || !subpath.startsWith(prefix)) continue;
		if (suffix !== "" && (!subpath.endsWith(suffix) || subpath.length < key.length)) continue;
		if (
			best !== undefined &&
			(prefix.length < best.prefix.length ||
				(prefix.length === best.prefix.length && key.length <= best.key.length))
		) {
			continue;
		}
		best = { key, prefix, star: subpath.slice(prefix.length, subpath.length - suffix.length) };
	}
	return best === undefined ? [] : exportTargets(map[best.key], best.star);
}

function exportTargets(target: unknown, star: string | undefined): string[] {
	if (typeof target === "string") {
		if (!target.startsWith("./")) return [];
		return [star === undefined ? target : target.replaceAll("*", star)];
	}
	if (Array.isArray(target)) return target.flatMap((option) => exportTargets(option, star));
	if (!isJSONObject(target)) return [];
	return Object.entries(target).flatMap(([condition, value]) =>
		CONFIG_CONDITIONS.has(condition) ? exportTargets(value, star) : [],
	);
}
