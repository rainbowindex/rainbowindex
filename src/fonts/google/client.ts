/**
 * The Google Fonts metadata: what `https://fonts.google.com/metadata/fonts`
 * says about each family, and the fetch that reads it. The metadata is a
 * value — a map the resolver holds and the cache round-trips — never a place
 * something writes into.
 */

import { errorMessage, readTextCapped } from "../../io.js";
import { isJSONObject } from "../../jsonc.js";
import { SAFE_FONT_FAMILY_RE } from "../model.js";

/** What the metadata says about one family. */
export interface GoogleFontMeta {
	readonly family: string;
	readonly axes?: readonly GoogleFontAxis[];
	/**
	 * The weights the family ships as upright files, ascending. The metadata
	 * lists every file of a family under `fonts`, keyed `400` or `400i`, and
	 * this is where a static family's weights and a family's italics are read:
	 * Google sends no `ital` axis, and a static family has no `wght` axis.
	 */
	readonly uprightWeights: readonly number[];
	/** The weights the family ships as italic files, ascending; empty when it has none. */
	readonly italicWeights: readonly number[];
}

/** One variation axis of a family: `wght` from 100 to 900. */
export interface GoogleFontAxis {
	readonly tag: string;
	readonly start: number;
	readonly end: number;
}

/** The metadata, by family name. */
export type GoogleFontMetadata = ReadonlyMap<string, GoogleFontMeta>;

/**
 * What a fetch came to: the metadata, a response that is not the metadata
 * (`unusable`, RI-1207), or no response to read (`failed`, RI-1205). `detail` is
 * the sentence the load says it in.
 */
export type FetchedMetadata =
	| { readonly kind: "ok"; readonly metadata: GoogleFontMetadata }
	| { readonly kind: "unusable" | "failed"; readonly detail: string };

const unusable = (detail: string): FetchedMetadata => ({ kind: "unusable", detail });

const METADATA_URL = "https://fonts.google.com/metadata/fonts";
const MAX_RESPONSE_SIZE = 10 * 1024 * 1024;

/** How long one attempt may take. */
const ATTEMPT_TIMEOUT_MS = 5000;
/** What each failed attempt waits before the next: three attempts at most. */
const BACK_OFF_MS: readonly number[] = [1000, 2000];
/** How long the attempts and the waits between them may take together. */
const FETCH_DEADLINE_MS = 10_000;

// ---------------------------------------------------------------------------
// Reading the metadata — one reader, for the network and the cache alike
// ---------------------------------------------------------------------------

const isFiniteNumber = (value: unknown): value is number =>
	typeof value === "number" && Number.isFinite(value);

/** Finite numbers only — a weight list as the metadata or the cache spells it. */
function isWeightList(value: unknown): value is readonly number[] {
	return Array.isArray(value) && value.every(isFiniteNumber);
}

/** The axes that are axes — a tag and two finite bounds — frozen; `undefined` when there is no list. */
function readAxes(value: unknown): readonly GoogleFontAxis[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const axes = value.flatMap((axis: unknown) =>
		isJSONObject(axis) &&
		typeof axis.tag === "string" &&
		isFiniteNumber(axis.start) &&
		isFiniteNumber(axis.end)
			? [Object.freeze({ tag: axis.tag, start: axis.start, end: axis.end })]
			: [],
	);
	return Object.freeze(axes);
}

/**
 * One family's metadata, validated and frozen — or `null` when `value` is not
 * one: a family name outside the safe characters (the trust boundary
 * `SAFE_FONT_FAMILY_RE` draws for every family name), weight lists missing, or
 * both of them empty. A cache entry written before the weight lists were read
 * is such a `null`, because narrowing on it would drop every italic again; so
 * is a family with no files, which names nothing to load and would narrow its
 * slot to no weight at all, so its defaults stand. Every family the network
 * sends and every entry the cache holds is read here, so the two cannot accept
 * different shapes.
 */
export function readMeta(value: unknown): GoogleFontMeta | null {
	if (!isJSONObject(value)) return null;
	const { family, axes, uprightWeights, italicWeights } = value;
	if (typeof family !== "string" || !SAFE_FONT_FAMILY_RE.test(family)) return null;
	if (axes !== undefined && !Array.isArray(axes)) return null;
	if (!isWeightList(uprightWeights) || !isWeightList(italicWeights)) return null;
	if (uprightWeights.length === 0 && italicWeights.length === 0) return null;
	return Object.freeze({
		family,
		axes: readAxes(axes),
		uprightWeights: Object.freeze([...uprightWeights]),
		italicWeights: Object.freeze([...italicWeights]),
	});
}

