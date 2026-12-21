/**
 * A project's dependencies, laid out the way a package manager installs them,
 * as files for `testProject` to write.
 *
 * Safelist discovery (scanner/package-discovery.ts) reads the consumer's
 * `package.json`, finds each dependency it names under a `node_modules` it can
 * reach, and reads the `rainbowindex.safelistSources` of that dependency's
 * manifest. Each builder answers the files of one half:
 *
 *     testProject({
 *     	...consumer({ lib: "1.0.0" }),
 *     	...dependency("lib", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
 *     });
 */

import { readRepoFile } from "../checkout/repo.js";
import type { ProjectFiles } from "./test-project.js";

/** Where a manifest sits: the project root, or a folder under it (`app`, a workspace). */
interface Placed {
	/** The folder, relative to the project root, holding the `package.json`. */
	readonly at?: string;
}

const under = (at: string | undefined, path: string): string => (at ? `${at}/${path}` : path);

/**
 * The consumer's `package.json`, naming `dependencies` — or, with `field`, the
 * `peerDependencies` — and nothing else.
 */
export function consumer(
	dependencies: Readonly<Record<string, string>> = {},
	{ at, field = "dependencies" }: Placed & { field?: "dependencies" | "peerDependencies" } = {},
): ProjectFiles {
	return {
		[under(at, "package.json")]: JSON.stringify({ name: "consumer", [field]: dependencies }),
	};
}

/**
 * An installed dependency: its manifest under `node_modules/<name>`, carrying
 * `safelistSources` as given — any value, so a malformed one can be written —
 * or no `rainbowindex` field when it is undefined, plus `manifest`'s other
 * fields and `files` written beside the manifest.
 */
export function dependency(
	name: string,
	safelistSources: unknown,
	{
		at,
		files = {},
		manifest = {},
	}: Placed & { files?: ProjectFiles; manifest?: Readonly<Record<string, unknown>> } = {},
): ProjectFiles {
	const root = under(at, `node_modules/${name}`);
	const field = safelistSources === undefined ? {} : { rainbowindex: { safelistSources } };
	return {
		[`${root}/package.json`]: JSON.stringify({ name, ...manifest, ...field }),
		...Object.fromEntries(
			Object.entries(files).map(([path, content]) => [`${root}/${path}`, content]),
		),
	};
}

/** The engine's published `exports` map, read from its manifest. */
const ENGINE_EXPORTS = (
	JSON.parse(readRepoFile("package.json")) as { exports: Record<string, unknown> }
).exports;

/**
 * The `exports` an installed engine carrying `sheets` declares: the real
 * manifest's entries whose target is one of them — `./dist/` taken off, as the
 * installed layout has it — with `.` the base stylesheet, so a bare
 * `@import "rainbowindex"` finds `index.css`. A pattern entry
 * (`./themes/*.css`) is kept when any sheet matches it.
 */
function engineExports(sheets: readonly string[]): Record<string, string> {
	const exports: Record<string, string> = {};
	if (sheets.includes("index.css")) exports["."] = "./index.css";
	for (const [key, target] of Object.entries(ENGINE_EXPORTS)) {
		if (typeof target !== "string" || !target.startsWith("./dist/") || !target.endsWith(".css")) {
			continue;
		}
		const local = target.slice("./dist/".length);
		const [head, tail = ""] = local.split("*");
		const matches = (sheet: string) =>
			local.includes("*")
				? sheet.startsWith(head) && sheet.endsWith(tail) && !sheet.slice(head.length).includes("/")
				: sheet === local;
		if (sheets.some(matches)) exports[key] = `./${local}`;
	}
	return exports;
}

/**
 * The engine as an app has it installed under `node_modules/rainbowindex`:
 * each of `sheets` (its path in the package → its text) beside a manifest
 * whose `exports` are the published package's for those sheets, so a change
 * to the real `exports` reaches every installed copy a test writes.
 *
 *     installedEngine({ "index.css": readRepoFile("src/styles/index.css") });
 */
export function installedEngine(sheets: Readonly<Record<string, string>>): ProjectFiles {
	return dependency("rainbowindex", undefined, {
		manifest: { exports: engineExports(Object.keys(sheets)) },
		files: sheets,
	});
}
