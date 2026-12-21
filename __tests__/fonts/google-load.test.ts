/**
 * Google Fonts metadata as a build learns it (src/fonts/google/index.ts),
 * through the resolver every build runs, `resolveGoogleFonts`: the policy the
 * environment states and the one load that follows it — a fresh cache, the
 * network, a stale cache — each rule one row of a table; what the resolver
 * holds once it loaded; and the narrowing of a Google slot's defaults to what
 * its family ships.
 *
 * The resolver loads once per process, so each test loads it afresh, as a new
 * process would, in a working directory of its own; the network is a stubbed
 * `fetch`. A fetch that fails is tried again after a wait, so a test of one
 * runs on fake timers ({@link settle}).
 */

import { readdirSync } from "node:fs";
import { basename, sep } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GoogleFontResolver, resolveGoogleFonts } from "../../src/fonts/google/index.js";
import { faceStyle, faceStyleText, faceWeight, type FontSlot } from "../../src/fonts/model.js";
import { DISCARD, type Report } from "../../src/report.js";
import { captureConsole } from "../helpers/kit/console.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import {
	fileFace,
	googleFace,
	googleSlot,
	localSlot,
	slotOf,
	styleText,
	systemSlot,
} from "../helpers/engine/fonts.js";
import {
	ALL_WEIGHT_FILES,
	ageFontCache,
	DAY,
	downFetch,
	type FontLoad,
	hangingFetch,
	isolatedFontLoad,
	metadataFamily,
	metadataResponse,
	SERVED_INTER,
	serveMetadata,
	writeFontCache,
} from "../helpers/fixtures/google-fonts.js";
import { occurrences } from "../helpers/kit/text.js";

/** Inter as the cache holds it here, so a test tells the two apart: variable from 300 to 700. */
const CACHED_INTER = {
	family: "Inter",
	axes: [{ tag: "wght", start: 300, end: 700 }],
	uprightWeights: [300, 700],
	italicWeights: [300, 700],
};

/** A minute, in the days a cache's age is given in. */
const MINUTE = 1 / (24 * 60);

/**
 * `pending` run to its end on fake timers, so the waits between a failed
 * fetch's attempts pass at once; the cache is read off the real disk between
 * their ticks.
 */
async function settle<T>(pending: Promise<T>): Promise<T> {
	let settled = false;
	const result = pending.finally(() => {
		settled = true;
	});
	while (!settled) await vi.advanceTimersByTimeAsync(100);
	return result;
}

/** The weight the default Inter slot resolves to: what the metadata narrowed it to, or `100 900`. */
async function interWeight(resolve: GoogleFontResolver, report: Report = DISCARD): Promise<string> {
	const [slot] = await resolve([googleSlot()], report);
	return faceWeight(slotOf(slot, "google").face).text;
}

let fonts: FontLoad;
beforeEach(() => {
	fonts = isolatedFontLoad();
});
afterEach(() => {
	vi.useRealTimers();
});

/** What a load starts from, besides the defaults {@link isolatedFontLoad} sets. */
interface LoadSetting {
	/** Font variables; `<cwd>` in a value stands for the load's working directory. */
	readonly env?: Readonly<Record<string, string | undefined>>;
	/**
	 * A cache this many days old where the load looks first, holding
	 * {@link CACHED_INTER} unless `holds` says otherwise.
	 */
	readonly cache?: { readonly age: number; readonly holds?: readonly unknown[] };
}

/** Set the variables and write the cache `setting` names. */
function prepare({ env = {}, cache }: LoadSetting): void {
	for (const [name, value] of Object.entries(env)) {
		vi.stubEnv(name, value?.replace("<cwd>", fonts.cwd));
	}
	if (cache !== undefined) {
		writeFontCache(fonts, cache.holds ?? [CACHED_INTER]);
		ageFontCache(fonts, cache.age);
	}
}

/** The one cache file under the load's working directory, relative to it, or null for none. */
function cacheFileLeft(): string | null {
	const files = readdirSync(fonts.cwd, { recursive: true, encoding: "utf-8" }).filter(
		(path) => basename(path) === "google.json",
	);
	expect(files.length, `cache files: ${files.join(", ")}`).toBeLessThanOrEqual(1);
	return files[0]?.split(sep).join("/") ?? null;
}

