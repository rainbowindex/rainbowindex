/**
 * The Google Fonts metadata cache: where the font policy the environment
 * states puts it and how old it may be, read through the resolver every build
 * runs (`resolveGoogleFonts`, src/fonts/google/index.ts), and the file itself
 * (src/fonts/google/cache.ts).
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type FontCacheFile,
	fontCacheFile,
	readFontCache,
	saveFontCache,
} from "../../src/fonts/google/cache.js";
import { faceWeight } from "../../src/fonts/model.js";
import { collect, DISCARD, type Report } from "../../src/report.js";
import { codesOf, messagesOf } from "../helpers/diagnostics.js";
import { freshGoogleFontResolver, googleSlot, slotOf } from "../helpers/fonts.js";
import {
	ALL_WEIGHTS,
	ageFontCache,
	DAY,
	type FontLoad,
	INTER_200_800,
	INTER_100_900,
	INTER_CACHE_ENTRY,
	isolatedFontLoad,
	metadataFamily,
	metadataOf,
	serveMetadata,
	writeFontCache,
} from "../helpers/google-fonts.js";

let fonts: FontLoad;
beforeEach(() => {
	fonts = isolatedFontLoad();
});

/** The cache file `isolatedFontLoad` names, `.ri-cache/google.json` under the test's own directory. */
const usableCacheFile = (): FontCacheFile => fontCacheFile(".ri-cache", fonts.cwd);

/** Inter as the network serves it here: variable from 200 to 800. */
const SERVED_INTER = metadataFamily("Inter", [["wght", 200, 800]], ["200", "800", "200i", "800i"]);

/**
 * The weight a default Inter slot resolves to in a new process: `200 800` from
 * the network, `100 900` from the cache {@link INTER_CACHE_ENTRY} fills.
 */
async function interWeight(report: Report = DISCARD): Promise<string> {
	const [slot] = await (await freshGoogleFontResolver(fonts.cwd))([googleSlot()], report);
	return faceWeight(slotOf(slot, "google").face).text;
}

describe("the font policy", () => {
	it("puts the cache where RI_CACHE_DIR names it, under the working directory", async () => {
		serveMetadata([SERVED_INTER]);
		vi.stubEnv("RI_CACHE_DIR", ".cache");
		await interWeight();
		expect(existsSync(join(fonts.cwd, ".cache/google.json"))).toBe(true);
		expect(existsSync(fonts.cacheFile)).toBe(false);
	});

	it("puts the cache in node_modules/.cache/rainbowindex when RI_CACHE_DIR is unset", async () => {
		serveMetadata([SERVED_INTER]);
		vi.stubEnv("RI_CACHE_DIR", undefined);
		await interWeight();
		expect(existsSync(join(fonts.cwd, "node_modules/.cache/rainbowindex/google.json"))).toBe(true);
	});

	it("names the cache file it found nothing in, offline, and fetches nothing", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		vi.stubEnv("RI_OFFLINE", "true");
		vi.stubEnv("RI_CACHE_DIR", ".cache");
		const found = collect();
		expect(await interWeight(found)).toBe("100 900");
		expect(codesOf(found)).toEqual(["RI-1206"]);
		expect(messagesOf(found)[0]).toContain("no local font cache found at .cache/google.json.");
		expect(calls()).toBe(0);
	});

	it("reads a stale cache rather than fetch when RI_FETCH_FONTS is false", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		writeFontCache(fonts, [INTER_CACHE_ENTRY]);
		ageFontCache(fonts, 30);
		vi.stubEnv("RI_FETCH_FONTS", "false");
		expect(await interWeight()).toBe("100 900");
		expect(calls()).toBe(0);
	});

	it.each([
		// A cache this old is read before the network; one older is fetched over.
		["a week, when RI_FONT_CACHE_TTL is unset", undefined, 6, 8],
		["a week, when RI_FONT_CACHE_TTL is no number", "soon", 6, 8],
		["the seconds RI_FONT_CACHE_TTL names", "60", 0.5 / (24 * 60), 2 / (24 * 60)],
	])("takes a cache as old as %s", async (_what, ttl, fresh, stale) => {
		const { calls } = serveMetadata([SERVED_INTER]);
		vi.stubEnv("RI_FONT_CACHE_TTL", ttl);
		writeFontCache(fonts, [INTER_CACHE_ENTRY]);

		ageFontCache(fonts, fresh);
		expect(await interWeight()).toBe("100 900");
		expect(calls()).toBe(0);

		ageFontCache(fonts, stale);
		expect(await interWeight()).toBe("200 800");
		expect(calls()).toBe(1);
	});

	it.each([
		["an absolute RI_CACHE_DIR", "abs", "RI-1208"],
		["RI_CACHE_DIR traversal segments", "../outside", "RI-1209"],
	])("turns the cache off for %s, with %s", async (_what, dir, code) => {
		// The metadata still loads; only the cache is skipped.
		const { calls } = serveMetadata([SERVED_INTER]);
		const named = dir === "abs" ? join(fonts.cwd, dir) : dir;
		vi.stubEnv("RI_CACHE_DIR", named);
		const found = collect();
		expect(await interWeight(found)).toBe("200 800");
		expect(codesOf(found)).toEqual([code]);
		expect(calls()).toBe(1);
		expect(existsSync(resolve(fonts.cwd, named, "google.json"))).toBe(false);
	});

	it("clamps a lifetime past 30 days to 30, with RI-1211", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		vi.stubEnv("RI_FONT_CACHE_TTL", String((31 * DAY) / 1000));
		writeFontCache(fonts, [INTER_CACHE_ENTRY]);
		ageFontCache(fonts, 30.5);
		const found = collect();
		expect(await interWeight(found)).toBe("200 800");
		expect(codesOf(found)).toEqual(["RI-1211"]);
		expect(calls()).toBe(1);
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

	// Whether that age is fresh is the policy's: offline takes any age, online
	// the TTL ("the font policy" above, and google-load.test.ts).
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
		const found = collect();
		const tempFiles = () =>
			readdirSync(dirname(fonts.cacheFile)).filter((name) => name.startsWith(".ri-tmp-"));
		const inter = metadataOf({ family: "Inter" });

		await saveFontCache(usableCacheFile(), inter, found);
		expect(tempFiles()).toEqual([]);

		// A folder squatting on the destination makes the rename fail.
		rmSync(fonts.cacheFile);
		mkdirSync(fonts.cacheFile);
		await saveFontCache(usableCacheFile(), inter, found);
		expect(tempFiles()).toEqual([]);
		expect(codesOf(found)).toEqual(["RI-1210"]);
	});
});
