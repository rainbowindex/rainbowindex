/**
 * Font model — the types of font slots and faces, and the readings of them
 * every layer shares. The grammar a face's descriptors are read from text with
 * is fonts/face-grammar.ts'.
 *
 * Pure, with no dependency on the Google fetch/cache machinery (fonts/google/,
 * which uses node:crypto and node:fs) or on the emission (fonts/emit.ts). Kept
 * in a leaf module so directive parsing — and through it the
 * `rainbowindex/editor` entry and browser bundles — can build font slots
 * without a Node-only import edge. Each layer is imported by name, so what a
 * module pulls in is what it names.
 */

/** Characters allowed in a font family name — the trust boundary shared by
 *  the @font directive parser (directives/font-family.ts, font-slot-build.ts) and
 *  the Google metadata reader (google/client.ts). Provider-agnostic
 *  CSS-injection defense; lives in this pure leaf so directive parsing never
 *  imports the Google fetch. */
export const SAFE_FONT_FAMILY_CHARS = "a-zA-Z0-9 ._-";
export const SAFE_FONT_FAMILY_RE = new RegExp(`^[${SAFE_FONT_FAMILY_CHARS}]+$`);

/**
 * The slots every theme has, whether `@font` names them or not: each is a
 * `font-<slot>` class, and a `--font-<slot>` that holds the system stack
 * ({@link SYSTEM_STACKS}) until `@font` gives it a family. Every
 * reader that asks whether a slot is built in, or lists a theme's slots, reads
 * this list.
 */
export const BUILT_IN_FONT_SLOTS = ["sans", "serif", "mono"] as const;

export type BuiltInFontSlot = (typeof BUILT_IN_FONT_SLOTS)[number];

/** The stack each built-in slot holds until `@font` gives it a family. */
export const SYSTEM_STACKS: Readonly<Record<BuiltInFontSlot, string>> = Object.freeze({
	sans: 'ui-sans-serif, system-ui, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
	serif:
		'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
	mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"',
});

/** The system stack a slot falls back on: a built-in slot's own, and the sans stack for any other. */
export function systemStack(slot: string): string {
	return isBuiltInFontSlot(slot) ? SYSTEM_STACKS[slot] : SYSTEM_STACKS.sans;
}

/** Whether `slot` is one of the {@link BUILT_IN_FONT_SLOTS}. */
export function isBuiltInFontSlot(slot: string): slot is BuiltInFontSlot {
	return (BUILT_IN_FONT_SLOTS as readonly string[]).includes(slot);
}

/** A theme's font slots, once each: the built-ins, then each one `@font` declares. */
export function fontSlotNames(fonts: readonly FontSlot[]): string[] {
	return [...new Set([...BUILT_IN_FONT_SLOTS, ...fonts.map((font) => font.slot)])];
}

/** What a slot's two settings variables add after its stack's name. */
const FONT_FEATURES_SUFFIX = "--features";
const FONT_VARIATIONS_SUFFIX = "--variations";

/** What a reference to one of a slot's variables may add after its name. */
export const FONT_SETTINGS_SUFFIXES: readonly string[] = [
	FONT_FEATURES_SUFFIX,
	FONT_VARIATIONS_SUFFIX,
];

/**
 * The variables a slot writes: its stack, and the feature and variation
 * settings `font-<slot>` applies where `@font` gives the slot some.
 */
function fontSlotVariables(slot: string): {
	readonly family: string;
	readonly features: string;
	readonly variations: string;
} {
	return {
		family: `--font-${slot}`,
		features: `--font-${slot}${FONT_FEATURES_SUFFIX}`,
		variations: `--font-${slot}${FONT_VARIATIONS_SUFFIX}`,
	};
}

/** One variable a slot writes: which of its {@link fontSlotVariables} it is, and what it holds. */
export interface SlotVariable {
	readonly role: "family" | "features" | "variations";
	readonly name: string;
	/**
	 * The settings `@font` gives the slot; null for the family, whose stack the
	 * font pipeline builds (`generateFontCSS`, fonts/emit.ts).
	 */
	readonly value: string | null;
}