/** What a load came to on a network that serves {@link SERVED_INTER}. */
interface Loaded {
	/** The default Inter slot's weight: `200 800` fetched, `300 700` cached, `100 900` neither. */
	readonly weight: string;
	readonly codes: readonly string[];
	/** The requests it made. */
	readonly calls: number;
	/** The cache file it left under its working directory ({@link cacheFileLeft}). */
	readonly cache: string | null;
}

describe("the load, as the environment states it", () => {
	/** A new process's load from `setting`, on a network that answers. */
	async function load(setting: LoadSetting): Promise<Loaded> {
		prepare(setting);
		const { calls } = serveMetadata([SERVED_INTER]);
		const resolve = await fonts.resolver();
		const { value: weight, codes } = await hearing((report) => interWeight(resolve, report));
		return { weight, codes, calls: calls(), cache: cacheFileLeft() };
	}

	const FETCHED = { weight: "200 800", codes: [], calls: 1, cache: ".ri-cache/google.json" };
	const CACHED = { weight: "300 700", codes: [], calls: 0, cache: ".ri-cache/google.json" };

	it.each<[string, LoadSetting, Loaded]>([
		["nothing cached: the network, and a cache written for the next build", {}, FETCHED],
		["a fresh cache: read before the network", { cache: { age: 1 } }, CACHED],
		[
			"RI_CACHE_DIR: the cache where it names, under the working directory",
			{ env: { RI_CACHE_DIR: ".cache" } },
			{ ...FETCHED, cache: ".cache/google.json" },
		],
		[
			"RI_CACHE_DIR unset: the cache in node_modules",
			{ env: { RI_CACHE_DIR: undefined } },
			{ ...FETCHED, cache: "node_modules/.cache/rainbowindex/google.json" },
		],
		[
			"an absolute RI_CACHE_DIR: the cache off (RI-1208), the metadata still loaded",
			{ env: { RI_CACHE_DIR: "<cwd>/abs" } },
			{ ...FETCHED, codes: ["RI-1208"], cache: null },
		],
		[
			"a `..` in RI_CACHE_DIR: the cache off (RI-1209), the metadata still loaded",
			{ env: { RI_CACHE_DIR: "../outside" } },
			{ ...FETCHED, codes: ["RI-1209"], cache: null },
		],
		// A cache this old is read before the network; one older is fetched over.
		["a cache 6 days old, RI_FONT_CACHE_TTL unset: a week", { cache: { age: 6 } }, CACHED],
		["a cache 8 days old, RI_FONT_CACHE_TTL unset", { cache: { age: 8 } }, FETCHED],
		[
			"a cache 6 days old, RI_FONT_CACHE_TTL no number: a week",
			{ env: { RI_FONT_CACHE_TTL: "soon" }, cache: { age: 6 } },
			CACHED,
		],
		[
			"a cache 8 days old, RI_FONT_CACHE_TTL no number",
			{ env: { RI_FONT_CACHE_TTL: "soon" }, cache: { age: 8 } },
			FETCHED,
		],
		[
			"a cache 30 s old, RI_FONT_CACHE_TTL=60: the seconds it names",
			{ env: { RI_FONT_CACHE_TTL: "60" }, cache: { age: 0.5 * MINUTE } },
			CACHED,
		],
		[
			"a cache 2 min old, RI_FONT_CACHE_TTL=60",
			{ env: { RI_FONT_CACHE_TTL: "60" }, cache: { age: 2 * MINUTE } },
			FETCHED,
		],
		[
			"RI_FONT_CACHE_TTL past 30 days: 30 days, with RI-1211",
			{ env: { RI_FONT_CACHE_TTL: String((31 * DAY) / 1000) }, cache: { age: 30.5 } },
			{ ...FETCHED, codes: ["RI-1211"] },
		],
		[
			"offline, nothing cached: the defaults, RI-1206, nothing fetched",
			{ env: { RI_OFFLINE: "1" } },
			{ weight: "100 900", codes: ["RI-1206"], calls: 0, cache: null },
		],
		["offline, a cache of any age", { env: { RI_OFFLINE: "true" }, cache: { age: 400 } }, CACHED],
		[
			// Such a cache cannot say whether a family has italics, and narrowing on
			// it would drop them again, so the defaults stand and RI-1206 says why.
			"offline, a cache written before it held weight lists: as none",
			{
				env: { RI_OFFLINE: "1" },
				cache: {
					age: 1,
					holds: [{ family: "Inter", variable: true, category: "sans-serif", axes: [] }],
				},
			},
			{ weight: "100 900", codes: ["RI-1206"], calls: 0, cache: ".ri-cache/google.json" },
		],
		[
			"fetching off, nothing cached: the defaults, and nothing said",
			{ env: { RI_FETCH_FONTS: "0" } },
			{ weight: "100 900", codes: [], calls: 0, cache: null },
		],
		[
			"fetching off, a stale cache: read rather than fetched over",
			{ env: { RI_FETCH_FONTS: "false" }, cache: { age: 30 } },
			CACHED,
		],
		[
			"RI_FETCH_FONTS no flag spelling: fetched, as when it is unset",
			{ env: { RI_FETCH_FONTS: "FALSE" } },
			FETCHED,
		],
	])("%s", async (_what, setting, loaded) => {
		expect(await load(setting)).toEqual(loaded);
	});

	it("names the cache file it found nothing in, offline", async () => {
		prepare({ env: { RI_OFFLINE: "1", RI_CACHE_DIR: ".cache" } });
		serveMetadata([SERVED_INTER]);
		const resolve = await fonts.resolver();
		const { warnings } = await hearing((report) => interWeight(resolve, report));
		expect(warnings).toEqual([
			expect.stringContaining("no local font cache found at .cache/google.json."),
		]);
	});

	it("is read by a second process from the cache the first one wrote", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		expect(await interWeight(await fonts.resolver())).toBe("200 800");
		const cached = await hearing(async (report) => interWeight(await fonts.resolver(), report));
		expect(cached).toMatchObject({ value: "200 800", codes: [] });
		expect(calls()).toBe(1);
	});

	describe("on debug output", () => {
		const out = captureConsole();
		const FETCHING = "[RI-DEBUG] Fetching Google Fonts metadata...";

		it("says it is fetching only when debug output is on", async () => {
			serveMetadata([SERVED_INTER]);
			await interWeight(await fonts.resolver());
			expect(out.warns).not.toContain(FETCHING);

			// The first fetch wrote a cache, which a second one would read instead.
			prepare({ env: { RI_CACHE_DIR: ".ri-cache-debug", RI_DEBUG: "1" } });
			await interWeight(await fonts.resolver());
			expect(out.warns).toContain(FETCHING);
		});
	});
});

