/**
 * The lenient JSON read (src/json-file.ts): a file a project may or may not
 * keep, where anything unusable reads as absent.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { detectPackageManager } from "../../src/cli/package-manager.js";
import { readJSONObject, readPackageManifest } from "../../src/json-file.js";
import { testProject } from "../helpers/test-project.js";

describe("readJSONObject", () => {
	const root = testProject({
		"package.json": '{ "name": "app" }',
		"bom.json": '﻿{ "name": "app" }',
		"broken.json": '{ "name": ',
		"null.json": "null",
		"list.json": '["app"]',
	});

	it("reads an object, and any other value as absent", () => {
		// Every reader of a manifest reads a field off it next, which a `null`
		// throws on and an array answers wrongly.
		expect(readJSONObject(join(root, "package.json"))).toEqual({ name: "app" });
		expect(readJSONObject(join(root, "null.json"))).toBeUndefined();
		expect(readJSONObject(join(root, "list.json"))).toBeUndefined();
	});

	it("reads a file saved with a byte-order mark as the same object", () => {
		// JSON.parse refuses the mark, so a package.json an editor saved with one
		// read as missing.
		expect(readJSONObject(join(root, "bom.json"))).toEqual({ name: "app" });
	});

	it("reads a missing or malformed file as absent", () => {
		expect(readJSONObject(join(root, "nope.json"))).toBeUndefined();
		expect(readJSONObject(join(root, "broken.json"))).toBeUndefined();
	});
});

describe("readPackageManifest", () => {
	const root = testProject({
		"package.json": JSON.stringify({
			name: 5,
			packageManager: 5,
			type: "module",
			dependencies: ["a"],
			scripts: { build: "tsup", broken: 1 },
			rainbowindex: { safelistSources: 1 },
		}),
	});
	const manifest = readPackageManifest(join(root, "package.json"));

	it("keeps a field only when it has the shape the manifest type declares", () => {
		expect(manifest).toEqual({
			type: "module",
			scripts: { build: "tsup" },
			// Validated where it is used, because a dependency's manifest is untrusted.
			rainbowindex: { safelistSources: 1 },
		});
	});

	it("leaves a project with a number for `packageManager` and no lockfile to the next signal", () => {
		expect(detectPackageManager(root, {}, manifest)).toBe("npm");
	});

	it("reads a missing file as no manifest", () => {
		expect(readPackageManifest(join(root, "nope.json"))).toBeUndefined();
	});
});
