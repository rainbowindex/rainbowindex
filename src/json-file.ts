/**
 * The one lenient reading of a JSON file a project may or may not keep — a
 * `package.json` beside a config, a manifest under `node_modules` — where an
 * unusable file says nothing and the caller carries on without it. Node-only,
 * so it lives apart from `io.ts`, which the browser bundle reaches through the
 * scanner. A file written for this tool is read strictly instead
 * (`jsonc.ts`), so a typo in it is an error rather than a default.
 */

import { readFileSync } from "node:fs";
import { stripBOM } from "./io.js";
import { isJSONObject } from "./jsonc.js";

/**
 * The file's value, or `undefined` when it is missing, unreadable, or not JSON.
 * A leading byte-order mark is not part of the value: an editor that saves one
 * has not made the file unreadable.
 */
function readJSONFile(path: string): unknown {
	try {
		return JSON.parse(stripBOM(readFileSync(path, "utf8")));
	} catch {
		return undefined;
	}
}

/**
 * {@link readJSONFile}, held to a JSON object: `undefined` for any other value
 * too — a `null` or an array is not one, and reading a field off it would
 * throw or mislead.
 */
export function readJSONObject(path: string): Readonly<Record<string, unknown>> | undefined {
	const value = readJSONFile(path);
	return isJSONObject(value) ? value : undefined;
}

/** The fields of a `package.json` the compiler and the CLI read. */
export interface PackageManifest {
	name?: string;
	dependencies?: Record<string, string>;
	devDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	scripts?: Record<string, string>;
	packageManager?: string;
	type?: string;
	rainbowindex?: {
		// `unknown` because a dependency's manifest is untrusted: validated at use.
		safelistSources?: unknown;
	};
}

const MANIFEST_TEXT_FIELDS = ["name", "packageManager", "type"] as const;

const MANIFEST_MAP_FIELDS = [
	"dependencies",
	"devDependencies",
	"peerDependencies",
	"optionalDependencies",
	"scripts",
] as const;

/** A manifest map's string values: a `package.json` is whatever its author wrote. */
function stringEntries(map: Readonly<Record<string, unknown>>): Record<string, string> {
	const kept: Record<string, string> = {};
	for (const [key, value] of Object.entries(map)) {
		if (typeof value === "string") kept[key] = value;
	}
	return kept;
}

/**
 * The `package.json` at `path` ({@link readJSONObject}), with each field the
 * manifest type declares kept only when it has the declared shape, so
 * `"packageManager": 5` reads as no `packageManager`.
 */
export function readPackageManifest(path: string): PackageManifest | undefined {
	const written = readJSONObject(path);
	if (written === undefined) return undefined;
	const manifest: PackageManifest = {};
	for (const field of MANIFEST_TEXT_FIELDS) {
		const value = written[field];
		if (typeof value === "string") manifest[field] = value;
	}
	for (const field of MANIFEST_MAP_FIELDS) {
		const value = written[field];
		if (isJSONObject(value)) manifest[field] = stringEntries(value);
	}
	const own = written.rainbowindex;
	if (isJSONObject(own)) manifest.rainbowindex = { safelistSources: own.safelistSources };
	return manifest;
}