describe("the load, when the network fails it", () => {
	/** What the network does with a request, or no `fetch()` at all. */
	const NETWORKS = {
		down: downFetch,
		unusable: async () => metadataResponse("{}"),
		hanging: hangingFetch,
		absent: undefined,
	};

	/** A new process's load from `setting` on `network`, run to its end ({@link settle}). */
	async function loadOn(network: keyof typeof NETWORKS, setting: LoadSetting = {}) {
		prepare(setting);
		const resolve = await fonts.resolver();
		vi.useFakeTimers();
		vi.stubGlobal("fetch", NETWORKS[network]);
		return settle(hearing((report) => interWeight(resolve, report)));
	}

	const STALE = { cache: { age: 30 } };

	it.each<[string, keyof typeof NETWORKS, LoadSetting, { value: string; codes: string[] }]>([
		[
			"a failed fetch, nothing cached: RI-1205",
			"down",
			{},
			{ value: "100 900", codes: ["RI-1205"] },
		],
		[
			"a response that is not the metadata: RI-1207, not a failed fetch",
			"unusable",
			{},
			{ value: "100 900", codes: ["RI-1207"] },
		],
		[
			"a failed fetch: a stale cache, and nothing said",
			"down",
			STALE,
			{ value: "300 700", codes: [] },
		],
		[
			"a network that never answers: a stale cache, within the fetch's deadline",
			"hanging",
			STALE,
			{ value: "300 700", codes: [] },
		],
		["a runtime with no fetch(): a stale cache", "absent", STALE, { value: "300 700", codes: [] }],
	])("%s", async (_what, network, setting, loaded) => {
		expect(await loadOn(network, setting)).toMatchObject(loaded);
	});

	it("names the failure the last attempt met, as the client wrote it, with the code said once", async () => {
		const failed = await loadOn("down");
		expect(failed.warnings).toEqual([
			expect.stringMatching(/Couldn't fetch [^(]*\(Google .*HTTP 503\.\)/),
		]);
		// Not a `[RI-1205]` inside an `[RI-1205]`.
		expect(occurrences(failed.warnings[0], "[RI-1205]")).toBe(1);

		const unusable = await loadOn("unusable");
		expect(unusable.warnings).toEqual([
			"[RI-1207] Google Fonts metadata response has no familyMetadataList. Retry, or pin explicit weights.",
		]);
	});
});

describe("the resolver", () => {
	it("loads once, shares the load between callers that arrive together, and narrows against it", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		const resolve = await fonts.resolver();
		const slots = [googleSlot()];
		const [a, b] = await Promise.all([
			hearing((report) => resolve(slots, report)),
			hearing((report) => resolve(slots, report)),
		]);
		expect(calls()).toBe(1);
		expect(a.value).toBe(b.value);
		expect(slotOf(a.value[0], "google").face.weight?.text).toBe("200 800");
		const third = await hearing((report) => resolve(slots, report));
		expect(third.value).toBe(a.value);
		expect(third.codes).toEqual([]);
		expect(calls()).toBe(1);
	});

	it("tells every caller that shared a load what it reported", async () => {
		const resolve = await fonts.resolver();
		vi.useFakeTimers();
		serveMetadata(() => metadataResponse("", { status: 503 }));
		const slots = [googleSlot()];
		const [first, second] = await settle(
			Promise.all([
				hearing((report) => resolve(slots, report)),
				hearing((report) => resolve(slots, report)),
			]),
		);
		expect(first.codes).toEqual(["RI-1205"]);
		expect(second.codes).toEqual(["RI-1205"]);
	});

	it("returns the original array when the metadata changes nothing, and until it is there", async () => {
		serveMetadata([metadataFamily("Lobster", [], ["400"])]);
		const unchanged = await fonts.resolver();
		const slots = [googleSlot()];
		expect(await unchanged(slots, DISCARD)).toBe(slots);
		const system = [systemSlot()];
		expect(await unchanged(system, DISCARD)).toBe(system);

		// A process of its own, with no cache the first one wrote, on a network that is down.
		const nothing = await isolatedFontLoad().resolver();
		vi.useFakeTimers();
		serveMetadata(() => metadataResponse("", { status: 503 }));
		expect(await settle(nothing(slots, DISCARD))).toBe(slots);
	});

	it("does not load again inside the cooldown after a load found nothing, and does after it", async () => {
		let up = false;
		const { calls } = serveMetadata(() =>
			up ? metadataResponse([SERVED_INTER]) : metadataResponse("", { status: 503 }),
		);
		const resolve = await fonts.resolver();
		vi.useFakeTimers();
		const slots = [googleSlot()];

		const first = await settle(hearing((report) => resolve(slots, report)));
		expect(first.value).toBe(slots);
		expect(first.warnings[0]).toContain("(Google Fonts metadata request failed with HTTP 503.)");
		const fetched = calls();

		// Inside the cooldown: no load, no warning, the defaults stand.
		up = true;
		const second = await hearing((report) => resolve(slots, report));
		expect(second).toMatchObject({ value: slots, codes: [] });
		expect(calls()).toBe(fetched);

		vi.setSystemTime(Date.now() + 31_000);
		const third = await settle(hearing((report) => resolve(slots, report)));
		expect(slotOf(third.value[0], "google").face.weight?.text).toBe("200 800");
		expect(third.codes).toEqual([]);
		expect(calls()).toBe(fetched + 1);
	});

	it("returns the original array when no google fonts are present, and loads nothing", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		const slots = [systemSlot(), localSlot({ faces: [fileFace("/fonts/inter.woff2")] })];
		await expect(resolveGoogleFonts(slots, DISCARD)).resolves.toBe(slots);
		expect(calls()).toBe(0);
	});
});

