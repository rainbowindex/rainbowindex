/**
 * An `@color` value: the kinds a value can be, read in order
 * ({@link parseColorValue}) — a light/dark pair, `light-dark()`, a generative
 * `chroma hue`, or one colour: a keyword, hex, a colour function or `var()`, a
 * stop, a name — and the side model a pair and an alpha are read into. One
 * reader ({@link readColor}) says what is a colour, for a whole value and for
 * each half of a pair alike.
 *
 * A value that names a colour by its bare name — `duo: surface / brand`,
 * `soft: tomato/50` — cannot be written out while the body is read: whether a
 * name is a special colour, the palette's or CSS's own, and whether `brand` is
 * a generative palette with no colour of that bare name, is only known once
 * every `@color` has merged. So such a value is read as its sides
 * ({@link PendingColor}), which the draft theme holds (foundation.ts'
 * `ThemeDraft`) until {@link finishColors}, `@color`'s registry `finish`,
 * writes each one by what a name means as an alias source (`colorNamed`,
 * theme/color/colors.ts). The finished theme holds no pending value.
 */

import { asciiLowercase } from "../chars.js";
import { parseAlphaPercent } from "../css/alpha.js";
import { wholeCall } from "../css/calls.js";
import { COLOR_FUNCTIONS } from "../css/keywords.js";
import { VALUE_TEXT } from "../css/lexer.js";
import { CSS_NAME_RE } from "../css/names.js";
import { readHue, readNumber } from "../css/numbers.js";
import {
	splitTopLevelSpans,
	topLevelCSSWords,
	topLevelIndexOf,
	trimSpan,
} from "../css/top-level.js";
import { trimCSSWhitespace } from "../css/whitespace.js";
import { type Diagnostic, diagnostic, type Span } from "../diagnostics.js";
import { mixColorAlpha } from "../theme/color/color-mix.js";
import { wrapHue } from "../theme/color/color-space.js";
import { HEX_COLOR_RE } from "../theme/color/color-text.js";
import {
	type ColorDefinition,
	colorNamed,
	colorVariable,
	colorVariableName,
	resolveAliasTarget,
} from "../theme/color/colors.js";
import { COLOR_VAR_REF_RE } from "../theme/tokens/token-refs.js";
import { splitColorStop } from "../vocabulary/colors.js";
import { checkAliases } from "./aliases.js";
import type { ReportAbout, ThemeDraft } from "./foundation.js";
import type { BodyReport } from "./report.js";

// ---------------------------------------------------------------------------
// A side of a value
// ---------------------------------------------------------------------------

/**
 * One side of a colour value, read: a palette name, which {@link finishColors}
 * writes once the palette is whole, or CSS text, written as it stands — with
 * the `/alpha` after it, which either is mixed into ({@link mixColorAlpha}).
 */
export type ColorSide = (
	| { readonly kind: "name"; readonly name: string }
	| { readonly kind: "text"; readonly text: string }
) & {
	readonly alpha?: number;
};

/**
 * An `explicit` value or a `pair` as a body reads it: its sides, which
 * {@link finishColors} writes once the palette is whole. Only the draft theme
 * holds one.
 */
export interface PendingColor {
	readonly type: "sides";
	readonly light: ColorSide;
	readonly dark?: ColorSide;
}

/** A `@color` value as a body reads it: written, or still {@link PendingColor}. */
export type DraftColor = ColorDefinition | PendingColor;

/**
 * `theme-700` → `var(--color-theme-700)`, or null when the text is no stop
 * reference: a stop as the class grammar reads one (vocabulary/colors.ts,
 * `splitColorStop`), so `café-450` is a stop of `café` the way `café` is a key,
 * and `grey-0450` is no stop, as `bg-grey-0450` is none: written back as typed,
 * it named a variable the build never declares.
 */
function stopReference(text: string): string | null {
	return splitColorStop(text) === null ? null : colorVariable(text);
}

