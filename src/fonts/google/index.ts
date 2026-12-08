/**
 * Google Fonts metadata as a value: the policy the process's environment
 * states, the one load that follows it (cache, network, stale cache), and the
 * resolver that holds the metadata once loaded and narrows each Google slot's
 * defaults by it (google/narrow.ts).
 *
 * Nothing here is a place that I/O writes into: the metadata is a map the load
 * returns and the resolver keeps in a closure.
 */

import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import { weakMemo } from "../../memo.js";
import { climbsOut, isAbsolutePath } from "../../paths.js";
import { consoleLine, envFlag, isOffline, isRIDebug } from "../../runtime.js";
import { collect, type Report } from "../../report.js";
import {
	type FontSlot,
	faceStyleText,
	GOOGLE_DEFAULT_STYLE,
	GOOGLE_DEFAULT_WEIGHT,
} from "../model.js";
import { type FontCacheFile, fontCacheFile, readFontCache, saveFontCache } from "./cache.js";
import {
	type FetchedMetadata,
	fetchGoogleFontMetadata,
	type GoogleFontMetadata,
} from "./client.js";
import { narrowGoogleSlots } from "./narrow.js";

// ---------------------------------------------------------------------------
// Policy
// ---------------------------------------------------------------------------

const DEFAULT_CACHE_DIR = "node_modules/.cache/rainbowindex";
const DEFAULT_FONT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FONT_CACHE_TTL_SECONDS = 30 * 24 * 60 * 60;

/** How a build may learn the metadata, as the environment states it. */
export interface FontPolicy {
	/** `RI_OFFLINE`: never touch the network, and take the cache at any age. */
	readonly offline: boolean;
	/** `RI_FETCH_FONTS` not turned off: the network may be asked when the cache cannot answer. */
	readonly fetchEnabled: boolean;
	/** Where the cache lives, or null when `RI_CACHE_DIR` cannot be used and the cache is off. */
	readonly cacheFile: FontCacheFile | null;
	/** How old the cache may be and still answer an online build, from `RI_FONT_CACHE_TTL`. */
	readonly ttlMs: number;
	/** `RI_DEBUG`: say on the console when the network is asked. */
	readonly debug: boolean;
}

/**
 * The cache file `RI_CACHE_DIR` names, or null when the directory cannot be
 * used. An unusable directory turns the cache off rather than failing the
 * build: RI-1208 or RI-1209 is reported, and the fetch goes on without reading
 * or writing a file. Absolute on either platform counts (paths.ts), so
 * a Windows path is refused on every host.
 */
function readCacheFile(dir: string, cwd: string, report: Report): FontCacheFile | null {
	if (isAbsolutePath(dir)) {
		report.report(
			diagnostic(
				"RI-1208",
				`RI_CACHE_DIR must be a relative path, got absolute path: "${dir}". The font cache is off for this build. Use a relative path like "${DEFAULT_CACHE_DIR}".`,
			),
		);
		return null;
	}
	if (climbsOut(dir)) {
		report.report(
			diagnostic(
				"RI-1209",
				`RI_CACHE_DIR can't contain ".." segments: "${dir}". The font cache is off for this build. Use a direct relative path like "${DEFAULT_CACHE_DIR}".`,
			),
		);
		return null;
	}
	return fontCacheFile(dir, cwd);
}

/** The cache lifetime `RI_FONT_CACHE_TTL` states, in milliseconds, clamped to the maximum with RI-1211. */
function readCacheTTL(value: string | undefined, report: Report): number {
	if (!value) return DEFAULT_FONT_CACHE_TTL_MS;
	const seconds = Number(value);
	if (Number.isNaN(seconds) || seconds < 0) return DEFAULT_FONT_CACHE_TTL_MS;
	if (seconds > MAX_FONT_CACHE_TTL_SECONDS) {
		report.report(
			diagnostic(
				"RI-1211",
				`RI_FONT_CACHE_TTL=${seconds} exceeds maximum of ${MAX_FONT_CACHE_TTL_SECONDS} seconds (30 days). Clamping to 30 days.`,
			),
		);
		return MAX_FONT_CACHE_TTL_SECONDS * 1000;
	}
	return seconds * 1000;
}

/**
 * The font-metadata policy the process's environment states, the cache found
 * under its working directory: the one reading of `RI_OFFLINE`,
 * `RI_FETCH_FONTS`, `RI_CACHE_DIR`, `RI_FONT_CACHE_TTL` and `RI_DEBUG`
 * (docs/environment-variables.md). A value that cannot be used is reported
 * here — RI-1208 and RI-1209 for a cache directory that is absolute or climbs
 * out, RI-1211 for a lifetime past the maximum — and the policy carries what
 * the build does instead: the cache off, the lifetime clamped.
 */
