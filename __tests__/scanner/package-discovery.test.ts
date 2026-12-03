/**
 * Safelist discovery (scanner/package-discovery.ts): the dependency globs a
 * project's packages advertise in `rainbowindex.safelistSources`, each checked
 * where it is found, since the scan reads them as trusted dependency globs
 * (sources.test.ts) that the `@source` validator never sees.
 */

import { utimesSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import {
	discoverPackageSafelistSources,
	resetSafelistDiscoveryCache,
} from "../../src/scanner/package-discovery.js";
import { resolveSourceFilesAsync } from "../../src/scanner/sources.js";
import { codesOf, messagesOf, withCode } from "../helpers/diagnostics.js";
import { consumer, dependency } from "../helpers/package-layout.js";
import { testProject, write } from "../helpers/test-project.js";

// Discovery keeps a result per project root; every test below has a root of
// its own, and starts from an empty memo as well.
beforeEach(() => {
	resetSafelistDiscoveryCache();
});

describe("discoverPackageSafelistSources", () => {
	test("finds nothing where there is no package.json", () => {
		expect(discoverPackageSafelistSources(testProject())).toEqual({ globs: [], diagnostics: [] });
	});

	test("answers an absolute glob into the dependency that advertises one", () => {
		const root = testProject({
			...consumer({ "@scope/lib": "1.0.0" }),
			...dependency("@scope/lib", ["./dist/**/*.mjs"], { files: { "dist/index.mjs": "// stub" } }),
		});
		const result = discoverPackageSafelistSources(root);
		expect(result.diagnostics).toEqual([]);
		expect(result.globs).toEqual([join(root, "node_modules/@scope/lib/dist/**/*.mjs")]);
	});

	test("reads peerDependencies as it reads dependencies", () => {
		const root = testProject({
			...consumer({ peer: "1.0.0" }, { field: "peerDependencies" }),
			...dependency("peer", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
		});
		expect(discoverPackageSafelistSources(root).globs).toEqual([
			join(root, "node_modules/peer/out/*.js"),
		]);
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
		expect(discoverPackageSafelistSources(root).globs).toEqual([
			join(root, "node_modules/strict/dist/**/*.mjs"),
		]);
	});

	test("walks up to a parent node_modules, where a workspace hoists a dependency", async () => {
		const root = testProject({
			...consumer({ hoisted: "1.0.0" }, { at: "app" }),
			...dependency("hoisted", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
		});
		const app = join(root, "app");
		const result = discoverPackageSafelistSources(app);
		expect(result.globs).toEqual([join(root, "node_modules/hoisted/out/*.js")]);
		const resolved = await resolveSourceFilesAsync([], app, { dependencies: result.globs });
		expect(messagesOf(resolved)).toEqual([]);
		expect(resolved.files).toContain(join(root, "node_modules/hoisted/out/library.js"));
	});

	test.each([
		[
			"a dependency with no rainbowindex field",
			{ ...consumer({ plain: "1.0.0" }), ...dependency("plain", undefined) },
		],
		// A dependency declared and not installed is a common state during development.
		["a dependency declared but not installed", consumer({ missing: "1.0.0" })],
	])("finds nothing, and says nothing, for %s", (_case, files) => {
		expect(discoverPackageSafelistSources(testProject(files))).toEqual({
			globs: [],
			diagnostics: [],
		});
	});
});

describe("what discovery refuses, with RI-1410", () => {
	test("a string where a list belongs, instead of reading it per character", () => {
		const root = testProject({
			...consumer({ stringy: "1.0.0" }),
			...dependency("stringy", "./dist/**/*.js"),
		});
		const { globs, diagnostics } = discoverPackageSafelistSources(root);
		expect(globs).toEqual([]);
		expect(codesOf(diagnostics)).toEqual(["RI-1410"]);
		expect(withCode(diagnostics, "RI-1410")).toEqual([expect.stringContaining("stringy")]);
	});

	test("an entry that is not a pattern, keeping the ones that are", () => {
		const root = testProject({
			...consumer({ broken: "1.0.0" }),
			...dependency("broken", ["./valid/*.js", "", 42]),
		});
		const { globs, diagnostics } = discoverPackageSafelistSources(root);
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
		const { globs, diagnostics } = discoverPackageSafelistSources(root);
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
		expect(discoverPackageSafelistSources(root).globs).toEqual([]);
		const [path, content] = Object.entries(dependency("late", ["./out/*.js"]))[0];
		write(root, path, content);
		expect(discoverPackageSafelistSources(root).globs).toEqual([
			join(root, "node_modules/late/out/*.js"),
		]);
	});

	test("sees a linked package add safelistSources, though the consumer's manifest did not change", () => {
		const root = testProject({
			...consumer({ linked: "1.0.0" }),
			...dependency("linked", undefined),
		});
		expect(discoverPackageSafelistSources(root).globs).toEqual([]);
		const [path, content] = Object.entries(dependency("linked", ["./out/*.js"]))[0];
		write(root, path, content);
		const future = new Date(Date.now() + 60_000);
		utimesSync(join(root, path), future, future);
		expect(discoverPackageSafelistSources(root).globs).toEqual([
			join(root, "node_modules/linked/out/*.js"),
		]);
	});

	test("serves a project's result until a manifest it read changes", () => {
		const root = testProject({
			...consumer({ lib: "1.0.0" }),
			...dependency("lib", ["./out/*.js"], { files: { "out/library.js": "// stub" } }),
		});
		const first = discoverPackageSafelistSources(root);
		expect(first.globs).toHaveLength(1);

		// Nothing moved: the result already found, the same object.
		expect(discoverPackageSafelistSources(root)).toBe(first);

		// A dependency's manifest with a newer mtime is read again.
		write(
			root,
			"node_modules/lib/package.json",
			JSON.stringify({
				name: "lib",
				rainbowindex: { safelistSources: ["./out/*.js", "./extra/*.js"] },
			}),
		);
		const future = new Date(Date.now() + 10_000);
		utimesSync(join(root, "node_modules/lib/package.json"), future, future);
		expect(discoverPackageSafelistSources(root).globs).toHaveLength(2);
	});
});
