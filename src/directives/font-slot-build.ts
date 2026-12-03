/**
 * A `@font` slot built from its family ({@link Preamble}, font-family.ts) and
 * its body ({@link SlotBody}, font-slot-body.ts): the one `FontSlot` the theme
 * carries.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { EVERY_CHARACTER, isPathOrURL, unicodeRangeKey } from "../fonts/face-grammar.js";
import {
	type FaceDescriptors,
	type FileFace,
	type FontSlot,
	faceStyle,
	faceStyleText,
	faceWeight,
	type GoogleFace,
	isSpanned,
	keywordStyle,
} from "../fonts/model.js";
import type { Report } from "../report.js";
import type { Preamble } from "./font-family.js";
import type { SlotBody } from "./font-slot-body.js";
import type { BodyReport } from "./report.js";

/**
 * Warn (RI-1214) when a later face takes over an earlier one. Among faces of one
 * weight and style CSS checks the later first, across its whole `unicode-range`,
 * so two with one range are duplicates, and so is a later face that covers every
 * character. A first face with no range isn't: a later one takes its own range
 * and the first supplies the rest. Nor are two different ranges, where the
 * browser picks by the character it's drawing. That's how a family is subset.
 *
 * The weight is compared as read, so `400,700` and `400, 700` are one weight; the
 * message quotes it as written. Asked of the faces the slot emits, after
 * {@link localFaces} has skipped and collapsed what it does, so a face that is
 * never written duplicates nothing, and two whose styles collapse to one do.
 */
function warnDuplicateFaces(slot: string, faces: readonly FileFace[], report: Report): void {
	if (faces.length < 2) return;
	const seen = new Set<string>();
	for (const face of faces) {
		const weight = faceWeight(face);
		const style = faceStyleText(faceStyle(face));
		const spans = weight.spans.map(({ min, max }) => `${min}-${max}`);
		const key = `${spans.join(",") || weight.text}|${style}`;
		const range = unicodeRangeKey(face.unicodeRange);
		if (seen.has(`${key}|${range}`)) {
			const named = face.unicodeRange
				? `weight "${weight.text}", style "${style}" and unicode-range "${face.unicodeRange}"`
				: `weight "${weight.text}" and style "${style}"`;
			report.report(
				diagnostic(
					"RI-1214",
					`@font slot "${slot}" has duplicate faces with ${named}. The later @font-face wins. Remove the duplicate, or give it a distinct weight, style or unicode-range.`,
				),
			);
		} else if (range === EVERY_CHARACTER && seen.has(key)) {
			report.report(
				diagnostic(
					"RI-1214",
					`@font slot "${slot}" has a face at "${face.source.url}" that covers every character, after another with weight "${weight.text}" and style "${style}". The later @font-face wins. Put it first, or give it a narrower unicode-range.`,
				),
			);
		}
		seen.add(key);
		seen.add(`${key}|${range}`);
	}
}

/**
 * The faces a local slot can emit. A face's source must be a path or a URL
 * ({@link isPathOrURL}, RI-1201), and a local face's style one descriptor
 * (RI-1203) — both checked here, where a warning is filed under the `@font`
 * that wrote the face, rather than when the stylesheet is written.
 */
function localFaces(
	slot: string,
	family: string,
	faces: readonly FileFace[],
	report: Report,
): FileFace[] {
	const out: FileFace[] = [];
	for (const face of faces) {
		const src = face.source.url;
		if (!isPathOrURL(src)) {
			report.report(
				diagnostic(
					"RI-1201",
					`@font slot "${slot}" has a face at "${src}", which is neither a path nor a URL. Start the src with "/", "." or "http". The face was skipped.`,
				),
			);
			continue;
		}
		// A local face's style must be a single descriptor — "normal italic" is
		// a Google URL convention, not valid CSS. Oblique angle ranges like
		// "oblique 0deg 14deg" are one descriptor.
		const style = face.style;
		if (style?.kind === "keywords" && style.words.length > 1) {
			const [first] = style.words;
			report.report(
				diagnostic(
					"RI-1203",
					`Local font "${family}" has a compound font-style "${faceStyleText(style)}". A @font-face takes one style. Split upright and italic into 2 faces: \`face { src: url("/fonts/…"); }\` and \`face { src: url("/fonts/…"); style: italic; }\`. "${first}" was used.`,
				),
			);
			out.push({ ...face, style: keywordStyle(first) });
			continue;
		}
		out.push(face);
	}
	return out;
}

/** RI-1219: a preload default on a slot whose fonts are not local files. */
function preloadIgnored(slot: string, kind: string) {
	return diagnostic(
		"RI-1219",
		`@font slot "${slot}": preload has no effect on ${kind} fonts. Remove it: only local font files can preload.`,
	);
}

/** RI-1219: a unicode-range default on a slot whose fonts are not local files. */
function unicodeRangeIgnored(slot: string, kind: string) {
	return diagnostic(
		"RI-1219",
		`@font slot "${slot}": unicode-range has no effect on ${kind} fonts. Only a local font file's @font-face takes one.`,
	);
}

/**
 * The descriptors of a Google face, whose weight goes into the stylesheet's URL,
 * where no compile reaches: a weight that holds a call is refused (RI-1217), and
 * the face keeps its default.
 */
function googleDescriptors(
	descriptors: FaceDescriptors,
	slot: string,
	report: Report,
): Omit<GoogleFace, "source"> {
	const { weight, ...rest } = descriptors;
	if (weight === undefined) return rest;
	if (isSpanned(weight)) return { ...rest, weight };
	report.report(
		diagnostic(
			"RI-1217",
			`@font option "weight" in slot "${slot}" has the value "${weight.text}", which holds a call. A Google font's weight goes into its URL, where no call is compiled. Write a number, \`normal\` or \`bold\`, a range such as \`300 900\` or a list such as \`400, 700\`. The entry was ignored.`,
		),
	);
	return rest;
}