/** A `fonts` key: a weight, and an `i` when the file is italic. */
const FONT_FILE_KEY_RE = /^(\d+)(i?)$/;

/**
 * The upright and italic weights a family ships, ascending, from its `fonts`
 * keys. This is the only place the metadata says whether a family has italics
 * at all — it sends no `ital` axis — and which weights a static family has.
 */
function readFontFiles(fonts: unknown): { uprightWeights: number[]; italicWeights: number[] } {
	const upright = new Set<number>();
	const italic = new Set<number>();
	for (const key of isJSONObject(fonts) ? Object.keys(fonts) : []) {
		const match = FONT_FILE_KEY_RE.exec(key);
		if (match) (match[2] === "i" ? italic : upright).add(Number(match[1]));
	}
	const ascending = (weights: Set<number>) => [...weights].sort((a, b) => a - b);
	return { uprightWeights: ascending(upright), italicWeights: ascending(italic) };
}

/**
 * One family of the response, in the shape {@link readMeta} reads: the axes'
 * `min`/`max` as `start`/`end`, and the weights its files are keyed by.
 */
function fromResponse(item: unknown): GoogleFontMeta | null {
	if (!isJSONObject(item)) return null;
	const axes = Array.isArray(item.axes)
		? item.axes.map((axis: unknown) =>
				isJSONObject(axis) ? { tag: axis.tag, start: axis.min, end: axis.max } : axis,
			)
		: item.axes;
	return readMeta({ family: item.family, axes, ...readFontFiles(item.fonts) });
}

/**
 * The families a response lists, by name. One that is not a family is passed
 * over, a family with no files among them ({@link readMeta}), as a cache entry
 * that is not one is. A body that is not the metadata at all is `unusable`.
 */
function metadataFrom(text: string): FetchedMetadata {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return unusable("Google Fonts metadata response isn't JSON.");
	}
	if (!isJSONObject(body) || !Array.isArray(body.familyMetadataList)) {
		return unusable("Google Fonts metadata response has no familyMetadataList.");
	}
	const metadata = new Map<string, GoogleFontMeta>();
	for (const item of body.familyMetadataList) {
		const meta = fromResponse(item);
		if (meta !== null) metadata.set(meta.family, meta);
	}
	return { kind: "ok", metadata };
}

// ---------------------------------------------------------------------------
// The fetch
// ---------------------------------------------------------------------------

async function askEndpoint(signal: AbortSignal): Promise<FetchedMetadata> {
	const res = await fetch(METADATA_URL, { signal });
	const contentLength = res.headers.get("content-length");
	if (contentLength && Number(contentLength) > MAX_RESPONSE_SIZE) {
		return unusable(`Google Fonts metadata response too large (${contentLength} bytes).`);
	}
	if (!res.ok) {
		return {
			kind: "failed",
			detail: `Google Fonts metadata request failed with HTTP ${res.status}.`,
		};
	}
	const contentType = res.headers.get("content-type") ?? "";
	if (contentType && !contentType.includes("json")) {
		return unusable(
			`Google Fonts metadata returned unexpected Content-Type "${contentType}" instead of JSON.`,
		);
	}
	if (!res.body) return unusable("Google Fonts metadata response has no readable body.");
	const text = await readTextCapped(res.body, MAX_RESPONSE_SIZE);
	if (text === null) {
		return unusable(`Google Fonts metadata response too large (>${MAX_RESPONSE_SIZE} bytes).`);
	}
	return metadataFrom(text);
}

/** One attempt, given up on after `timeoutMs`. */
async function attempt(timeoutMs: number): Promise<FetchedMetadata> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await askEndpoint(controller.signal);
	} catch (err) {
		return {
			kind: "failed",
			detail: controller.signal.aborted
				? `no answer within ${timeoutMs / 1000} s`
				: errorMessage(err),
		};
	} finally {
		clearTimeout(timeout);
	}
}

/**
 * The metadata, fetched. Tried up to three times, a second and then two apart,
 * whatever the failure was, until {@link FETCH_DEADLINE_MS} is spent: an attempt
 * gets what is left of it, and no attempt starts once the wait before it would
 * reach it. Answers with the last attempt's result, and never rejects.
 */
export async function fetchGoogleFontMetadata(): Promise<FetchedMetadata> {
	const deadline = Date.now() + FETCH_DEADLINE_MS;
	for (let tried = 0; ; tried++) {
		const fetched = await attempt(Math.min(ATTEMPT_TIMEOUT_MS, deadline - Date.now()));
		const backOff = BACK_OFF_MS[tried];
		if (fetched.kind === "ok" || backOff === undefined || Date.now() + backOff >= deadline) {
			return fetched;
		}
		await new Promise((resolve) => setTimeout(resolve, backOff));
	}
}
