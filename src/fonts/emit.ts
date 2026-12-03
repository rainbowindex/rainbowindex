/**
 * Pure `@font-face` emission — no network, no cache, no `node:` anything.
 * What a slot writes into the stylesheet: its `@font-face` and `@import`
 * rules, printed from what fonts/faces.ts says it loads, and its
 * `--font-<slot>` variables. The preload links a page's `<head>` takes are
 * fonts/preload.ts', and which fallback metrics a slot has is
 * fonts/metrics.ts'.
 *
 * `compile/assembly.ts` writes a slot's CSS through this, and
 * `rainbowindex/editor` bundles `assembly.ts` to run in vscode.dev and in the
 * playground, so nothing here may import `node:` — directly, or through the
 * Google client next door (fonts/google/), which reaches `node:crypto` and
 * `node:fs` through its on-disk metadata cache. Everything here is strings in,
 * strings out: the network resolver hands its answers to the theme long before
 * anything in this file runs.
 */

import { escapeCSSString } from "../css/escape.js";
import { CSS_WIDE_KEYWORDS, keyword } from "../css/keywords.js";
import { isIdentifier } from "../css/names.js";
import { printTokenBlock, type TokenDeclaration } from "../css/print.js";
import { weakMemo } from "../memo.js";
import { compareCodeUnits } from "../text.js";
import { slotFaces } from "./faces.js";
import {
	BUILT_IN_FONT_SLOTS,
	type FamilySlot,
	type FontSlot,
	slotVariables,
	systemStack,
	type SystemSlot,
} from "./model.js";

// ---------------------------------------------------------------------------
// A family's stack
// ---------------------------------------------------------------------------

/**
 * The family keywords a stack must spell bare: CSS Fonts' generic families,
 * and WebKit's `-apple-system`, which it parses as a keyword too. Quoted, each
 * becomes the name of a font nobody has installed, and the browser skips it.
 */
const FONT_FAMILY_KEYWORDS: ReadonlySet<string> = new Set([
	"serif",
	"sans-serif",
	"monospace",
	"cursive",
	"fantasy",
	"system-ui",
	"emoji",
	"math",
	"fangsong",
	"ui-serif",
	"ui-sans-serif",
	"ui-monospace",
	"ui-rounded",
	"-apple-system",
]);

/**
 * Words no unquoted family name may be: the CSS-wide keywords, and `default`,
 * which CSS Fonts reserves. Bare, each one is read as the keyword, which a
 * font-family list cannot hold, and the whole declaration is dropped.
 */
const RESERVED_FAMILY_WORDS: ReadonlySet<string> = new Set([...CSS_WIDE_KEYWORDS, "default"]);

const isFamilyKeyword = (family: string): boolean => FONT_FAMILY_KEYWORDS.has(keyword(family));

/**
 * Whether CSS reads a name bare as that name: a sequence of identifiers, none
 * of them reserved (CSS Fonts 4 `<family-name>`). `Times New Roman` is one;
 * `Font 2`, `Font.X` and `inherit` are not. The words are split at each single
 * space and not at runs of whitespace (`cssWords`): CSS reads the identifiers
 * of a bare name joined by one space, so a name that holds two together, or a
 * tab, is a name only a string spells.
 */
const isIdentifierSequence = (family: string): boolean =>
	family
		.split(" ")
		.every((word) => isIdentifier(word) && !RESERVED_FAMILY_WORDS.has(keyword(word)));

const spellFamily = (family: string, bare: boolean): string =>
	bare ? family : `"${escapeCSSString(family)}"`;

/**
 * The tail of a slot's stack: the author's fallbacks, or the slot's system
 * stack when there are none — no token may ship a bare family name that
 * strands users on the browser default when the font is missing. A fallback
 * stays bare when CSS reads it bare — `Georgia`, `sans-serif` — and is quoted
 * otherwise, so `"Font 2"` does not come out as `Font 2` and take the whole
 * declaration with it.
 */
function fallbackTail(slot: FamilySlot): string {
	if (slot.fallback.length === 0) return systemStack(slot.slot);
	return slot.fallback
		.map((f) => spellFamily(f, isFamilyKeyword(f) || isIdentifierSequence(f)))
		.join(", ");
}

/**
 * The value of `--font-<slot>`: the family, the family of its metrics-matched
 * fallback face when one was written, then the {@link fallbackTail}. The model
 * keeps no quotes, so each entry is spelled from its name. The family is quoted
 * unless it is a keyword, as the `@font` grammar writes it.
 */
