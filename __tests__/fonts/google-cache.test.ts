/**
 * The Google Fonts metadata cache file (src/fonts/google/cache.ts): where a
 * cache directory puts it, what reading it finds — a list of families, each
 * read as the network's are — and what writing it leaves. Which directory the
 * environment names, and whether a cache of some age is read at all, is the
 * load's policy (google-load.test.ts).
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
	type FontCacheFile,
	fontCacheFile,
	readFontCache,
	saveFontCache,
} from "../../src/fonts/google/cache.js";
import { DISCARD } from "../../src/report.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import {
	ALL_WEIGHTS,
	ageFontCache,
	DAY,
	type FontLoad,
	INTER_200_800,
	INTER_100_900,
	INTER_CACHE_ENTRY,
	isolatedFontLoad,
	metadataOf,
	writeFontCache,
} from "../helpers/fixtures/google-fonts.js";

let fonts: FontLoad;
beforeEach(() => {
	fonts = isolatedFontLoad();
});

/** The cache file `isolatedFontLoad` names, `.ri-cache/google.json` under the test's own directory. */
const usableCacheFile = (): FontCacheFile => fontCacheFile(".ri-cache", fonts.cwd);

describe("fontCacheFile", () => {
	it("is google.json in the directory, named as written and resolved against the working directory", () => {
		expect(fontCacheFile(".cache", fonts.cwd)).toEqual({
			name: ".cache/google.json",
			path: join(fonts.cwd, ".cache/google.json"),
		});
		expect(usableCacheFile().path).toBe(fonts.cacheFile);
	});
});

/** The families the cache file holds, at any age. */
const cachedFamilies = async () => (await readFontCache(usableCacheFile()))?.metadata ?? null;

describe("readFontCache", () => {
	it("reads a list of families, and nothing from a file that is not one", async () => {
		writeFontCache(fonts, [INTER_CACHE_ENTRY]);
		const metadata = await cachedFamilies();
		expect(metadata?.get("Inter")?.uprightWeights).toEqual(ALL_WEIGHTS);

		// What an older version wrote, which a build fetches over.
		writeFileSync(fonts.cacheFile, JSON.stringify({ checksum: "a", entries: [INTER_CACHE_ENTRY] }));
		await expect(cachedFamilies()).resolves.toBeNull();
		writeFileSync(fonts.cacheFile, '[{"family":"Inter"');
		await expect(cachedFamilies()).resolves.toBeNull();
	});

	it("reads nothing where there is no file", async () => {
		await expect(cachedFamilies()).resolves.toBeNull();
	});

	it("skips the entries it cannot read", async () => {
		const entries = [
			{
				...INTER_CACHE_ENTRY,
				axes: [
					{ tag: "wght", start: 100, end: 900 },
					{ tag: "wdth", start: 75, end: 125 },
					{ tag: "bad", start: "oops", end: 1 },
				],
			},
			{ family: "../invalid", axes: [], uprightWeights: [400], italicWeights: [] },
			{ family: "Missing Bits", uprightWeights: [400, "700"], italicWeights: [] },
			// Written before the cache held weight lists, so it cannot say
			// whether the family has italics.
			{ family: "No Weights", variable: false, category: "serif", axes: [] },
		];

		writeFontCache(fonts, entries);
		const metadata = await cachedFamilies();
		expect(metadata?.size).toBe(1);
		expect(metadata?.get("Inter")?.axes).toEqual([
			{ tag: "wght", start: 100, end: 900 },
			{ tag: "wdth", start: 75, end: 125 },
		]);
	});

	// The network passes over a family with no files (google-client.test.ts), and
	// both read a family through one rule (`readMeta`), so the cache does too: a
	// family with both weight lists empty names nothing to load, and narrowed its
	// slot to no weight at all. The rest of the cache still answers, offline too;
	// a cache holding no other family holds nothing.
	it("passes over a family with no weights, as the network does", async () => {
		const ghost = { family: "Ghost", axes: [], uprightWeights: [], italicWeights: [] };
		writeFontCache(fonts, [INTER_CACHE_ENTRY, ghost]);
		const metadata = await cachedFamilies();
		expect([...(metadata?.keys() ?? [])]).toEqual(["Inter"]);

		writeFontCache(fonts, [ghost]);
		await expect(cachedFamilies()).resolves.toBeNull();
	});

	// Whether that age is fresh is the load's policy: offline takes any age,
	// online the TTL.
	it("says when the file was written, at any age", async () => {
		writeFontCache(fonts, [INTER_CACHE_ENTRY]);
		ageFontCache(fonts, 31);
		const cached = await readFontCache(usableCacheFile());
		expect(cached?.metadata.size).toBe(1);
		expect(Date.now() - (cached?.mtimeMs ?? Date.now())).toBeGreaterThan(30 * DAY);
	});
});

describe("saveFontCache", () => {
	it("writes the families as a list", async () => {
		await saveFontCache(usableCacheFile(), INTER_100_900, DISCARD);
		expect(JSON.parse(readFileSync(fonts.cacheFile, "utf-8"))).toHaveLength(1);
	});

	it("writes what readFontCache reads back", async () => {
		await saveFontCache(usableCacheFile(), INTER_200_800, DISCARD);
		const metadata = await cachedFamilies();
		expect(metadata?.get("Inter")).toEqual(INTER_200_800.get("Inter"));
	});

	it("leaves no temp file behind, whether the write succeeds or fails with RI-1210", async () => {
		const tempFiles = () =>
			readdirSync(dirname(fonts.cacheFile)).filter((name) => name.startsWith(".ri-tmp-"));
		const inter = metadataOf({ family: "Inter" });
		const save = () => hearing((report) => saveFontCache(usableCacheFile(), inter, report));

		expect((await save()).codes).toEqual([]);
		expect(tempFiles()).toEqual([]);

		// A folder squatting on the destination makes the rename fail.
		rmSync(fonts.cacheFile);
		mkdirSync(fonts.cacheFile);
		expect((await save()).codes).toEqual(["RI-1210"]);
		expect(tempFiles()).toEqual([]);
	});
});