/** What loads a slot's family, which is the one thing every check on a slot keys on. */
type SlotKind = "system" | "reference" | "sanitised" | "google" | "local" | "manual";

/** A named slot's kind: its preamble's, a stack's by whether it has faces to load. */
function slotKindOf(
	pre: Exclude<Preamble, { kind: "system" }>,
	hasFaces: boolean,
): Exclude<SlotKind, "system"> {
	if (pre.kind !== "stack") return pre.kind;
	return hasFaces ? "local" : "manual";
}

/** What a slot states to no effect: its body, its faces, and whether its preamble asked Google too. */
interface Stated {
	readonly body: SlotBody;
	readonly defaults: FaceDescriptors;
	/** Whether it loads a font of its own besides: `face` entries, or a reference's `from: google`. */
	readonly loads: boolean;
}

/**
 * What a slot of each kind states to no effect, and is told about. A system slot
 * has no family to measure, and a sanitised one has already been told its family
 * changed and loads nothing, so neither is told more than it has to be: the gaps
 * in this table are deliberate.
 */
const IGNORED: Readonly<
	Record<
		SlotKind,
		{
			/** What it says of a font it is told to load besides its own source ({@link Stated.loads}). */
			readonly loading?: (slot: string, family: string) => Diagnostic;
			/** The word for it in a sentence about `preload` or `unicode-range`, which only a local file's face takes. */
			readonly localOnly?: string;
			/** What it is in a sentence about `metrics`, which only a loaded font takes. */
			readonly metrics?: string;
		}
	>
> = {
	system: { localOnly: "system" },
	reference: {
		// Loading is not a reference's business: whoever declared the variable owns
		// the file, so `from: google` and `face` entries have nothing to load here.
		loading: (slot, family) =>
			diagnostic(
				"RI-1217",
				`@font slot "${slot}" reads its family from \`${family}\` and also loads a font. A referenced family names no file this build can fetch, so the loading was ignored. Drop \`from: google\` and the \`face\` entries, or write the family name.`,
			),
		localOnly: "reference",
		metrics: "a referenced family",
	},
	sanitised: {},
	google: {
		loading: (slot, family) =>
			diagnostic(
				"RI-1204",
				`@font slot "${slot}" loads "${family}" from google but also declares local face entries. A provider font can't be combined with local faces, so the faces were ignored. Pick one source.`,
			),
		localOnly: "google",
	},
	local: {},
	manual: { localOnly: "manual", metrics: "a manual font stack" },
};

/** What a slot of `kind` states to no effect, said once its kind is known. */
function reportIgnored(
	kind: SlotKind,
	pre: Preamble,
	{ body, defaults, loads }: Stated,
	slot: string,
	report: BodyReport,
): void {
	const ignored = IGNORED[kind];
	if (ignored.loading !== undefined && loads && pre.kind !== "system") {
		report.report(ignored.loading(slot, pre.family));
	}
	if (ignored.metrics !== undefined && body.metrics !== undefined) {
		report.report(
			diagnostic(
				"RI-1220",
				`@font slot "${slot}" sets metrics on ${ignored.metrics}. Metrics apply only to loaded fonts, from Google or a local file. The entry has no effect.`,
			),
		);
	}
	if (ignored.localOnly === undefined) return;
	if (body.stated.has("preload")) {
		report.report(preloadIgnored(slot, ignored.localOnly));
	}
	if (defaults.unicodeRange !== undefined) {
		report.report(unicodeRangeIgnored(slot, ignored.localOnly));
	}
}

/** Build one FontSlot from its family and its body. Each kind is built whole here; nothing else makes one. */
export function buildSlot(
	slot: string,
	pre: Preamble,
	body: SlotBody,
	report: BodyReport,
): FontSlot {
	// The body's descriptors are defaults for every face, and a face's own
	// override them. The body read them all, whatever kind the slot turns out
	// to be.
	const defaults: FaceDescriptors = { display: "swap", ...body.defaults };
	const faces = body.faces.map(
		(f): FileFace => ({ source: { kind: "file", url: f.src }, ...defaults, ...f.descriptors }),
	);
	const stated: Stated = {
		body,
		defaults,
		loads: faces.length > 0 || (pre.kind === "reference" && pre.google),
	};
	if (pre.kind === "system") {
		reportIgnored("system", pre, stated, slot, report);
		return { kind: "system", slot };
	}
	const kind = slotKindOf(pre, faces.length > 0);
	reportIgnored(kind, pre, stated, slot, report);

	const named = {
		slot,
		family: pre.family,
		fallback: pre.fallback,
		features: body.features ?? null,
		variation: body.variation ?? null,
	};
	const metrics = body.metrics ?? { kind: "auto" as const };
	switch (kind) {
		case "sanitised":
			// A family the trust boundary changed (font-family.ts) loads nothing,
			// so the body's config is ignored too.
			return { kind: "manual", ...named, features: null, variation: null };
		case "reference":
			// A `var()`/`env()` family is a reference, not a name: it is emitted as
			// written, ahead of whatever fallbacks the slot lists.
			return { kind: "reference", ...named };
		case "google":
			return {
				kind: "google",
				...named,
				metrics,
				face: { source: { kind: "google" }, ...googleDescriptors(defaults, slot, report) },
			};
		case "local": {
			const emitted = localFaces(slot, pre.family, faces, report);
			warnDuplicateFaces(slot, emitted, report);
			return { kind: "local", ...named, metrics, faces: emitted };
		}
		case "manual":
			// Manual font stack — no @font-face, just the variable.
			return { kind: "manual", ...named };
	}
}
