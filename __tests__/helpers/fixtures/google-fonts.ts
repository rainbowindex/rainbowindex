/**
 * Google Fonts fixtures: the metadata as the fetch and the cache hand it over,
 * the response the metadata endpoint sends, the cache file a build reads, and
 * a load of a test's own — a working directory for the cache, the font
 * variables at their defaults, and the resolver as a new process has it.
 */

import { utimesSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import type { GoogleFontMeta, GoogleFontMetadata } from "../../../src/fonts/google/client.js";
import type { GoogleFontResolver } from "../../../src/fonts/google/index.js";
import { freshImport } from "../fs/modules.js";
import { testProject, write } from "../fs/test-project.js";

/** A day, in milliseconds: the unit the cache's lifetime is reasoned in. */
export const DAY = 24 * 60 * 60 * 1000;

/** The weights of a family with every file from 100 to 900. */
export const ALL_WEIGHTS: readonly number[] = [100, 200, 300, 400, 500, 600, 700, 800, 900];

/** {@link ALL_WEIGHTS} as the metadata endpoint lists a family's upright files: `"100"` to `"900"`. */
export const ALL_WEIGHT_FILES: readonly string[] = ALL_WEIGHTS.map(String);

/** One family's metadata, with a static upright 400 unless `meta` says otherwise. */
export function googleMeta(meta: Partial<GoogleFontMeta> & { family: string }): GoogleFontMeta {
	return { axes: [], uprightWeights: [400], italicWeights: [], ...meta };
}

/** The metadata of one family, as the fetch or the cache would hand it over. */
export function metadataOf(meta: Partial<GoogleFontMeta> & { family: string }): GoogleFontMetadata {
	return new Map([[meta.family, googleMeta(meta)]]);
}

/** Inter as a variable family from 200 to 800, upright and italic. */
export const INTER_200_800: GoogleFontMetadata = metadataOf({
	family: "Inter",
	axes: [{ tag: "wght", start: 200, end: 800 }],
	uprightWeights: [200, 800],
	italicWeights: [200, 800],
});

/** A cache entry as the cache writes one: Inter, variable, with every weight upright and italic. */
export const INTER_CACHE_ENTRY = {
	family: "Inter",
	axes: [{ tag: "wght", start: 100, end: 900 }],
	uprightWeights: ALL_WEIGHTS,
	italicWeights: ALL_WEIGHTS,
};

/** {@link INTER_CACHE_ENTRY} as the metadata a load hands over: variable from 100 to 900. */
export const INTER_100_900: GoogleFontMetadata = metadataOf(INTER_CACHE_ENTRY);

/**
 * A family as `https://fonts.google.com/metadata/fonts` lists it: axes as
 * `[tag, min, max]`, and every file of the family under `fonts` as `400` or
 * `400i` — the only place the endpoint says which weights and italics exist.
 * `axes: undefined` writes a record with no `axes` key at all, as the endpoint
 * sends some families.
 */
export function metadataFamily(
	family: string,
	axes: ReadonlyArray<readonly [string, number, number]> | undefined,
	files: readonly string[],
): Record<string, unknown> {
	return {
		family,
		category: "sans-serif",
		...(axes === undefined
			? {}
			: { axes: axes.map(([tag, min, max]) => ({ tag, min, max, defaultValue: min })) }),
		fonts: Object.fromEntries(files.map((file) => [file, { thickness: null }])),
	};
}

/** {@link INTER_200_800} as the metadata endpoint lists it. */
export const SERVED_INTER = metadataFamily(
	"Inter",
	[["wght", 200, 800]],
	["200", "800", "200i", "800i"],
);

/**
 * What the metadata endpoint sends: `{ familyMetadataList: families }` as
 * JSON with a 200, unless `init` says otherwise. A string `body` is sent as
 * written, for a response that is not the metadata.
 */
export function metadataResponse(
	body: readonly unknown[] | string,
	init: { readonly status?: number; readonly headers?: Readonly<Record<string, string>> } = {},
): Response {
	return new Response(
		typeof body === "string" ? body : JSON.stringify({ familyMetadataList: body }),
		{
			status: init.status ?? 200,
			headers: { "content-type": "application/json", ...init.headers },
		},
	);
}

/**
 * Answer every `fetch` with the metadata endpoint's response — over `families`,
 * or the `Response` a function makes for each request — and count the
 * requests. `fetch` is stubbed, so the runner restores it after the test.
 */
export function serveMetadata(
	families: readonly unknown[] | (() => Response),
	init?: Parameters<typeof metadataResponse>[1],
): { readonly calls: () => number } {
	let calls = 0;
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => {
			calls++;
			return typeof families === "function" ? families() : metadataResponse(families, init);
		}),
	);
	return { calls: () => calls };
}

