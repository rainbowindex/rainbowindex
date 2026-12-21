/**
 * The theme snapshot `examples/verify.mjs` reads out of an example's client
 * bundle, found the way a minifier leaves it: rewritten as JavaScript rather
 * than JSON, and whichever key the serializer writes first.
 */

import { transform } from "esbuild";
import { describe, expect, it } from "vitest";
import { publishedSnapshots } from "../../examples/bundle-snapshot.mjs";
import { serializeSnapshot } from "../../src/merge/snapshot.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { snapshotOf } from "../helpers/engine/merge.js";

/** A project's snapshot, as its build serializes it. */
const SNAPSHOT = serializeSnapshot(
	snapshotOf(`${BRAND_COLOR}
		@text { hero: 3rem; }
		@font { display: "Inter", sans-serif; }
		@utility card { padding: 1rem; color: red; }
	`),
);

/** The snapshot module's body, as the Vite plugin writes it. */
const module = (snapshot: unknown) =>
	`import { hydrateSnapshot, publishSnapshot } from "rainbowindex";\n` +
	`publishSnapshot(hydrateSnapshot(${JSON.stringify(snapshot)}));\n`;

/** What `publishedSnapshots` read, as plain data: it evaluates in a realm of its own. */
const read = (js: string) => JSON.parse(JSON.stringify(publishedSnapshots(js)));

describe("a published snapshot", () => {
	it("is read out of a minified bundle as the data it embeds", async () => {
		const { code } = await transform(module(SNAPSHOT), { minify: true, format: "esm" });
		expect(code).not.toContain('"format"');
		expect(read(code)).toEqual([SNAPSHOT]);
	});

	it("is found whichever key comes first", () => {
		const { format, ...rest } = SNAPSHOT;
		const reordered = { ...rest, format };
		expect(Object.keys(reordered)[0]).not.toBe("format");
		expect(read(module(reordered))).toEqual([SNAPSHOT]);
	});

	it("is read in the spellings a minifier chooses", () => {
		const js =
			"const a=1;e({colorNames:`brand gray`.split(` `),'format':2,fontFamilies:['a\"b','x{y}']," +
			'"customStaticProps":{},customFunctionalProps:[],textSizes:[],movingVariants:[]});';
		expect(read(js)).toEqual([
			{
				colorNames: ["brand", "gray"],
				format: 2,
				fontFamilies: ['a"b', "x{y}"],
				customStaticProps: {},
				customFunctionalProps: [],
				textSizes: [],
				movingVariants: [],
			},
		]);
	});

	it("is told apart from other objects with a snapshot's key", () => {
		// A format with no claims, and the engine's own code that builds a snapshot.
		const js =
			"x({format:2,width:3});" +
			"function m(e){return{customStaticProps:e.customStaticProps,textSizes:new Set(e.textSizes)}}";
		expect(publishedSnapshots(js)).toEqual([]);
	});

	it("is read once for every module that publishes one", () => {
		expect(read(module(SNAPSHOT) + module({ ...SNAPSHOT, format: 1 }))).toEqual([
			SNAPSHOT,
			{ ...SNAPSHOT, format: 1 },
		]);
	});

	it("fails loudly when its literal is not plain data", () => {
		expect(() => publishedSnapshots("e({format:2,customStaticProps:claims})")).toThrow(
			"claims is not defined",
		);
	});
});