function fontStack(slot: FamilySlot, fallbackFamily: string | null): string {
	const parts = [spellFamily(slot.family, isFamilyKeyword(slot.family))];
	if (fallbackFamily !== null) parts.push(spellFamily(fallbackFamily, false));
	parts.push(fallbackTail(slot));
	return parts.join(", ");
}

/**
 * The value of `--font-<slot>` for a `reference` slot: the reference verbatim,
 * then the same {@link fallbackTail} every stack ends in. Nothing is quoted or
 * spelled — the family is CSS the author wrote, and quoting it would name a
 * font called `var(--x)`.
 */
function referenceStack(slot: FamilySlot): string {
	return `${slot.family}, ${fallbackTail(slot)}`;
}

// ---------------------------------------------------------------------------
// Full CSS Generation for a Font Slot
// ---------------------------------------------------------------------------

/** What a slot writes into the stylesheet. */
export interface FontOutput {
	/** An `@import` rule per stylesheet the slot loads, which CSS reads only ahead of every other rule. */
	readonly imports: readonly string[];
	/** Each `@font-face` rule the slot writes, printed. */
	readonly fontFaces: readonly string[];
	/** The `--font-<slot>` stack, then the feature and variation settings `@font` gives the slot. */
	readonly variables: readonly TokenDeclaration[];
}

/** The `@import` of a stylesheet at `url`. */
const importRule = (url: string): string => `@import url("${url}");`;

/**
 * Generate all CSS for a single @font slot: what its kind loads
 * ({@link slotFaces}), printed, and the `--font-<slot>` stack every kind ends
 * in, with the feature and variation settings beside it.
 *
 * - `system`: the slot's system stack, and nothing to load.
 * - `reference`: the `var()`/`env()` as it stands, then the fallbacks
 *   ({@link referenceStack}).
 * - `manual`: the family and its fallbacks, and nothing to load.
 * - `google`, `local`: a metrics-adjusted fallback `@font-face` (from the
 *   table, or the author's `metrics:`, or none: fonts/metrics.ts), one
 *   `@import` or `@font-face` per face, then the family, its fallback face and
 *   its fallbacks.
 */
function generateFontCSS(slot: FontSlot): FontOutput {
	const faces = slotFaces(slot);
	let stack: string;
	switch (slot.kind) {
		case "system":
			stack = systemStack(slot.slot);
			break;
		case "reference":
			stack = referenceStack(slot);
			break;
		case "manual":
		case "google":
		case "local":
			stack = fontStack(slot, faces.fallbackFamily);
			break;
	}

	const variables = slotVariables(slot).map(
		({ name, value }): TokenDeclaration => [name, value ?? stack],
	);
	return {
		imports: faces.imports.map(importRule),
		fontFaces: faces.fontFaces.map((descriptors) => printTokenBlock("@font-face", descriptors)),
		variables,
	};
}

// ---------------------------------------------------------------------------
// The font slots' declarations in `:root`
// ---------------------------------------------------------------------------

/**
 * A font slot's output, generated once per slot object. It is a pure function of
 * a slot nothing mutates, and it is read on every render that closes a demand,
 * under each theme a referencing stylesheet's tokens render against.
 */
export const fontOutputOf: (slot: FontSlot) => FontOutput = weakMemo(generateFontCSS);

/**
 * Each built-in slot as `@font` leaves it — a system slot, which the font
 * pipeline writes as its system stack and nothing else — sorted by name, one
 * object each, so {@link fontOutputOf} answers it once.
 */
const UNCONFIGURED_SLOTS: readonly SystemSlot[] = [...BUILT_IN_FONT_SLOTS]
	.sort(compareCodeUnits)
	.map((slot) => Object.freeze({ kind: "system", slot }));

/**
 * The font slots something reads, as the font row of the theme's variables
 * writes them (theme/variables.ts): a slot `@font` configures writes the font
 * pipeline's variables, and a built-in slot it leaves alone holds its system
 * stack, sorted by name.
 */
export function fontDeclarations(
	fonts: readonly FontSlot[],
	used: ReadonlySet<string>,
): TokenDeclaration[] {
	const declarations: TokenDeclaration[] = [];
	const configured = new Set<string>();
	for (const slot of fonts) {
		if (!used.has(slot.slot)) continue;
		declarations.push(...fontOutputOf(slot).variables);
		configured.add(slot.slot);
	}
	for (const slot of UNCONFIGURED_SLOTS) {
		if (!configured.has(slot.slot) && used.has(slot.slot)) {
			declarations.push(...fontOutputOf(slot).variables);
		}
	}
	return declarations;
}