/**
 * The variables `slot` writes, the one rule the font pipeline that writes them
 * (fonts/emit.ts) and the `--theme()` table that answers for them
 * (theme/variables.ts) both follow: the stack, then
 * the feature and the variation settings where `@font` gives the slot some. A
 * system slot, and a built-in slot `@font` leaves alone (`{ kind: "system",
 * slot }`), holds its stack and nothing else.
 */
export function slotVariables(slot: FontSlot): SlotVariable[] {
	const names = fontSlotVariables(slot.slot);
	const variables: SlotVariable[] = [{ role: "family", name: names.family, value: null }];
	if (slot.kind === "system") return variables;
	if (slot.features) {
		variables.push({ role: "features", name: names.features, value: slot.features });
	}
	if (slot.variation) {
		variables.push({ role: "variations", name: names.variations, value: slot.variation });
	}
	return variables;
}

/**
 * A `@font` slot, by what loads its family — the one thing every reader keys
 * on, and the one the `@font` parser decides (directives/font-slot-build.ts), which
 * builds each arm and nothing else does:
 *
 * - `system`: the slot's system stack ({@link SYSTEM_STACKS}), with
 *   nothing to load and nothing named.
 * - `manual`: a family and its fallbacks, which the OS loads.
 * - `reference`: a family read from a `var()`/`env()` rather than named, so
 *   there is nothing to load and nothing to quote — the slot writes the
 *   reference into `--font-<slot>` verbatim and lets whoever declared the
 *   variable own the file.
 * - `google`: Google's stylesheet for the family, through its one face.
 * - `local`: one `@font-face` per file the slot declares.
 *
 * Only the two that load a font carry faces and `metrics`: a weight or a
 * fallback face is a fact about a loaded file, so neither can be stored on a
 * stack (RI-1220 says so where `@font` writes one there).
 */
export type FontSlot = SystemSlot | StackSlot | GoogleSlot | LocalSlot;

/** A slot that holds its system stack. */
export interface SystemSlot {
	readonly kind: "system";
	/** Target slot: one of {@link BUILT_IN_FONT_SLOTS}, or custom like "display". */
	readonly slot: string;
}

/**
 * What every slot that names a family holds beside its kind. A slot is built
 * once, where `@font` is read, and never changed after: the font output is
 * memoised by the slot object (fonts/emit.ts' `fontOutputOf`).
 */
export interface FamilySlot {
	/** Target slot: one of {@link BUILT_IN_FONT_SLOTS}, or custom like "display". */
	readonly slot: string;
	/** Font family name — shared by every face in the slot; a reference's `var()`/`env()`. */
	readonly family: string;
	/** Fallback font stack. */
	readonly fallback: readonly string[];
	/** Font feature settings — applied via the font-<slot> utility. */
	readonly features: string | null;
	/** Font variation settings — applied via the font-<slot> utility. */
	readonly variation: string | null;
}

/** A family the OS loads (`manual`), or one a variable names (`reference`). */
export interface StackSlot extends FamilySlot {
	readonly kind: "manual" | "reference";
}

/** A family Google's stylesheet loads, through the slot's one face. */
export interface GoogleSlot extends FamilySlot {
	readonly kind: "google";
	/** How the CLS-fallback face is built, from the `metrics:` key — `auto`
	 *  for a slot that says nothing. */
	readonly metrics: FontMetricsConfig;
	readonly face: GoogleFace;
}

/** A family loaded from the files the slot declares, one `@font-face` each. */
export interface LocalSlot extends FamilySlot {
	readonly kind: "local";
	/** As on {@link GoogleSlot}. */
	readonly metrics: FontMetricsConfig;
	/** The faces that can be written; one whose source was refused is not here (RI-1201). */
	readonly faces: readonly FileFace[];
}

/** A slot that loads a font of its own, and so has faces. */
export type LoadedSlot = GoogleSlot | LocalSlot;