/** A `fetch` the endpoint answers with a 503: a network that is up, and a fetch that fails. */
export const downFetch = async (): Promise<Response> => metadataResponse("", { status: 503 });

/**
 * A `fetch` that never answers, and rejects once the request is aborted, as a
 * network that has gone quiet does: what a fetch's deadline is for.
 */
export const hangingFetch = (
	_url: string,
	{ signal }: { readonly signal: AbortSignal },
): Promise<never> =>
	new Promise((_resolve, reject) => {
		signal.addEventListener("abort", () => reject(new Error("aborted")));
	});

/** Where a test's Google Fonts load runs, and what it did. */
export interface FontLoad {
	/** The test's own working directory, which the cache is found in. */
	readonly cwd: string;
	/** The cache file `RI_CACHE_DIR=.ri-cache` names under {@link cwd}. */
	readonly cacheFile: string;
	/**
	 * The Google font resolver every build runs (`resolveGoogleFonts`), as a
	 * new process in {@link cwd} starts with it: its module loaded afresh, so
	 * it holds no metadata an earlier load found, and the cache found under
	 * {@link cwd}. It reads its policy from the environment and fetches
	 * through the global `fetch`, which a test stubs ({@link serveMetadata}).
	 */
	resolver(): Promise<GoogleFontResolver>;
}

/**
 * The resolver a new process in `cwd` starts with: its module loaded afresh,
 * with `process.cwd()` answering `cwd` until the test ends.
 */
async function freshResolverIn(cwd: string): Promise<GoogleFontResolver> {
	const { resolveGoogleFonts } = await freshImport(
		() => import("../../../src/fonts/google/index.js"),
	);
	vi.spyOn(process, "cwd").mockReturnValue(cwd);
	return resolveGoogleFonts;
}

/**
 * A load of the running test's own: a new empty working directory, removed
 * when the test finishes; the font variables at the defaults — online,
 * fetching on, no debug output, the default lifetime — with the cache in
 * `.ri-cache` under that directory. An absolute `RI_CACHE_DIR` is refused
 * (RI-1208), so the working directory is what keeps the cache out of the
 * checkout: a test that names another cache directory names it relative to
 * {@link FontLoad.cwd} too. The variables are stubbed, so the runner restores
 * them after the test.
 *
 * Call it in a test or a `beforeEach`.
 */
export function isolatedFontLoad(): FontLoad {
	const cwd = testProject({}, { perTest: true });
	vi.stubEnv("RI_CACHE_DIR", ".ri-cache");
	vi.stubEnv("RI_OFFLINE", undefined);
	vi.stubEnv("RI_FETCH_FONTS", undefined);
	vi.stubEnv("RI_FONT_CACHE_TTL", undefined);
	vi.stubEnv("RI_DEBUG", undefined);
	return {
		cwd,
		cacheFile: join(cwd, ".ri-cache/google.json"),
		resolver: () => freshResolverIn(cwd),
	};
}

/** Write a cache of `entries` where `load` reads it, as the cache writes one. */
export function writeFontCache(load: FontLoad, entries: readonly unknown[]): void {
	write(load.cwd, ".ri-cache/google.json", JSON.stringify(entries));
}

/** Make the cache file `days` old. */
export function ageFontCache(load: FontLoad, days: number): void {
	const then = new Date(Date.now() - days * DAY);
	utimesSync(load.cacheFile, then, then);
}
