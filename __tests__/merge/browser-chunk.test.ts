/**
 * `ri()` ships to the browser and the resolvers do not. The merge used to reach
 * the parser (utilities/parser.ts) for its root list and the resolvers' tables
 * for its property maps, so every browser bundle carried part of the compiler;
 * it reads the vocabulary now (src/vocabulary/), which imports nothing from the
 * engine, and the generated claim tables.
 *
 * Bundled here the way a browser host would, so a new import that reaches back
 * into the compiler fails with the path that did it.
 */

import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { repoPath } from "../helpers/checkout/repo.js";

const entry = repoPath("src/entries/browser.ts");

describe("the browser entry", () => {
	it("carries the vocabulary and no part of the compiler", async () => {
		const result = await build({
			entryPoints: [entry],
			bundle: true,
			write: false,
			format: "esm",
			platform: "browser",
			metafile: true,
			define: { __RI_VERSION__: '"0.0.0-test"' },
			logLevel: "silent",
		});
		const inputs = Object.keys(result.metafile.inputs);
		expect(inputs.filter((path) => /src\/(utilities|engine|directives)\//.test(path))).toEqual([]);
		expect(inputs.some((path) => path.endsWith("src/vocabulary/roots.ts"))).toBe(true);
	});
});