describe("narrowing a Google slot to what its family ships", () => {
	/** `slots` resolved against the metadata of `families`, as the network lists them, the load saying nothing. */
	async function narrowed(
		slots: readonly FontSlot[],
		...families: Record<string, unknown>[]
	): Promise<readonly FontSlot[]> {
		serveMetadata(families);
		const resolve = await fonts.resolver();
		const { value, codes } = await hearing((report) => resolve(slots, report));
		expect(codes, "what the load said").toEqual([]);
		return value;
	}

	/** The one Google slot `slots` resolves to. */
	async function narrowedSlot(slot: FontSlot, ...families: Record<string, unknown>[]) {
		const [resolved] = await narrowed([slot], ...families);
		return slotOf(resolved, "google");
	}

	it("returns the slots as they are when the metadata lists nothing", async () => {
		const slots = [googleSlot()];
		// Without metadata there is no basis to narrow the source's defaults —
		// "100 900" and "normal italic" — so the array it was given comes back.
		const result = await narrowed(slots);
		expect(result).toBe(slots);
		expect(faceWeight(slotOf(result[0], "google").face).text).toBe("100 900");
		expect(faceStyleText(faceStyle(slotOf(result[0], "google").face))).toBe("normal italic");
	});

	it("narrows weight to the wght axis and keeps the italics the family ships", async () => {
		// The shape Google sends: axes without an `ital`, and italic files listed
		// under `fonts` as `200i`…`800i`.
		const slots = [googleSlot()];
		const result = await narrowed(
			slots,
			metadataFamily(
				"Inter",
				[
					["opsz", 14, 32],
					["wght", 200, 800],
				],
				["200", "400", "800", "200i", "400i", "800i"],
			),
		);
		expect(result).not.toBe(slots);
		expect(slotOf(result[0], "google").face.weight?.text).toBe("200 800");
		expect(faceStyleText(faceStyle(slotOf(result[0], "google").face))).toBe("normal italic");
		// The input is left as it was.
		expect(slotOf(slots[0], "google").face.weight).toBeUndefined();
	});

	it("narrows weight to 400 for a family with one static weight", async () => {
		const slot = await narrowedSlot(
			googleSlot({ slot: "display", family: "Lobster" }),
			metadataFamily("Lobster", [], ["400"]),
		);
		expect(slot.face.weight?.text).toBe("400");
		expect(styleText(slot.face.style)).toBe("normal");
	});

	it("lists every static weight of a family with no wght axis", async () => {
		// Lato: no axes at all, five weights, each upright and italic. A range is
		// what Google rejects for it; the list is what it serves.
		const slot = await narrowedSlot(
			googleSlot({ family: "Lato" }),
			metadataFamily(
				"Lato",
				[],
				["100", "300", "400", "700", "900", "100i", "300i", "400i", "700i", "900i"],
			),
		);
		expect(slot.face.weight?.text).toBe("100,300,400,700,900");
		expect(faceStyleText(faceStyle(slot.face))).toBe("normal italic");
	});

	it.each([
		[
			"normal",
			"a family that ships no italic files",
			metadataFamily("Roboto Slab", [["wght", 100, 900]], ALL_WEIGHT_FILES),
			"100 900",
		],
		[
			"italic",
			"a family that ships only italics",
			metadataFamily("Roboto Slab", [], ["400i"]),
			"400",
		],
	])("narrows style to %s for %s", async (style, _what, family, weight) => {
		const slot = await narrowedSlot(googleSlot({ slot: "serif", family: "Roboto Slab" }), family);
		expect(faceWeight(slot.face).text).toBe(weight);
		expect(styleText(slot.face.style)).toBe(style);
	});

	it("keeps a weight the author wrote", async () => {
		const written = googleSlot({ face: googleFace({ weight: "400" }) });
		const slot = await narrowedSlot(
			written,
			metadataFamily(
				"Inter",
				[["wght", 100, 900]],
				[...ALL_WEIGHT_FILES, ...ALL_WEIGHT_FILES.map((w) => `${w}i`)],
			),
		);
		expect(slot.face.weight?.text).toBe("400");
		expect(written.face.weight?.text).toBe("400");
	});

	it("keeps a style the author wrote, though the family ships no italic", async () => {
		const slot = await narrowedSlot(
			googleSlot({ family: "Lobster", face: googleFace({ style: "normal italic" }) }),
			metadataFamily("Lobster", [], ["400"]),
		);
		expect(styleText(slot.face.style)).toBe("normal italic");
	});

	it("narrows the Google slots and leaves every other slot as it is", async () => {
		const slots = [
			googleSlot(),
			systemSlot(),
			localSlot({ slot: "display", faces: [fileFace("/fonts/inter.woff2")] }),
		];
		const result = await narrowed(slots, SERVED_INTER);
		expect(slotOf(result[0], "google").face.weight?.text).toBe("200 800");
		expect(result[1]).toBe(slots[1]);
		expect(result[2]).toBe(slots[2]);
	});
});
