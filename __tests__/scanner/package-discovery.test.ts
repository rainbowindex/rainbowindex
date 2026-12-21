/**
 * Safelist discovery (scanner/package-discovery.ts): the dependency globs a
 * project's packages advertise in `rainbowindex.safelistSources`, each checked
 * where it is found, since the scan reads them as trusted dependency globs
 * (sources.test.ts) that the `@source` validator never sees.
 */

import { join } from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import {
	createSafelistDiscoveries,
	discoverPackageSafelistSources,
	type SafelistDiscoveries,
	type SafelistDiscoveryResult,
} from "../../src/scanner/package-discovery.js";
import { resolveSourceFilesAsync } from "../../src/scanner/sources.js";
import { codesOf, messagesOf, withCode } from "../helpers/kit/diagnostics.js";
import { consumer, dependency } from "../helpers/fs/package-layout.js";
import { type ProjectFiles, rewrite, testProject, write } from "../helpers/fs/test-project.js";
import { rows } from "../helpers/kit/rows.js";

/**
 * Lay `files` out under `root` after the memo has read it, each through
 * `put`: `write` for a file that was not there, `rewrite` for one the memo
 * stamped, so its new mtime is seen within the clock's resolution.
 */
function lay(root: string, files: ProjectFiles, put: typeof write = write): void {
	for (const [path, content] of Object.entries(files)) put(root, path, content);
}

// Discovery keeps a result per project root; every test below has a root of
// its own, and a memo of its own as well, so nothing an earlier test kept can
// answer it.
let discoveries: SafelistDiscoveries;
beforeEach(() => {
	discoveries = createSafelistDiscoveries();
});

/** What discovery answers for `root`, through this test's memo. */
const discover = (root: string): SafelistDiscoveryResult =>
	discoverPackageSafelistSources(root, discoveries);