/**
 * Split a trailing alpha modifier off one side of a color value:
 * `theme-282/52` → base `theme-282`, alpha 52%. The slash must sit at the top
 * level — outside parentheses, brackets and strings, so `oklch(0 0 0 / 0.5)`
 * keeps its native alpha and `url("a/b")` its path — and the part after it
 * must be an alpha as a class name spells one ({@link parseAlphaPercent}) —
 * that is what distinguishes an alpha slash from the ` / ` that separates a
 * light/dark pair.
 */
function splitColorAlpha(side: string): { base: string; alpha?: number } {
	const parts = splitTopLevelSpans(side, "/", VALUE_TEXT);
	if (parts.length < 2) return { base: side };
	// Cut at the last slash: what stands before it is the colour, whole.
	const [after] = parts[parts.length - 1];
	const alpha = parseAlphaPercent(trimCSSWhitespace(side.slice(after)));
	const base = trimCSSWhitespace(side.slice(0, after - 1));
	return base !== "" && alpha !== null ? { base, alpha } : { base: side };
}

/** The CSS color keywords `@color` stores verbatim, by lowercase name. */
const COLOR_KEYWORDS: ReadonlySet<string> = new Set(["transparent", "currentcolor", "inherit"]);

/** Whether a value is one of {@link COLOR_KEYWORDS}, in any case, as CSS reads them. */
function isColorKeyword(value: string): boolean {
	return COLOR_KEYWORDS.has(asciiLowercase(value));
}

/**
 * Whether `text` is one call (css/calls.ts) of a CSS colour function or of
 * `var()`, which may hold one: its name in any case, its `(` straight after
 * it, and nothing after its `)`.
 */
function isColorCall(text: string): boolean {
	const call = wholeCall(text);
	return call !== null && (call.name === "var" || COLOR_FUNCTIONS.has(call.name));
}

/**
 * Read one colour, with its optional `/alpha`: the answer to "is this text
 * a colour", for a whole value and for each half of a pair or of
 * `light-dark()` alike. Null when it is none, which the value reports
 * (RI-1101).
 *
 * A stop shorthand (`theme-700`) is its variable, and the variable alone
 * (`var(--color-brand)`) the name it is the longhand of. A bare name — the same
 * grammar a key is, so `café/50` reads `café` — is a name, which
 * {@link finishColors} writes once the palette is whole, by what a name means
 * as an alias source ({@link colorNamed}). The CSS keywords, hex, a colour
 * function and any other `var()` — the author's own — are text, written as they
 * stand.
 */
function readColor(text: string): ColorSide | null {
	const { base, alpha: percent } = splitColorAlpha(text);
	const alpha = percent === undefined ? {} : { alpha: percent };
	const stop = stopReference(base);
	if (stop !== null) return { kind: "text", text: stop, ...alpha };
	const variable = colorVariableName(base);
	if (variable !== null) return { kind: "name", name: variable, ...alpha };
	if (isColorKeyword(base) || HEX_COLOR_RE.test(base) || isColorCall(base)) {
		return { kind: "text", text: base, ...alpha };
	}
	return CSS_NAME_RE.test(base) ? { kind: "name", name: base, ...alpha } : null;
}

/**
 * Write a side out against the whole palette: its colour, mixed with its alpha.
 * A name is what {@link colorNamed} says — a special colour's value, the
 * palette's variable, or the colour CSS has of that name — and a name that is
 * none stays the reference it is: it may be a variable the author declares in
 * their own CSS. Only whether the palette holds a name is asked of it, so a
 * palette entry still pending answers as a written one would.
 */
function writeSide(side: ColorSide, palette: Readonly<Record<string, DraftColor>>): string {
	const color = side.kind === "text" ? side.text : nameValue(side.name, palette);
	if (side.alpha === undefined) return color;
	// `mixColorAlpha` refuses a CSS-wide keyword, which no alpha can modify
	// (`@color { x: inherit/50 }`); the keyword is then the whole value, as it is
	// without the modifier.
	return mixColorAlpha(color, side.alpha) ?? color;
}