/** Whether a slot loads a font of its own — the two kinds with faces. */
export function loadsFont(slot: FontSlot): slot is LoadedSlot {
	return slot.kind === "google" || slot.kind === "local";
}

/** One run of weights a face covers, `min` to `max`; a single weight is a run of one. */
export interface WeightSpan {
	readonly min: number;
	readonly max: number;
}

/**
 * A face's `weight`, read once where `@font` is (fonts/face-grammar.ts'
 * `readFaceWeight`): the descriptor as written, and the weights it covers.
 * Every reader reads one or the other — the weight check (RI-1504,
 * fonts/weights.ts) and its message, the Google URL and RI-1214 the spans, a
 * file's `@font-face` the text — so none reads the grammar again.
 */
export interface FaceWeight {
	/** As written; the `@font-face` descriptor, and what a message quotes. */
	readonly text: string;
	/**
	 * The weights it covers. None for a weight that holds a call
	 * (`--theme(--weight-book inline)`, `400 var(--w)`), which a file face's
	 * `@font-face` compiles and which covers no weight the check can read. The
	 * parser refuses a call on a Google face, whose weight goes into a URL.
	 */
	readonly spans: readonly WeightSpan[];
}

/**
 * A weight that covers at least one span: what a Google face's URL can write
 * (`wght@…`), so a {@link GoogleFace} holds no other.
 */
export interface SpannedWeight extends FaceWeight {
	readonly spans: readonly [WeightSpan, ...WeightSpan[]];
}

/** Whether a weight covers a span the check can read: a {@link SpannedWeight}. */
export function isSpanned(weight: FaceWeight): weight is SpannedWeight {
	return weight.spans.length > 0;
}

/**
 * The weight of `spans`, built from the numbers rather than read from text, and
 * written as a descriptor writes them: `100 900` for a range, `400,700` for a
 * list.
 */
export function weightOf(...spans: [WeightSpan, ...WeightSpan[]]): SpannedWeight {
	const text = spans.map(({ min, max }) => (min === max ? `${min}` : `${min} ${max}`)).join(",");
	return { text, spans };
}

/** The style keywords a face may name together: `normal italic` asks a Google face for both. */
export type StyleKeyword = "normal" | "italic";

/**
 * A face's `style`, read once where `@font` is (fonts/face-grammar.ts'
 * `readFaceStyle`).
 *
 * - `keywords`: `normal`, `italic`, or both, in the order written. A Google
 *   face asks the URL's `ital` axis for italics when they are named; a file's
 *   `@font-face` holds one style, so a local face naming two is told so
 *   (RI-1203) and keeps the first.
 * - `descriptor`: one descriptor CSS reads whole, written as it stands —
 *   `oblique` and its angles, `auto`, or a call compiled when the face is
 *   written. It asks for no italics.
 */
export type FaceStyle =
	| { readonly kind: "keywords"; readonly words: readonly StyleKeyword[] }
	| { readonly kind: "descriptor"; readonly text: string };

/** A style naming `words`: {@link FaceStyle}'s `keywords` arm. */
export function keywordStyle(...words: StyleKeyword[]): FaceStyle {
	return { kind: "keywords", words };
}

/** The style as a descriptor writes it: the keywords joined by a space, or the descriptor as it stands. */
export function faceStyleText(style: FaceStyle): string {
	return style.kind === "keywords" ? style.words.join(" ") : style.text;
}

/** Whether a style asks for italics: the Google URL's `ital` axis. */
export function asksForItalics(style: FaceStyle): boolean {
	return style.kind === "keywords" && style.words.includes("italic");
}

/** The descriptors every face takes, from its slot's defaults or its own block. */
export interface FaceDescriptors {
	/**
	 * The weight the face asks for. Unset means the source's default, which is
	 * filled where the weight is read ({@link faceWeight}); Google metadata
	 * narrows an unset one to what the family ships, and never one the author
	 * wrote.
	 */
	readonly weight?: FaceWeight;
	/** The style the face asks for; unset means the source's default ({@link faceStyle}). */
	readonly style?: FaceStyle;
	/** font-display strategy. */
	readonly display: string;
	/** Optional unicode-range descriptor emitted into the @font-face (local subsetting). */
	readonly unicodeRange?: string;
	/** Whether to emit a preload link for this face's font file. */
	readonly preload?: boolean;
}

