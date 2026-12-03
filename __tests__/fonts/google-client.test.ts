/**
 * The Google Fonts metadata fetch (src/fonts/google/client.ts): the response
 * read into the frozen families every reader takes, and the attempts a failed
 * fetch makes, a second and then two apart, inside one deadline.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGoogleFontMetadata } from "../../src/fonts/google/client.js";
import { metadataFamily, metadataResponse, serveMetadata } from "../helpers/google-fonts.js";

/** The fetch's answer when it should have the metadata. */
async function metadataFetched() {
	const fetched = await fetchGoogleFontMetadata();
	return fetched.kind === "ok" ? fetched.metadata : expect.fail(`no metadata: ${fetched.detail}`);
}

/** The fetch run to its end on fake timers, with when each attempt started, from its own start. */
async function timedFetch(fetch: (url: string, init: { signal: AbortSignal }) => Promise<unknown>) {
	vi.useFakeTimers();
	const start = Date.now();
	const startedAt: number[] = [];
	vi.stubGlobal("fetch", (url: string, init: { signal: AbortSignal }) => {
		startedAt.push(Date.now() - start);
		return fetch(url, init);
	});
	const fetched = fetchGoogleFontMetadata();
	await vi.runAllTimersAsync();
	const result = await fetched;
	return { result, startedAt, took: Date.now() - start };
}

describe("fetchGoogleFontMetadata", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("reads the response into a frozen map of families", async () => {
		serveMetadata(
			[
				metadataFamily(
					"Inter",
					[
						["wght", 100, 900],
						["wdth", 75, 125],
					],
					["100", "900", "100i", "900i"],
				),
				metadataFamily("Roboto Mono", [["wght", 400, 400]], ["400"]),
			],
			{ headers: { "content-length": "256" } },
		);

		const metadata = await metadataFetched();
		const inter = metadata.get("Inter");
		expect(metadata.size).toBe(2);
		expect(inter).toEqual({
			family: "Inter",
			axes: [
				{ tag: "wght", start: 100, end: 900 },
				{ tag: "wdth", start: 75, end: 125 },
			],
			uprightWeights: [100, 900],
			italicWeights: [100, 900],
		});
		expect(Object.isFrozen(inter)).toBe(true);
		expect(Object.isFrozen(inter?.axes)).toBe(true);
		expect(Object.isFrozen(inter?.axes?.[0])).toBe(true);
		expect(metadata.get("Roboto Mono")?.axes).toEqual([{ tag: "wght", start: 400, end: 400 }]);
	});

	it("reads a family the response sends without axes as one with none", async () => {
		serveMetadata([metadataFamily("Lobster", undefined, ["400"])]);
		expect((await metadataFetched()).get("Lobster")).toEqual({
			family: "Lobster",
			axes: undefined,
			uprightWeights: [400],
			italicWeights: [],
		});
	});

	it("passes over a family the response sends with no files, which names nothing to load", async () => {
		// Its defaults stand. The cache passes over the same family, through the
		// same reader (google-cache.test.ts).
		serveMetadata([metadataFamily("Lobster", [], ["400"]), metadataFamily("Ghost", [], [])]);
		const metadata = await metadataFetched();
		expect([...metadata.keys()]).toEqual(["Lobster"]);
	});

	it.each([
		[
			"an oversized content-length",
			() =>
				metadataResponse("{}", {
					headers: { "content-length": String(10 * 1024 * 1024 + 1) },
				}),
			"unusable",
			/too large/i,
		],
		[
			"an unexpected content type",
			() =>
				metadataResponse("<html></html>", {
					headers: { "content-length": "13", "content-type": "text/html" },
				}),
			"unusable",
			/Content-Type/,
		],
		[
			"an HTTP failure",
			() => metadataResponse("{}", { status: 503, headers: { "content-length": "2" } }),
			"failed",
			/HTTP 503/,
		],
		["a body that is not JSON", () => metadataResponse("nope"), "unusable", /isn't JSON/],
		["a body with no family list", () => metadataResponse("{}"), "unusable", /familyMetadataList/],
	])(
		"answers %s after three attempts, backing off between them",
		async (_what, response, kind, detail) => {
			const { result, startedAt } = await timedFetch(async () => response());
			expect(result).toMatchObject({ kind, detail: expect.stringMatching(detail) });
			expect(startedAt).toEqual([0, 1000, 3000]);
		},
	);

	it("answers a network that throws as failed, with what it threw", async () => {
		const { result, startedAt } = await timedFetch(async () => {
			throw new Error("getaddrinfo ENOTFOUND");
		});
		expect(result).toEqual({ kind: "failed", detail: "getaddrinfo ENOTFOUND" });
		expect(startedAt).toHaveLength(3);
	});

	it("gives a network that never answers one deadline, attempts and back-off together", async () => {
		const { result, startedAt, took } = await timedFetch(
			(_url, { signal }) =>
				new Promise((_resolve, reject) => {
					signal.addEventListener("abort", () => reject(new Error("aborted")));
				}),
		);
		// 5 s, a second's wait, then what is left: the wait before a third would pass 10 s.
		expect(startedAt).toEqual([0, 6000]);
		expect(took).toBe(10_000);
		expect(result).toEqual({ kind: "failed", detail: "no answer within 4 s" });
	});
});