function nameValue(name: string, palette: Readonly<Record<string, DraftColor>>): string {
	const named = colorNamed(palette, name);
	return named === undefined || named.from === "palette" || named.def.type !== "keyword"
		? colorVariable(name)
		: named.def.value;
}

/** A pending value written against the whole palette: `explicit`, or a `pair`. */
function writeSides(
	{ light, dark }: PendingColor,
	palette: Readonly<Record<string, DraftColor>>,
): ColorDefinition {
	return dark === undefined
		? { type: "explicit", value: writeSide(light, palette) }
		: { type: "pair", light: writeSide(light, palette), dark: writeSide(dark, palette) };
}

// ---------------------------------------------------------------------------
// The value
// ---------------------------------------------------------------------------

/**
 * The generative `chroma hue` pair a value is, or null: two words, a CSS
 * number and a `<hue>` (css/numbers.ts).
 */
function generativePair(value: string): { chroma: number; hue: number } | null {
	const words = topLevelCSSWords(value);
	if (words.length !== 2) return null;
	const chroma = readNumber(words[0]);
	const hue = readHue(words[1]);
	return chroma === null || hue === null ? null : { chroma, hue };
}

/** A value's top-level `/`-separated parts, each trimmed, as spans of it. */
function slashParts(value: string): Span[] {
	return splitTopLevelSpans(value, "/", VALUE_TEXT).map((span) => trimSpan(value, span));
}

/** Whether a span holds anything. */
const filled = ([start, end]: Span): boolean => start < end;

/**
 * A light/dark pair's halves among a value's top-level `/`-separated `parts`,
 * or null for a single colour.
 *
 * Two grammars share the character: `theme-282/52` is one colour at 52% alpha,
 * and `theme-200 / theme-800` is a light/dark pair. **What follows the slash is
 * what tells them apart** — an alpha is an alpha, anything else is the dark
 * half.
 *
 * The whitespace around the slash decides nothing, because Oxfmt reflows
 * `theme-282/52` to `theme-282 / 52`. Reading the right-hand side makes the two
 * spellings the same value, which is what lets a formatter touch a theme at all.
 *
 * Per-side alpha still works, because each slash is judged on its own segment:
 * in `theme-282/52 / theme-344/52` the first is followed by `52` and the second
 * by a colour. A pair separator needs something on each side.
 */
function slashPair(value: string, parts: readonly Span[]): readonly [Span, Span] | null {
	for (let i = 1; i < parts.length; i++) {
		if (parseAlphaPercent(value.slice(...parts[i])) !== null) continue;
		const light = trimSpan(value, [parts[0][0], parts[i - 1][1]]);
		const dark = trimSpan(value, [parts[i][0], parts[parts.length - 1][1]]);
		if (filled(light) && filled(dark)) return [light, dark];
	}
	return null;
}

/** The two arguments of a value that is one `light-dark(…)` call (css/calls.ts), each trimmed, or null. */
function lightDarkPair(value: string): readonly [Span, Span] | null {
	const [start, end] = trimSpan(value, [0, value.length]);
	const call = wholeCall(value.slice(start, end));
	if (call?.name !== "light-dark") return null;
	const argStart = start + call.argStart;
	const close = start + call.close;
	const comma = topLevelIndexOf(value.slice(argStart, close), ",");
	if (comma === -1) return null;
	return [
		trimSpan(value, [argStart, argStart + comma]),
		trimSpan(value, [argStart + comma + 1, close]),
	];
}

/**
 * Where the light and the dark half of a colour value stand in `value` as
 * written, or null for a value that is no pair: at a light/dark separator
 * ({@link slashPair}) or as the two arguments of one `light-dark(…)`, each
 * trimmed. The halves {@link parseColorValue} reads, so an editor that paints a
 * box beside each half paints it beside what the build reads.
 */
