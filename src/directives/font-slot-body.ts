/**
 * A `@font` slot's body: its options (`features`, `variation`, `metrics`), its
 * inherited face defaults (`weight`, `style`, `display`, `unicode-range`,
 * `preload`), and its repeatable face entries for local files, `face: url(<src>);`
 * or `face { src: url(<src>); … }` when the face carries overrides of its own.
 * {@link readSlotBody} reads those entries straight into a {@link SlotBody},
 * which font-slot-build.ts turns into the slot. A face's descriptors and its
 * source are read by the face grammar (fonts/face-grammar.ts); this module
 * says what is wrong with an entry that grammar does not take.
 */

import {
	CC_QUOTE_DOUBLE,
	CC_QUOTE_SINGLE,
	CSS_WHITESPACE_CLASS,
	trimCSSWhitespace,
} from "../chars.js";
import { unescapeString, unquote } from "../css/escape.js";
import { keyword } from "../css/keywords.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { readNumber } from "../css/numbers.js";
import { topLevelCSSWords } from "../css/top-level.js";
import { diagnostic } from "../diagnostics.js";
import {
	faceDeclarationSource,
	faceSource,
	readFaceStyle,
	readFaceWeight,
} from "../fonts/face-grammar.js";
import type { FaceDescriptors, FaceStyle, FaceWeight, FontMetricsConfig } from "../fonts/model.js";
import { type EntryBlockSpec, readEntryBlock } from "./entries/block.js";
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

/** A face as the slot body declares it: its source, and its own entries. */
interface FaceDecl {
	src: string;
	entries: DeclarationEntry[];
}

// ---------------------------------------------------------------------------
// metrics: value — `none` | `"<local font>"` | `["<local font>"] N N N N`
// ---------------------------------------------------------------------------

const isQuote = (code: number): boolean => code === CC_QUOTE_DOUBLE || code === CC_QUOTE_SINGLE;

/** A word of a fallback's name: a string's contents with its escapes resolved, any other word without its quotes. */
function nameWord(word: string): string {
	if (!isQuote(word.charCodeAt(0))) return unquote(word);
	const closed = word.length > 1 && word.charCodeAt(word.length - 1) === word.charCodeAt(0);
	return unescapeString(word.slice(1, closed ? -1 : undefined));
}

