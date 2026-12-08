/**
 * A `@font` slot's body: its options (`features`, `variation`, `metrics`), its
 * inherited face defaults (`weight`, `style`, `display`, `unicode-range`,
 * `preload`), and its repeatable face entries for local files, `face: url(<src>);`
 * or `face { src: url(<src>); … }` when the face carries overrides of its own.
 * {@link readSlotBody} reads those entries straight into a {@link SlotBody}:
 * slot-body entries in, values out, with what is wrong with an entry said
 * about it on the way. A face's descriptors, its source and the slot's
 * `metrics` are read by the face grammar; this module says what is wrong with
 * an entry that grammar does not take.
 */

import { CSS_WHITESPACE_CLASS, trimCSSWhitespace } from "../css/whitespace.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import {
	faceDeclarationSource,
	faceSource,
	readFaceStyle,
	readFaceWeight,
	readMetrics,
} from "../fonts/face-grammar.js";
import type { FaceDescriptors, FontMetricsConfig } from "../fonts/model.js";
import { type NestedEntrySpec, readNestedEntry } from "./entries/block.js";
import {
	asDeclaration,
	declarationOf,
	flatPolicy,
	keyValueEntries,
	type MalformedPolicy,
	removalRefused,
	wellFormed,
} from "./entries/policy.js";
import {
	type BlockEntry,
	type DeclarationEntry,
	NESTED_ENTRIES,
	nameOf,
	type ScannedEntry,
	scanEntries,
} from "./entries/scan.js";
import { isUnsafeCSSValue } from "./font-family.js";
import {
	aFlag,
	anyValue,
	FLAG_WORDS,
	type Option,
	type OptionMessage,
	type OptionReader,
	type OptionSchema,
	option,
	type UnknownOption,
	readOption,
	readOptions,
	writtenAs,
	writtenKeys,
} from "./options.js";
import { acceptsKey, atEntry, type BodyReport, excerpt } from "./report.js";

/**
 * A declaration that took the next one for part of its value: a line in it
 * starts with `name:`, any name a key can be. A value may wrap —
 * `metrics: "Arial"` and its numbers on the next line are one value — but never
 * onto a declaration of its own.
 */
const RUNS_ON_RE = new RegExp(
	String.raw`\n${CSS_WHITESPACE_CLASS}*${CSS_NAME_CLASS}+${CSS_WHITESPACE_CLASS}*:`,
	"u",
);

/**
 * The entries of a block nested in `@font` — a slot's, or a face's inside one
 * — read as a nested rule: a declaration ends at its `;`, so a value may wrap
 * across lines. A declaration that runs on into the next line's own is
 * reported (RI-1217) and left out.
 */