export function colorHalfSpans(value: string): readonly [light: Span, dark: Span] | null {
	return slashPair(value, slashParts(value)) ?? lightDarkPair(value);
}

/** A generative `chroma hue`, the chroma held to its range and the hue to a turn. */
function generativeColor(
	key: string,
	{ chroma, hue }: { chroma: number; hue: number },
	report: BodyReport,
): ColorDefinition {
	if (chroma < 0 || chroma > 0.4) {
		report.report(
			diagnostic(
				"RI-1102",
				`@color "${key}" chroma "${chroma}" is outside the range 0 to 0.4. The value was clamped. Use a chroma in that range.`,
			),
		);
	}
	return {
		type: "generative",
		chroma: Math.max(0, Math.min(0.4, chroma)),
		hue: wrapHue(hue),
		parabolic: true,
	};
}

/**
 * One colour as a whole value. A CSS keyword alone — transparent, currentColor,
 * inherit, in any case — is stored as "keyword", so the utility resolver can
 * inline it without a var() indirection. A bare name alone is the alias spelling
 * (`accent: brand`), and a name is anything a key can be, so `accent: café`
 * aliases `café`. Anything more — a stop (`theme-700`), an alpha (`brand/50`,
 * which cannot be an alias) — is a colour of its own.
 */
function oneColor(value: string, side: ColorSide): DraftColor {
	if (side.alpha === undefined) {
		if (side.kind === "text" && isColorKeyword(side.text)) return { type: "keyword", value };
		if (side.kind === "name" && side.name === value) return { type: "alias", source: value };
	}
	return { type: "sides", light: side };
}

/**
 * Parse one @color entry value into a ColorDefinition. The value's top-level
 * `/`-separated parts are the lexer's, so a slash inside `oklch(0 0 0 / 0.5)` or
 * `url("a/b")` is the function's or the string's, and whitespace around one
 * carries no meaning. A pair comes first, because its halves are colours of
 * their own, and a value that is a pair is that or nothing. A generative value's
 * options are applied by the caller. Returns null for a value that is none of
 * these, having reported it (RI-1101).
 */
export function parseColorValue(
	key: string,
	rawValue: string,
	report: BodyReport,
): DraftColor | null {
	const parts = slashParts(rawValue);
	// The value as the alias test and the message read it: each part as written,
	// with no whitespace around a slash.
	const value = parts.map((part) => rawValue.slice(...part)).join("/");
	const halves = slashPair(rawValue, parts) ?? lightDarkPair(rawValue);
	if (halves !== null) {
		const light = readColor(rawValue.slice(...halves[0]));
		const dark = readColor(rawValue.slice(...halves[1]));
		if (light !== null && dark !== null) return { type: "sides", light, dark };
	} else {
		const generative = generativePair(value);
		if (generative !== null) return generativeColor(key, generative, report);
		const side = readColor(value);
		if (side !== null) return oneColor(value, side);
	}
	report.report(
		diagnostic(
			"RI-1101",
			`Invalid @color value "${key}: ${value}". Use "chroma hue" such as "0.15 30", a color name or a CSS color function.`,
		),
	);
	return null;
}

// ---------------------------------------------------------------------------
// Once every @color has merged
// ---------------------------------------------------------------------------

/**
 * Every @color alias, once the full color map is assembled: the source color
 * must exist (RI-1105) and the alias chain must not be circular (RI-1107).
 *
 * The chain is walked by `resolveAliasTarget`, the walker the emitter and every
 * reader of a color's variables follow, so a chain this calls circular is one
 * they all give up on. A name missing further down the chain is reported on the
 * entry that holds it, not on every alias in front of it.
 */
