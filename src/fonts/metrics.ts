/**
 * Automatic CLS-fallback metrics — the fontaine/capsize approach.
 *
 * A metrics-adjusted local fallback @font-face eliminates layout shift when a
 * web font swaps in. The override percentages are pure arithmetic over the web
 * font's and the fallback font's metric tables, so users never enter them by
 * hand: any @font slot whose family appears in the built-in table (see
 * metrics-data.generated.ts) gets a fallback face automatically; `metrics: none` opts
 * out and `metrics: "<family>" [numbers]` overrides the fallback choice or the
 * computed values.
 *
 * Pure data + arithmetic — safe for browser/editor bundles.
 */

import { FONT_METRICS_TABLE } from "./metrics-data.generated.js";
import type { FontMetrics, FontMetricsRow, LoadedSlot } from "./model.js";
import { asciiLowercase } from "../chars.js";
import { trimCSSWhitespace } from "../css/whitespace.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { roundTo } from "../text.js";

/** The local font a fallback face renders in when nothing names one: in every OS, and in the table. */
const DEFAULT_LOCAL_FALLBACK = "Arial";

/** Default local fallback per capsize font category. */
const CATEGORY_FALLBACK: Readonly<Record<string, string>> = {
	"sans-serif": "Arial",
	serif: "Times New Roman",
	monospace: "Courier New",
};

/**
 * Look up a family's metrics row, its name compared as CSS compares a
 * family's: ASCII case-insensitively.
 *
 * Own keys only: the name is the author's text, and the table is an object
 * literal, so `constructor` or `__proto__` would otherwise read an inherited
 * member and hand the arithmetic a function.
 */
function lookupFontMetrics(family: string): FontMetricsRow | undefined {
	const key = asciiLowercase(trimCSSWhitespace(family));
	return Object.hasOwn(FONT_METRICS_TABLE, key) ? FONT_METRICS_TABLE[key] : undefined;
}

/**
 * Compute the metrics-adjusted overrides for rendering `fallbackName` in the
 * web font's place (the fontaine formula): size-adjust matches average glyph
 * width, and the vertical overrides are the web font's normalized metrics
 * divided by that adjustment.
 */
function computeFallbackMetrics(
	fallbackName: string,
	font: FontMetricsRow,
	fallbackFont: FontMetricsRow,
): FontMetrics {
	const [ascent, descent, lineGap, unitsPerEm, xWidthAvg] = font;
	const [, , , fbUnitsPerEm, fbXWidthAvg] = fallbackFont;
	const sizeAdjust = xWidthAvg / unitsPerEm / (fbXWidthAvg / fbUnitsPerEm);
	// Each a percentage to 4 decimals, which is precision enough for an override.
	return {
		fallback: fallbackName,
		sizeAdjust: roundTo(sizeAdjust * 100, 4),
		ascent: roundTo((ascent / unitsPerEm / sizeAdjust) * 100, 4),
		descent: roundTo((Math.abs(descent) / unitsPerEm / sizeAdjust) * 100, 4),
		lineGap: roundTo((lineGap / unitsPerEm / sizeAdjust) * 100, 4),
	};
}

/**
 * Resolve automatic metrics for a slot family.
 *
 * Fallback font choice: `explicitFallback` if given, else the first entry of
 * the slot's fallback stack that has metrics, else the category default for
 * the web font, else {@link DEFAULT_LOCAL_FALLBACK}. When the table cannot
 * answer, `name` is what it lacks — the family, or the fallback it was
 * asked to match — and the caller decides whether that warrants a warning.
 */
function resolveAutoMetrics(
	family: string,
	fallbackStack: readonly string[],
	explicitFallback?: string,
):
	| { readonly kind: "found"; readonly metrics: FontMetrics }
	| { readonly kind: "missing"; readonly name: string } {
	const font = lookupFontMetrics(family);
	if (!font) return { kind: "missing", name: family };
	const fallbackName =
		explicitFallback ??
		fallbackStack.find((f) => lookupFontMetrics(f)) ??
		CATEGORY_FALLBACK[font[5]] ??
		DEFAULT_LOCAL_FALLBACK;
	const fallbackFont = lookupFontMetrics(fallbackName);
	if (!fallbackFont) return { kind: "missing", name: fallbackName };
	return { kind: "found", metrics: computeFallbackMetrics(fallbackName, font, fallbackFont) };
}

/**
 * The CLS-fallback metrics a loaded slot's fallback face is sized by, by the
 * arm of its `metrics:` config: the numbers, or none. `missing` is an `auto`
 * the author named the font to match against (`metrics: "Segoe UI"`) and the
 * table cannot answer: no face either, and what the stage that writes the slot
 * says ({@link missingMetrics}). An `auto` the table cannot answer unasked is
 * none, and nothing to say.
 */
export type SlotMetrics =
	| { readonly kind: "found"; readonly metrics: FontMetrics }
	| { readonly kind: "missing"; readonly against: string; readonly name: string }
	| { readonly kind: "none" };

/** The metrics `slot`'s fallback face is sized by ({@link SlotMetrics}). */
export function slotMetrics(slot: LoadedSlot): SlotMetrics {
	const cfg = slot.metrics;
	if (cfg.kind === "none") return cfg;
	if (cfg.kind === "manual") {
		return {
			kind: "found",
			metrics: {
				fallback: cfg.fallback || slot.fallback[0] || DEFAULT_LOCAL_FALLBACK,
				sizeAdjust: cfg.sizeAdjust,
				ascent: cfg.ascent,
				descent: cfg.descent,
				lineGap: cfg.lineGap,
			},
		};
	}
	const auto = resolveAutoMetrics(slot.family, slot.fallback, cfg.fallback);
	if (auto.kind === "found") return auto;
	return cfg.fallback
		? { kind: "missing", against: cfg.fallback, name: auto.name }
		: { kind: "none" };
}

/** RI-1220: the metrics `slot` asks to match against are not in the table. */
export function missingMetrics(
	slot: LoadedSlot,
	{ against, name }: Extract<SlotMetrics, { kind: "missing" }>,
): Diagnostic {
	return diagnostic(
		"RI-1220",
		`@font slot "${slot.slot}" requests metrics matching against "${against}", but "${name}" isn't in the built-in metrics table, so no fallback @font-face was generated. Give the 4 percentages (metrics: "${against}" <size-adjust> <ascent> <descent> <line-gap>) or use \`metrics: none\`.`,
	);
}