export function* nestedFontEntries(
	{ block, place }: BlockEntry,
	slot: string,
	report: BodyReport,
): Generator<ScannedEntry, void, undefined> {
	for (const entry of scanEntries(block, NESTED_ENTRIES, place)) {
		const declared = declarationOf(entry);
		if (declared !== null && RUNS_ON_RE.test(declared.value)) {
			report.report(
				diagnostic(
					"RI-1217",
					`@font slot "${slot}" has a "${declared.key}:" declaration that runs on into the next line's own declaration. End each declaration in a slot with a \`;\`. The entry was ignored.`,
				),
			);
			continue;
		}
		yield entry;
	}
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

/**
 * RI-1217 for an option of slot `slot` that was left out: the sentence every
 * such warning is, with what is wrong with it in the middle.
 */
export function optionIgnored(key: string, slot: string, says: string): Diagnostic {
	return diagnostic(
		"RI-1217",
		`@font option "${key}" in slot "${slot}" ${says} The entry was ignored.`,
	);
}

/** What a `weight` names, as every message about one that names none says it. */
export const WEIGHT_WORDS =
	"Write a number, `normal` or `bold`, a range such as `300 900` or a list such as `400, 700`.";

const unknownFontOption: UnknownOption = (key, _value, slot) =>
	diagnostic("RI-1217", `Unknown @font option "${key}" in slot "${slot}". The entry was ignored.`);

const unsafeValueWarning: OptionMessage = (key, _value, slot) =>
	optionIgnored(key, slot, "has a value that can't be emitted safely into CSS.");

/**
 * An option whose value is emitted as written, so one that cannot stay inside
 * its declaration is refused before `read` is asked.
 */
function safe<T>(read: OptionReader<T>, invalid: OptionMessage = unsafeValueWarning): Option<T> {
	return {
		read: (value) => (isUnsafeCSSValue(value) ? undefined : read(value)),
		invalid: (key, value, slot) =>
			(isUnsafeCSSValue(value) ? unsafeValueWarning : invalid)(key, value, slot),
	};
}

/** Any value that stays inside its declaration. */
const safeText = safe(anyValue);

/** A slot's own options, as its body holds them. */
type SlotOptions = Pick<SlotBody, "features" | "variation" | "metrics">;

/** A slot's own options. `features` and `variation` are emitted as written, so they must stay inside their declaration. */
const SLOT_OPTIONS: OptionSchema<SlotOptions> = {
	options: {
		features: safeText,
		variation: safeText,
		metrics: option(readMetrics, (_key, value, slot) =>
			diagnostic(
				"RI-1220",
				`@font slot "${slot}" has an invalid metrics value "${value}". Use \`metrics: none\`, \`metrics: "<local font>"\` or \`metrics: "<local font>" <size-adjust> <ascent> <descent> <line-gap>\` (4 percentages). The entry was ignored.`,
			),
		),
	},
	unknown: unknownFontOption,
	misplaced: {
		// The slot names families; a source belongs to one face of it. Worth its
		// own sentence: the generic "unknown option" leaves someone who wrote
		// `src:` here with nowhere to put it.
		src: (_key, _value, slot) =>
			diagnostic(
				"RI-1217",
				`Unknown @font option "src" in slot "${slot}". A source belongs to a face, not to the slot: write \`face { src: url("/fonts/…"); }\`. The entry was ignored.`,
			),
	},
};

/** The descriptors a face takes, from the slot body as defaults or from its own block. */
const FACE_OPTIONS: OptionSchema<FaceDescriptors> = {
	options: {
		// Read once, here, into the descriptor as written — what the face emits —
		// and the weights it covers (fonts/face-grammar.ts). A call
		// (`--theme(--weight-book inline)`, `var()`) is compiled later, when the
		// face is written, and stands until then.
		weight: safe(readFaceWeight, (key, value, slot) =>
			optionIgnored(key, slot, `has the value "${value}", which names no weight. ${WEIGHT_WORDS}`),
		),
		// Read once, here, into what it names: the keywords, or one descriptor.
		style: safe(readFaceStyle, (key, value, slot) =>
			optionIgnored(
				key,
				slot,
				`has the value "${value}", which names no style. Write \`normal\`, \`italic\`, \`oblique\` with its angles or \`normal italic\` for a Google face that loads both.`,
			),
		),
		display: safeText,
		unicodeRange: writtenAs("unicode-range", safeText),
		preload: safe(aFlag, (key, value, slot) =>
			optionIgnored(key, slot, `has the value "${value}", which it can't take. Use ${FLAG_WORDS}.`),
		),
	},
	unknown: unknownFontOption,
};

// ---------------------------------------------------------------------------
// Slot body
// ---------------------------------------------------------------------------

/** A face as the slot body declares it: its source, and the descriptors its own entries set. */
export interface SlotFace {
	readonly src: string;
	readonly descriptors: Partial<FaceDescriptors>;
}

/**
 * A slot's body, read: the descriptors it sets for every face, the faces it
 * declares, and its own options — each read here, in the order written, so the
 * slot's builder (font-slot-build.ts) reads values and no entry.
 */
export interface SlotBody {
	readonly defaults: Partial<FaceDescriptors>;
	/** Whether the body states a `preload`, read or not: `preload: maybe` states one. */
	readonly preloadStated: boolean;
	readonly faces: readonly SlotFace[];
	readonly features?: string;
	readonly variation?: string;
	readonly metrics?: FontMetricsConfig;
}

/** The body of a slot that has none: a declaration's, `sans: Inter;`. */
export const EMPTY_SLOT_BODY: SlotBody = { defaults: {}, preloadStated: false, faces: [] };

/** The keys a slot body holds as defaults for each of its faces. */
const FACE_DEFAULT_KEYS: ReadonlySet<string> = new Set(writtenKeys(FACE_OPTIONS.options));

/**
 * The slot a face's block reserves: its source, read by the face grammar. One
 * written with a block after it, or one whose block never closes, is what a
 * flat body says of any such entry (RI-1053), and states no source.
 */
function faceSpec(slot: string, report: BodyReport): NestedEntrySpec<"src"> {
	const { blocked, unclosed } = flatPolicy(report);
	return {
		slots: { src: ["src"] },
		malformed: { blocked, unclosed },
		required: {
			slot: "src",
			read: faceSource,
			missing: () =>
				diagnostic(
					"RI-1217",
					`@font slot "${slot}" has a \`face { … }\` block with no \`src:\`. Write \`face { src: url("/fonts/…"); }\`. The entry was ignored.`,
				),
		},
	};
}

/**
 * The face a declaration or a block states, with the descriptors its own
 * entries set, or null, having said why, when it states no source. A face's
 * entries are said of whether or not it has a source; its descriptors are read
 * only for a face that stands.
 */
function readFace(
	entry: BlockEntry | DeclarationEntry,
	slot: string,
	report: BodyReport,
): SlotFace | null {
	if (entry.kind === "block") {
		let own: readonly DeclarationEntry[] = [];
		const face = readNestedEntry(
			nestedFontEntries(entry, slot, report),
			faceSpec(slot, report),
			report,
			(rest) => {
				own = keyValueEntries(rest, report, {
					stray: ({ text }) => ({ say: strayText(slot, text) }),
					removal: ({ key }) => ({ say: removalRefused(`font slot "${slot}" face`, key) }),
					empty: ({ key }) => ({ say: noValue(slot, key) }),
				});
			},
		);
		if (face === null) return null;
		return { src: face.required, descriptors: readOptions(FACE_OPTIONS, own, report, slot) };
	}
	const value = trimCSSWhitespace(entry.value);
	const src = faceDeclarationSource(value);
	if (src !== null) return { src, descriptors: {} };
	report.report(
		diagnostic(
			"RI-1217",
			`@font slot "${slot}" has "face: ${value}", which CSS can't read. Write \`face: url("${value}");\`. The entry was ignored.`,
		),
	);
	return null;
}

/** RI-1217 for text in a slot or a face body that states no key. */
function strayText(slot: string, text: string) {
	return diagnostic(
		"RI-1217",
		`@font slot "${slot}" has a stray value "${excerpt(text)}" with no key. End each entry with a \`;\`. The text was ignored.`,
	);
}

/** RI-1217 for a key with nothing after its colon. */
function noValue(slot: string, key: string) {
	return optionIgnored(key, slot, "has no value.");
}

/** RI-1217 for an option with a `{ … }` block after it: the block goes, and its value stands. */
export function optionBlock(slot: string, key: string): Diagnostic {
	return diagnostic(
		"RI-1217",
		`@font option "${key}" in slot "${slot}" takes no { … } block. The block was ignored.`,
	);
}

/** RI-1217 for an entry whose `{` block never closes. */
function unterminated(slot: string, after: string) {
	return diagnostic(
		"RI-1217",
		`@font slot "${slot}" has an unterminated { block after "${after}". The entry was ignored.`,
	);
}

/** What a slot's body makes of a malformed entry. */
function slotPolicy(slot: string): MalformedPolicy {
	return {
		blocked: (entry) =>
			entry.key === "face"
				? {
						say: diagnostic(
							"RI-1217",
							`@font slot "${slot}" has a face: entry with a { … } block. Write \`face { src: url(<src>); … }\`. The entry was ignored.`,
						),
					}
				: { say: optionBlock(slot, entry.key), read: asDeclaration(entry) },
		stray: ({ text }) => ({ say: strayText(slot, text) }),
		unclosed: (entry) => ({ say: unterminated(slot, entry.key || entry.value) }),
		unclosedText: (entry) => ({ say: unterminated(slot, entry.text) }),
		empty: (entry) =>
			entry.key === "face"
				? {
						say: diagnostic(
							"RI-1217",
							`@font slot "${slot}" has a face: entry with no source. Write \`face: url("/fonts/…");\`, or \`face { src: url("/fonts/…"); … }\` for a face with options. The entry was ignored.`,
						),
					}
				: { say: noValue(slot, entry.key) },
		// A slot is redefined whole, never edited, so there is nothing in it a
		// removal could take out: reported, so that `weight: initial` does not
		// read like a working declaration.
		removal: ({ key }) => ({ say: removalRefused(`font slot "${slot}"`, key) }),
	};
}

/** Read a slot's body entries into the slot they describe. */
export function readSlotBody(
	entries: Iterable<ScannedEntry>,
	slot: string,
	report: BodyReport,
): SlotBody {
	const defaults: Partial<FaceDescriptors> = {};
	let preloadStated = false;
	const faces: SlotFace[] = [];
	const options: SlotOptions = {};
	for (const entry of wellFormed(entries, slotPolicy(slot), report)) {
		const about = atEntry(report, entry.at);
		if (nameOf(entry) === "face") {
			// An option no face takes is the author's to hear about whatever
			// later drops the face, so a face is read here, with the rest.
			const face = readFace(entry, slot, about);
			if (face !== null) faces.push(face);
		} else if (entry.kind === "block") {
			// A colon-less entry other than a face is text with no key.
			about.report(strayText(slot, entry.written));
		} else if (acceptsKey(about, entry.key)) {
			if (FACE_DEFAULT_KEYS.has(entry.key)) {
				if (entry.key === "preload") preloadStated = true;
				readOption(FACE_OPTIONS, entry, defaults, report, slot);
			} else {
				readOption(SLOT_OPTIONS, entry, options, report, slot);
			}
		}
	}
	return { defaults, preloadStated, faces, ...options };
}