function validateColorAliases(palette: Record<string, ColorDefinition>, about: ReportAbout): void {
	checkAliases(
		Object.entries(palette).flatMap(([name, def]) =>
			def.type === "alias" ? [[name, def.source] as const] : [],
		),
		{
			defined: (source) => colorNamed(palette, source) !== undefined,
			circular: (name) => resolveAliasTarget(palette, name).kind === "circular",
			missing: (name, source) =>
				diagnostic(
					"RI-1105",
					`@color alias "${name}: ${source}" names "${source}", which isn't defined. Define the source color, or write a CSS color.`,
				),
			cycle: (name, source) =>
				diagnostic(
					"RI-1107",
					`@color alias "${name}: ${source}" is part of a circular alias chain. Break the cycle.`,
				),
		},
		(name, found) => about("color", name, found),
	);
}

/**
 * `@color`'s registry `finish`: write every pending value with the palette
 * whole, check the aliases, and report a reference the palette cannot answer.
 * The theme then holds no pending value.
 *
 * - **RI-1109**: a reference to a generative palette. It defines
 *   `--color-<name>-<stop>` and nothing else, so `var(--color-brand)` can never
 *   resolve — whether the value named `brand` bare, or the author wrote the
 *   variable in CSS of their own (`oklch(from var(--color-brand) l c h)`),
 *   which is read with the reference grammar ({@link COLOR_VAR_REF_RE}).
 *   Only a defined generative colour is reported: a name this file does not
 *   know may still be a variable the author declares in their own CSS, and
 *   guessing about those would warn about working themes.
 * - A name the palette does not hold is the colour CSS has of that name:
 *   `duo: tomato / darkred` and `soft: tomato/50` write `tomato`, the
 *   single-value form's answer. A `@color` entry of that name wins, and one
 *   declared in a later block is seen, because this runs after the merge.
 *   What the author wrote as CSS is written as it stands.
 */
export function finishColors(theme: Pick<ThemeDraft, "colors">, about: ReportAbout): void {
	const draft = theme.colors;
	const palette: Record<string, ColorDefinition> = {};
	// RI-1109 is said once the aliases are checked, as an entry's own warnings
	// follow the palette-wide ones.
	const unanswered: [name: string, found: Diagnostic][] = [];
	for (const [name, def] of Object.entries(draft)) {
		if (def.type !== "sides") {
			palette[name] = def;
			continue;
		}
		for (const side of def.dark === undefined ? [def.light] : [def.light, def.dark]) {
			const referenced =
				side.kind === "name"
					? [side.name]
					: [...side.text.matchAll(COLOR_VAR_REF_RE)].map((m) => m[1]);
			for (const ref of referenced) {
				if (draft[ref]?.type === "generative") unanswered.push([name, noStop(name, ref)]);
			}
		}
		palette[name] = writeSides(def, draft);
	}
	validateColorAliases(palette, about);
	for (const [name, found] of unanswered) about("color", name, found);
	theme.colors = palette;
}

/**
 * The palette once {@link finishColors} has run, as the finished theme holds it.
 * A value still pending is a resolver that skipped `@color`'s finish, and
 * throws: written out as it stands, it would ship no colour and say nothing.
 */
export function finishedColors(
	colors: Record<string, DraftColor>,
): Record<string, ColorDefinition> {
	if (!isFinished(colors)) {
		throw new Error(
			"@color values were left unwritten: finishColors must run before the theme is read.",
		);
	}
	return colors;
}

function isFinished(colors: Record<string, DraftColor>): colors is Record<string, ColorDefinition> {
	return Object.values(colors).every((def) => def.type !== "sides");
}

function noStop(name: string, palette: string): Diagnostic {
	return diagnostic(
		"RI-1109",
		`@color "${name}" references "${palette}" with no stop. "${palette}" is a generative palette, which defines --color-${palette}-<stop> and no bare --color-${palette}. Name a stop, as in "${palette}-500".`,
	);
}