/** A `metrics` value as one arm of the config, or undefined when it is not one. */
function parseMetricsValue(value: string): FontMetricsConfig | undefined {
	if (keyword(value) === "none") return { kind: "none" };
	const familyParts: string[] = [];
	const nums: number[] = [];
	// The value's top-level words (css/top-level.ts): a string is one, quotes
	// included, with whatever touches it.
	for (const word of topLevelCSSWords(value)) {
		const n = readNumber(word);
		if (n === null) {
			if (nums.length > 0) return undefined;
			familyParts.push(nameWord(word));
		} else {
			nums.push(n);
		}
	}
	const fallbackName = trimCSSWhitespace(familyParts.join(" "));
	if ((nums.length !== 0 && nums.length !== 4) || (familyParts.length > 0 && fallbackName === "")) {
		return undefined;
	}
	const fallback = fallbackName ? { fallback: fallbackName } : {};
	if (nums.length === 4) {
		const [sizeAdjust, ascent, descent, lineGap] = nums;
		return { kind: "manual", ...fallback, sizeAdjust, ascent, descent, lineGap };
	}
	return { kind: "auto", ...fallback };
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

const unknownFontOption: OptionMessage = (key, _value, slot) =>
	diagnostic("RI-1217", `Unknown @font option "${key}" in slot "${slot}". The entry was ignored.`);

const unsafeValueWarning: OptionMessage = (key, _value, slot) =>
	diagnostic(
		"RI-1217",
		`@font option "${key}" in slot "${slot}" has a value that can't be emitted safely into CSS. The entry was ignored.`,
	);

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

/** A slot's own options. `features` and `variation` are emitted as written, so they must stay inside their declaration. */
const SLOT_OPTIONS: OptionSchema<{
	features?: string;
	variation?: string;
	metrics?: FontMetricsConfig;
}> = {
	options: {
		features: safeText,
		variation: safeText,
		metrics: option(parseMetricsValue, (_key, value, slot) =>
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
interface FaceOptions {
	weight?: FaceWeight;
	style?: FaceStyle;
	display?: string;
	unicodeRange?: string;
	preload?: boolean;
}

const FACE_OPTIONS: OptionSchema<FaceOptions> = {
	options: {
		// Read once, here, into the descriptor as written — what the face emits —
		// and the weights it covers (fonts/face-grammar.ts). A call
		// (`--theme(--weight-book inline)`, `var()`) is compiled later, when the
		// face is written, and stands until then.
		weight: safe(
			(value) => readFaceWeight(value) ?? undefined,
			(_key, value, slot) =>
				diagnostic(
					"RI-1217",
					`@font option "weight" in slot "${slot}" has the value "${value}", which names no weight. Write a number, \`normal\` or \`bold\`, a range such as \`300 900\` or a list such as \`400, 700\`. The entry was ignored.`,
				),
		),
		// Read once, here, into what it names: the keywords, or one descriptor.
		style: safe(
			(value) => readFaceStyle(value) ?? undefined,
			(_key, value, slot) =>
				diagnostic(
					"RI-1217",
					`@font option "style" in slot "${slot}" has the value "${value}", which names no style. Write \`normal\`, \`italic\`, \`oblique\` with its angles or \`normal italic\` for a Google face that loads both. The entry was ignored.`,
				),
		),
		display: safeText,
		unicodeRange: writtenAs("unicode-range", safeText),
		preload: safe(aFlag, (key, value, slot) =>
			diagnostic(
				"RI-1217",
				`@font option "${key}" in slot "${slot}" has the value "${value}", which it can't take. Use ${FLAG_WORDS}. The entry was ignored.`,
			),
		),
	},
	unknown: unknownFontOption,
};

/** Read face options into the descriptors they set. */
function readFaceOptions(
	entries: readonly DeclarationEntry[],
	slot: string,
	report: BodyReport,
): Partial<FaceDescriptors> {
	return readOptions(FACE_OPTIONS, entries, report, slot);
}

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
	/** The face descriptors the body states, read or not: `preload: maybe` states a preload. */
	readonly stated: ReadonlySet<string>;
	readonly faces: readonly SlotFace[];
	readonly features?: string;
	readonly variation?: string;
	readonly metrics?: FontMetricsConfig;
}

/** The body of a slot that has none: a declaration's, `sans: Inter;`. */
export const EMPTY_SLOT_BODY: SlotBody = { defaults: {}, stated: new Set(), faces: [] };

/** The keys a slot body holds as defaults for each of its faces. */
const FACE_DEFAULT_KEYS: ReadonlySet<string> = new Set(writtenKeys(FACE_OPTIONS.options));

/**
 * A slot is redefined whole, never edited, so there is nothing in it or in one
 * of its faces a removal could take out — and the resolver, which reports a
 * removal at the top of the `@font` body, never sees one nested in a slot.
 */
const slotRemoval = (slot: string, key: string, inFace = false) =>
	removalRefused(`font slot "${slot}"${inFace ? " face" : ""}`, key);

/**
 * The slot a face's block reserves: its source. One written with a block after
 * it, or one whose block never closes, is what a flat body says of any such
 * entry (RI-1053), and states no source.
 */
function faceSpec(report: BodyReport): EntryBlockSpec<"src"> {
	const { blocked, unclosed } = flatPolicy(report);
	return { slots: { src: ["src"] }, malformed: { blocked, unclosed } };
}

/** The face a declaration or a block states, or null, having said why, when it states none. */
function readFace(
	entry: BlockEntry | DeclarationEntry,
	slot: string,
	report: BodyReport,
): FaceDecl | null {
	if (entry.kind === "block") {
		const block = readEntryBlock(nestedFontEntries(entry, slot, report), faceSpec(report), report);
		const own = keyValueEntries(block.rest, report, {
			stray: ({ text }) => ({ say: strayText(slot, text) }),
			removal: ({ key }) => ({ say: slotRemoval(slot, key, true) }),
			empty: ({ key }) => ({ say: noValue(slot, key) }),
		});
		const src = block.slots.src === undefined ? "" : faceSource(block.slots.src);
		if (src !== "") return { src, entries: own };
		report.report(
			diagnostic(
				"RI-1217",
				`@font slot "${slot}" has a \`face { … }\` block with no \`src:\`. Write \`face { src: url("/fonts/…"); }\`. The entry was ignored.`,
			),
		);
		return null;
	}
	const value = trimCSSWhitespace(entry.value);
	const src = faceDeclarationSource(value);
	if (src !== null) return { src, entries: [] };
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
	return diagnostic(
		"RI-1217",
		`@font option "${key}" in slot "${slot}" has no value. The entry was ignored.`,
	);
}

/** RI-1217 for an option with a `{ … }` block after it: the block goes, and its value stands. */
function optionBlock(slot: string, key: string) {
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
		// A removal is neither an option's value nor a token: reported, so that
		// `weight: initial` does not read like a working declaration.
		removal: ({ key }) => ({ say: slotRemoval(slot, key) }),
	};
}

/** Read a slot's body entries into the slot they describe. */
export function readSlotBody(
	entries: Iterable<ScannedEntry>,
	slot: string,
	report: BodyReport,
): SlotBody {
	const defaults: Partial<FaceDescriptors> = {};
	const stated = new Set<string>();
	const faces: SlotFace[] = [];
	const options: { features?: string; variation?: string; metrics?: FontMetricsConfig } = {};
	for (const entry of wellFormed(entries, slotPolicy(slot), report)) {
		const about = atEntry(report, entry.at);
		if (nameOf(entry) === "face") {
			const face = readFace(entry, slot, about);
			// An option no face takes is the author's to hear about whatever
			// later drops the face, so it is read here, with the rest.
			if (face !== null) {
				faces.push({ src: face.src, descriptors: readFaceOptions(face.entries, slot, report) });
			}
		} else if (entry.kind === "block") {
			// A colon-less entry other than a face is text with no key.
			about.report(strayText(slot, entry.written));
		} else if (acceptsKey(about, entry.key)) {
			if (FACE_DEFAULT_KEYS.has(entry.key)) {
				stated.add(entry.key);
				readOption(FACE_OPTIONS, entry, defaults, report, slot);
			} else {
				readOption(SLOT_OPTIONS, entry, options, report, slot);
			}
		}
	}
	return { defaults, stated, faces, ...options };
}

/**
 * The slots a `@font` slot's block reserves: its family and where it loads
 * from. One written with a `{ … }` block after it keeps its value, and the
 * block is said of; one whose block never closes is read as it stands.
 */
export function slotSpec(slot: string): EntryBlockSpec<"family" | "from"> {
	return {
		slots: { family: ["family"], from: ["from"] },
		malformed: {
			blocked: (entry) => ({ say: optionBlock(slot, entry.key), read: asDeclaration(entry) }),
		},
	};
}
