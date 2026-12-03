/**
 * Google Fonts metadata as a build learns it (src/fonts/google/index.ts),
 * through the resolver every build runs, `resolveGoogleFonts`: the one load —
 * a fresh cache, the network, a stale cache — what the resolver holds once it
 * loaded, and the narrowing of a Google slot's defaults to what its family
 * ships.
 *
 * The resolver loads once per process, so each test loads it afresh, as a new
 * process would, in a working directory of its own; the network is a stubbed
 * `fetch`. A fetch that fails is tried again after a wait, so a test of one
 * runs on fake timers ({@link settle}).
 */

import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type GoogleFontResolver, resolveGoogleFonts } from "../../src/fonts/google/index.js";
import { faceStyle, faceStyleText, faceWeight, type FontSlot } from "../../src/fonts/model.js";
import { collect, DISCARD, type Report } from "../../src/report.js";
import { captureConsole } from "../helpers/console.js";
import { codesOf, messagesOf } from "../helpers/diagnostics.js";
import {
	fileFace,
	freshGoogleFontResolver,
	googleFace,
	googleSlot,
	googleUrlOf,
	localSlot,
	styleText,
	slotOf,
	systemSlot,
} from "../helpers/fonts.js";
import {
	ageFontCache,
	type FontLoad,
	isolatedFontLoad,
	metadataFamily,
	metadataResponse,
	serveMetadata,
	writeFontCache,
} from "../helpers/google-fonts.js";

/** The files of a family with every weight, as the endpoint lists them: `100` to `900`. */
const WEIGHTS = ["100", "200", "300", "400", "500", "600", "700", "800", "900"];

/** Inter as the network serves it here: variable from 200 to 800, upright and italic. */
const SERVED_INTER = metadataFamily("Inter", [["wght", 200, 800]], ["200", "800", "200i", "800i"]);

/** Inter as the cache holds it here, so a test tells the two apart: variable from 300 to 700. */
const CACHED_INTER = {
	family: "Inter",
	axes: [{ tag: "wght", start: 300, end: 700 }],
	uprightWeights: [300, 700],
	italicWeights: [300, 700],
};

/** The network down: every request answered with a 503. */
const down = () => metadataResponse("", { status: 503 });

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

/** The process's resolver as a new process has it, in the test's own working directory. */
const fresh = () => freshGoogleFontResolver(fonts.cwd);

describe("the load", () => {
	const out = captureConsole();
	const FETCHING = "[RI-DEBUG] Fetching Google Fonts metadata...";

	it("fetches when there is no cache, writes one, and reads it before the network next time", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);

		const online = collect();
		expect(await interWeight(await fresh(), online)).toBe("200 800");
		expect(online.found).toEqual([]);
		expect(calls()).toBe(1);
		expect(existsSync(fonts.cacheFile)).toBe(true);

		// A second process reads what the first one wrote.
		const cached = collect();
		expect(await interWeight(await fresh(), cached)).toBe("200 800");
		expect(cached.found).toEqual([]);
		expect(calls()).toBe(1);
	});

	it("says it is fetching only when debug output is on", async () => {
		serveMetadata([SERVED_INTER]);
		await interWeight(await fresh());
		expect(out.warns).not.toContain(FETCHING);

		// The first fetch wrote a cache, which a second one would read instead. The
		// second cache is under the test's own working directory too: an absolute
		// RI_CACHE_DIR is refused (RI-1208), so the directory is relative to it.
		vi.stubEnv("RI_CACHE_DIR", ".ri-cache-debug");
		vi.stubEnv("RI_DEBUG", "1");
		await interWeight(await fresh());
		expect(out.warns).toContain(FETCHING);
	});

	it("fetches when RI_FETCH_FONTS is no flag spelling, as when it is unset", async () => {
		vi.stubEnv("RI_FETCH_FONTS", "FALSE");
		const { calls } = serveMetadata([SERVED_INTER]);
		expect(await interWeight(await fresh())).toBe("200 800");
		expect(calls()).toBe(1);
	});

	it("warns RI-1206 offline with no cache to read, and fetches nothing", async () => {
		vi.stubEnv("RI_OFFLINE", "1");
		const { calls } = serveMetadata([SERVED_INTER]);
		const found = collect();
		expect(await interWeight(await fresh(), found)).toBe("100 900");
		expect(codesOf(found)).toEqual(["RI-1206"]);
		expect(calls()).toBe(0);
	});

	it("reads the cache at any age offline", async () => {
		writeFontCache(fonts, [CACHED_INTER]);
		ageFontCache(fonts, 400);
		vi.stubEnv("RI_OFFLINE", "1");
		const found = collect();
		expect(await interWeight(await fresh(), found)).toBe("300 700");
		expect(found.found).toEqual([]);
	});

	it("warns RI-1205 when the fetch fails and no stale cache is there, naming the failure", async () => {
		const resolve = await fresh();
		vi.useFakeTimers();
		serveMetadata(down);
		const found = collect();
		expect(await settle(interWeight(resolve, found))).toBe("100 900");
		expect(codesOf(found)).toEqual(["RI-1205"]);
		// The failure the last attempt met is named, as the client wrote it,
		// and the code is said once: not a `[RI-1205]` inside an `[RI-1205]`.
		expect(found.found[0].message).toMatch(/Couldn't fetch [^(]*\(Google .*HTTP 503\.\)/);
		expect(found.found[0].message.match(/\[RI-1205\]/g)).toHaveLength(1);
	});

	it("files a response that is not the metadata as RI-1207, not as a failed fetch", async () => {
		const resolve = await fresh();
		vi.useFakeTimers();
		serveMetadata(() => metadataResponse("{}"));
		const found = collect();
		expect(await settle(interWeight(resolve, found))).toBe("100 900");
		expect(messagesOf(found)).toEqual([
			"[RI-1207] Google Fonts metadata response has no familyMetadataList. Retry, or pin explicit weights.",
		]);
	});

	it("falls back to a stale cache when the fetch fails, and says nothing", async () => {
		writeFontCache(fonts, [CACHED_INTER]);
		ageFontCache(fonts, 30);
		const resolve = await fresh();
		vi.useFakeTimers();
		serveMetadata(down);
		const found = collect();
		expect(await settle(interWeight(resolve, found))).toBe("300 700");
		expect(found.found).toEqual([]);
	});

	it.each([
		[
			"a network that never answers",
			(_url: string, { signal }: { signal: AbortSignal }) =>
				new Promise((_resolve, reject) => {
					signal.addEventListener("abort", () => reject(new Error("aborted")));
				}),
		],
		["a runtime with no fetch()", undefined],
	])("reads a stale cache on %s, within the fetch's deadline", async (_what, fetch) => {
		writeFontCache(fonts, [CACHED_INTER]);
		ageFontCache(fonts, 30);
		const resolve = await fresh();
		vi.useFakeTimers();
		vi.stubGlobal("fetch", fetch);
		const found = collect();
		expect(await settle(interWeight(resolve, found))).toBe("300 700");
		expect(found.found).toEqual([]);
	});

	it("reads a stale cache when fetching is off, and nothing otherwise, without a warning", async () => {
		vi.stubEnv("RI_FETCH_FONTS", "0");
		const { calls } = serveMetadata([SERVED_INTER]);

		const none = collect();
		expect(await interWeight(await fresh(), none)).toBe("100 900");
		expect(none.found).toEqual([]);

		writeFontCache(fonts, [CACHED_INTER]);
		ageFontCache(fonts, 30);
		const stale = collect();
		expect(await interWeight(await fresh(), stale)).toBe("300 700");
		expect(stale.found).toEqual([]);
		expect(calls()).toBe(0);
	});
});