/**
 * The face of a {@link GoogleSlot}: Google's stylesheet for the family. Its
 * weight goes into the stylesheet's URL, so it covers a span by type: one that
 * holds a call is refused where `@font` is read (RI-1217).
 */
export interface GoogleFace extends Omit<FaceDescriptors, "weight"> {
	readonly source: { readonly kind: "google" };
	readonly weight?: SpannedWeight;
}

/** A face of a {@link LocalSlot}: a font file, at a path or a URL. */
export interface FileFace extends FaceDescriptors {
	readonly source: { readonly kind: "file"; readonly url: string };
}

/** A face, by where its font comes from. */
export type FontFace = GoogleFace | FileFace;

/**
 * Parsed `metrics:` value — what the CLS-fallback `@font-face` is built from.
 *
 * - `auto`: the numbers come from the built-in metrics table, matched against
 *   the slot's first known fallback, or against `fallback` when the author
 *   named one (`metrics: "Segoe UI"`). The default.
 * - `manual`: the four percentages as the author wrote them
 *   (`metrics: "Arial" 107.64 90.49 22.48 0`); `fallback` names the local
 *   font they describe, the slot's first fallback when it is left out.
 * - `none`: `metrics: none` — no fallback face at all.
 *
 * A union rather than optional numbers: the parser's arity rule (four
 * percentages or none) is the type, so the emitter reads the numbers without
 * asserting they are there.
 */
export type FontMetricsConfig =
	| { readonly kind: "auto"; readonly fallback?: string }
	| {
			readonly kind: "manual";
			readonly fallback?: string;
			readonly sizeAdjust: number;
			readonly ascent: number;
			readonly descent: number;
			readonly lineGap: number;
	  }
	| { readonly kind: "none" };

export interface FontMetrics {
	fallback: string;
	sizeAdjust: number;
	ascent: number;
	descent: number;
	lineGap: number;
}

/**
 * One family's row of the metrics table (metrics-data.generated.ts), in font units,
 * from @capsizecss/metrics: what a CLS fallback is sized from.
 */
export type FontMetricsRow = readonly [
	ascent: number,
	descent: number,
	lineGap: number,
	unitsPerEm: number,
	xWidthAvg: number,
	category: string,
];

// ---------------------------------------------------------------------------
// A face's defaults
// ---------------------------------------------------------------------------

/** Google faces default to the full variable-weight range and both italic/normal
 *  styles so a face without an explicit weight/style still yields a useful
 *  variable-font URL. refreshFontWeightDefaults() narrows these once Google
 *  metadata reveals a smaller weight axis or no italic axis. */
export const GOOGLE_DEFAULT_WEIGHT = weightOf({ min: 100, max: 900 });
export const GOOGLE_DEFAULT_STYLE = keywordStyle("normal", "italic");
const FILE_DEFAULT_WEIGHT = weightOf({ min: 400, max: 400 });
const FILE_DEFAULT_STYLE = keywordStyle("normal");

/** The weight a face asks for: its own, or its source's default. */
export function faceWeight(face: FontFace): FaceWeight {
	return (
		face.weight ?? (face.source.kind === "google" ? GOOGLE_DEFAULT_WEIGHT : FILE_DEFAULT_WEIGHT)
	);
}

/** The style a face asks for: its own, or its source's default. */
export function faceStyle(face: FontFace): FaceStyle {
	return face.style ?? (face.source.kind === "google" ? GOOGLE_DEFAULT_STYLE : FILE_DEFAULT_STYLE);
}

/** The slot named `slot` among `fonts`, or `undefined` — the one lookup every reader of a slot shares. */
export function fontSlot(fonts: readonly FontSlot[], slot: string): FontSlot | undefined {
	return fonts.find((font) => font.slot === slot);
}