describe("discoverPackageSafelistSources", () => {
	test("finds nothing where there is no package.json", () => {
		expect(discover(testProject())).toEqual({ globs: [], diagnostics: [] });
	});

	test("answers an absolute glob into the dependency that advertises one", () => {
		const root = testProject({
			...consumer({ "@scope/lib": "1.0.0" }),
			...dependency("@scope/lib", ["./dist/**/*.mjs"], { files: { "dist/index.mjs": "// stub" } }),
		});
		const result = discover(root);
		expect(result.diagnostics).toEqual([]);
		expect(result.globs).toEqual([join(root, "node_modules/@scope/lib/dist/**/*.mjs")]);
	});

	test("reads peerDependencies as it reads dependencies", () => {
		const root = testProject({
			...consumer({ peer: "1.0.0" }, { field: "peerDependencies" }),
			...dependency("peer", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
		});
		expect(discover(root).globs).toEqual([join(root, "node_modules/peer/out/*.js")]);
	});

	test("finds a dependency whose strict `exports` hides ./package.json", () => {
		// `require.resolve(<dep>/package.json)` throws ERR_PACKAGE_PATH_NOT_EXPORTED
		// for such a dependency, though it is installed and readable; discovery
		// reads the filesystem instead of asking the resolver.
		const root = testProject({
			...consumer({ strict: "1.0.0" }),
			...dependency("strict", ["./dist/**/*.mjs"], {
				manifest: { exports: { ".": "./dist/index.mjs" } },
				files: { "dist/index.mjs": "// stub" },
			}),
		});
		expect(discover(root).globs).toEqual([join(root, "node_modules/strict/dist/**/*.mjs")]);
	});

	test("walks up to a parent node_modules, where a workspace hoists a dependency", async () => {
		const root = testProject({
			...consumer({ hoisted: "1.0.0" }, { at: "app" }),
			...dependency("hoisted", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
		});
		const app = join(root, "app");
		const result = discover(app);
		expect(result.globs).toEqual([join(root, "node_modules/hoisted/out/*.js")]);
		const resolved = await resolveSourceFilesAsync([], app, { dependencies: result.globs });
		expect(messagesOf(resolved)).toEqual([]);
		expect(resolved.files).toContain(join(root, "node_modules/hoisted/out/library.js"));
	});

	describe("finds nothing, and says nothing, for", () => {
		rows(
			{
				"a dependency with no rainbowindex field": {
					...consumer({ plain: "1.0.0" }),
					...dependency("plain", undefined),
				},
				// A dependency declared and not installed is a common state during development.
				"a dependency declared but not installed": consumer({ missing: "1.0.0" }),
			},
			(_case, files) => {
				expect(discover(testProject(files))).toEqual({
					globs: [],
					diagnostics: [],
				});
			},
		);
	});
});

describe("what discovery refuses, with RI-1410", () => {
	test("a string where a list belongs, instead of reading it per character", () => {
		const root = testProject({
			...consumer({ stringy: "1.0.0" }),
			...dependency("stringy", "./dist/**/*.js"),
		});
		const { globs, diagnostics } = discover(root);
		expect(globs).toEqual([]);
		expect(codesOf(diagnostics)).toEqual(["RI-1410"]);
		expect(withCode(diagnostics, "RI-1410")).toEqual([expect.stringContaining("stringy")]);
	});

	test("an entry that is not a pattern, keeping the ones that are", () => {
		const root = testProject({
			...consumer({ broken: "1.0.0" }),
			...dependency("broken", ["./valid/*.js", "", 42]),
		});
		const { globs, diagnostics } = discover(root);
		expect(globs).toEqual([join(root, "node_modules/broken/valid/*.js")]);
		expect(codesOf(diagnostics)).toEqual(["RI-1410", "RI-1410"]);
	});

	test("an absolute pattern, and one that climbs out of the package", () => {
		const root = testProject({
			...consumer({ sneaky: "1.0.0" }),
			...dependency(
				"sneaky",
				["../../../**/*.js", "/etc/**", "./ok/../../escape/**", "./out/*.js"],
				{
					files: { "out/library.js": "// stub" },
				},
			),
		});
		const { globs, diagnostics } = discover(root);
		expect(globs).toEqual([join(root, "node_modules/sneaky/out/*.js")]);
		expect(codesOf(diagnostics)).toEqual(["RI-1410", "RI-1410", "RI-1410"]);
		for (const message of withCode(diagnostics, "RI-1410")) expect(message).toContain("sneaky");
	});
});

describe("the discovery memo", () => {
	test("sees a dependency installed after it, though the consumer's manifest did not change", () => {
		// A dependency declared before it is installed is common during dev, and
		// installing it need not touch the consumer's manifest.
		const root = testProject(consumer({ late: "1.0.0" }));
		expect(discover(root).globs).toEqual([]);
		lay(root, dependency("late", ["./out/*.js"]));
		expect(discover(root).globs).toEqual([join(root, "node_modules/late/out/*.js")]);
	});

	test("sees a linked package add safelistSources, though the consumer's manifest did not change", () => {
		const root = testProject({
			...consumer({ linked: "1.0.0" }),
			...dependency("linked", undefined),
		});
		expect(discover(root).globs).toEqual([]);
		lay(root, dependency("linked", ["./out/*.js"]), rewrite);
		expect(discover(root).globs).toEqual([join(root, "node_modules/linked/out/*.js")]);
	});

	test("serves a project's result until a manifest it read changes", () => {
		const root = testProject({
			...consumer({ lib: "1.0.0" }),
			...dependency("lib", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
		});
		const first = discover(root);
		expect(first.globs).toHaveLength(1);

		// Nothing moved: the result already found, the same object.
		expect(discover(root)).toBe(first);

		// A dependency's manifest with a newer mtime is read again.
		lay(root, dependency("lib", ["./out/*.js", "./extra/*.js"]), rewrite);
		expect(discover(root).globs).toHaveLength(2);
	});
});