describe("the resolver", () => {
	it("loads once, shares the load between callers that arrive together, and narrows against it", async () => {
		const { calls } = serveMetadata([SERVED_INTER]);
		const resolve = await fresh();
		const slots = [googleSlot()];
		const first = collect();
		const second = collect();
		const [a, b] = await Promise.all([resolve(slots, first), resolve(slots, second)]);
		expect(calls()).toBe(1);
		expect(a).toBe(b);
		expect(slotOf(a[0], "google").face.weight?.text).toBe("200 800");
		const third = collect();
		expect(await resolve(slots, third)).toBe(a);
		expect(third.found).toEqual([]);
		expect(calls()).toBe(1);
	});

	it("tells every caller that shared a load what it reported", async () => {
		const resolve = await fresh();
		vi.useFakeTimers();
		serveMetadata(down);
		const slots = [googleSlot()];
		const first = collect();
		const second = collect();
		await settle(Promise.all([resolve(slots, first), resolve(slots, second)]));
		expect(codesOf(first)).toEqual(["RI-1205"]);
		expect(codesOf(second)).toEqual(["RI-1205"]);
	});

	it("returns the original array when the metadata changes nothing, and until it is there", async () => {
		serveMetadata([metadataFamily("Lobster", [], ["400"])]);
		const unchanged = await fresh();
		const slots = [googleSlot()];
		expect(await unchanged(slots, DISCARD)).toBe(slots);
		const system = [systemSlot()];
		expect(await unchanged(system, DISCARD)).toBe(system);

		// A process of its own, with no cache the first one wrote, on a network that is down.
		fonts = isolatedFontLoad();
		const nothing = await fresh();
		vi.useFakeTimers();
		serveMetadata(down);
		expect(await settle(nothing(slots, DISCARD))).toBe(slots);
	});

	it("does not load again inside the cooldown after a load found nothing, and does after it", async () => {
		let up = false;
		const { calls } = serveMetadata(() => (up ? metadataResponse([SERVED_INTER]) : down()));
		const resolve = await fresh();
		vi.useFakeTimers();
		const slots = [googleSlot()];

		const first = collect();
		expect(await settle(resolve(slots, first))).toBe(slots);
		expect(messagesOf(first)[0]).toContain("(Google Fonts metadata request failed with HTTP 503.)");
		const fetched = calls();

		// Inside the cooldown: no load, no warning, the defaults stand.
		up = true;
		const second = collect();
		expect(await resolve(slots, second)).toBe(slots);
		expect(second.found).toEqual([]);
		expect(calls()).toBe(fetched);

		vi.setSystemTime(Date.now() + 31_000);
		const third = collect();
		const narrowed = await settle(resolve(slots, third));
		expect(slotOf(narrowed[0], "google").face.weight?.text).toBe("200 800");
		expect(third.found).toEqual([]);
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
	/** `slots` resolved against the metadata of `families`, as the network lists them. */
	async function narrowed(
		slots: readonly FontSlot[],
		...families: Record<string, unknown>[]
	): Promise<readonly FontSlot[]> {
		serveMetadata(families);
		return (await fresh())(slots, DISCARD);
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
		expect(googleUrlOf(slot.face, "Lato")).toBe(
			"https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,100;1,100;0,300;1,300;0,400;1,400;0,700;1,700;0,900;1,900&display=swap",
		);
	});

	it.each([
		[
			"normal",
			"a family that ships no italic files",
			metadataFamily("Roboto Slab", [["wght", 100, 900]], WEIGHTS),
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
			metadataFamily("Inter", [["wght", 100, 900]], [...WEIGHTS, ...WEIGHTS.map((w) => `${w}i`)]),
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