function readFontPolicy(report: Report): FontPolicy {
	const { env } = process;
	return {
		offline: isOffline(env),
		fetchEnabled: envFlag(env, "RI_FETCH_FONTS") !== false,
		cacheFile: readCacheFile(env.RI_CACHE_DIR || DEFAULT_CACHE_DIR, process.cwd(), report),
		ttlMs: readCacheTTL(env.RI_FONT_CACHE_TTL, report),
		debug: isRIDebug(env),
	};
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

/** What asking the network came to: its answer, or `skipped` where the policy forbids asking. */
type Fetched = FetchedMetadata | { readonly kind: "skipped" };

/** The network's answer, where the policy lets it be asked. */
async function fetchUnlessForbidden(policy: FontPolicy): Promise<Fetched> {
	if (!policy.fetchEnabled) return { kind: "skipped" };
	if (policy.debug) console.warn(consoleLine("RI-DEBUG", "Fetching Google Fonts metadata..."));
	return fetchGoogleFontMetadata();
}

/**
 * The metadata, from wherever the policy lets it come: a cache that is fresh —
 * or, offline, of any age — then the network when it may be asked, then a
 * stale cache, which beats the defaults. Null when none of them answers, and
 * what is reported says why: RI-1206 offline with nothing cached, RI-1207 for a
 * response that is not the metadata, RI-1205 for a fetch that failed with
 * nothing stale to fall back on. A fetch that succeeds writes the cache for the
 * next build. Never rejects.
 */
async function loadGoogleFontList(report: Report): Promise<GoogleFontMetadata | null> {
	const policy = readFontPolicy(report);
	const { cacheFile } = policy;
	const cached = cacheFile ? await readFontCache(cacheFile) : null;
	// Offline, any age will do: there is nothing newer to be had.
	if (cached && (policy.offline || Date.now() - cached.mtimeMs <= policy.ttlMs))
		return cached.metadata;

	if (policy.offline) {
		report.report(
			diagnostic(
				"RI-1206",
				`RI_OFFLINE is set but no local font cache ${cacheFile ? `found at ${cacheFile.name}` : "is available"}. Run once with network access to fill it. A non-variable font defaults to weight "${GOOGLE_DEFAULT_WEIGHT.text}" and may produce a broken Google Fonts URL. Set an explicit weight in the @font directive to avoid this.`,
			),
		);
		return null;
	}

	const fetched = await fetchUnlessForbidden(policy);
	if (fetched.kind === "ok") {
		if (cacheFile) await saveFontCache(cacheFile, fetched.metadata, report);
		return fetched.metadata;
	}
	if (fetched.kind === "unusable") {
		report.report(diagnostic("RI-1207", `${fetched.detail} Retry, or pin explicit weights.`));
	}

	if (cached) return cached.metadata;
	if (fetched.kind === "failed") {
		report.report(
			diagnostic(
				"RI-1205",
				`Couldn't fetch Google Fonts metadata (${fetched.detail}). A font with no explicit weight or style defaults to "${GOOGLE_DEFAULT_WEIGHT.text}" and "${faceStyleText(GOOGLE_DEFAULT_STYLE)}", and a non-variable font may produce a broken Google Fonts URL. Run with network access to fill the metadata cache, or set an explicit weight and style in the @font directive.`,
			),
		);
	}
	return null;
}

// ---------------------------------------------------------------------------
// The resolver
// ---------------------------------------------------------------------------

/** After a load that found no metadata, how long the resolver waits before it tries again. */
const FETCH_RETRY_COOLDOWN_MS = 30_000;

/**
 * Turns the theme's Google font slots into the ones the build emits, reporting
 * what the load found to `report`: a `resolveFonts` callback (`FontResolver`,
 * compile/pipeline.ts) that always answers asynchronously.
 */
export type GoogleFontResolver = (
	fonts: readonly FontSlot[],
	report: Report,
) => Promise<readonly FontSlot[]>;

/** Where a resolver's one load has got to. */
type LoadState =
	| { readonly state: "idle" }
	| { readonly state: "loading"; readonly attempt: Promise<readonly Diagnostic[]> }
	| {
			readonly state: "loaded";
			readonly narrow: (fonts: readonly FontSlot[]) => readonly FontSlot[];
	  }
	| { readonly state: "failed"; readonly at: number };

/** The state once `metadata` is there: each slot array narrowed against it once. */
function loadedState(metadata: GoogleFontMetadata): LoadState {
	return {
		state: "loaded",
		narrow: weakMemo((fonts: readonly FontSlot[]) => narrowGoogleSlots(fonts, metadata)),
	};
}

/** A load with nothing to say: done already, or inside the cooldown. */
const NOTHING: Promise<readonly Diagnostic[]> = Promise.resolve([]);

/**
 * A font resolver that loads the metadata once and narrows each Google slot's
 * defaults to what its family ships.
 *
 * The first call loads; callers that arrive while the load is in flight share
 * it, and what it reported; once the metadata is there, a call does no work and
 * reports nothing. A load that found nothing is not retried inside the cooldown:
 * a watch rebuild on a network that is down should not fetch and warn again every
 * save. A load takes no longer than the fetch's deadline
 * (`FETCH_DEADLINE_MS`, client.ts), so a build waits for it and nothing outlives
 * the build.
 *
 * Identity contract: the same slot array narrowed against the same metadata is
 * the same output array, held by the `loaded` state's memo. Watch rebuilds hand
 * in the same (memoized) theme fonts every build, so a stable output lets
 * `finalizeProjectCompilation` keep the effective theme object — and every
 * theme-identity-keyed cache — alive. Until the metadata is there an input is its
 * own output.
 */
function createGoogleFontResolver(): GoogleFontResolver {
	let load: LoadState = { state: "idle" };

	function loadOnce(): Promise<readonly Diagnostic[]> {
		if (load.state === "loaded") return NOTHING;
		if (load.state === "loading") return load.attempt;
		if (load.state === "failed" && Date.now() - load.at < FETCH_RETRY_COOLDOWN_MS) return NOTHING;
		const attempt = (async () => {
			const heard = collect();
			const metadata = await loadGoogleFontList(heard);
			load = metadata === null ? { state: "failed", at: Date.now() } : loadedState(metadata);
			return heard.found;
		})();
		load = { state: "loading", attempt };
		return attempt;
	}

	return async (fonts, report) => {
		if (!fonts.some((slot) => slot.kind === "google")) return fonts;
		for (const found of await loadOnce()) report.report(found);
		return load.state === "loaded" ? load.narrow(fonts) : fonts;
	};
}

/**
 * The default font resolver, one per process: the metadata is loaded once,
 * as the environment's policy says, and every build in the process reads it.
 */
export const resolveGoogleFonts: GoogleFontResolver = createGoogleFontResolver();
