/**
 * Fonts: what a `font-*` name is, `font-*` itself, the check of an applied class
 * list's weights against the family it names, and `font-stretch-*`.
 */

import { diagnostic } from "../diagnostics.js";
import {
	type FontSlot,
	fontSlot,
	isBuiltInFontSlot,
	loadsFont,
	type SlotVariable,
	slotVariables,
} from "../fonts/model.js";
import { describeLoadedWeights, describeSlotWeights, weightIsLoaded } from "../fonts/weights.js";
import type { Report } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { readFontWeight } from "../css/numbers.js";
import { isFontFamilyValue } from "../vocabulary/family-values.js";
import { INTEGER_RE } from "../vocabulary/value-types.js";
import { type UtilityContext, wholeCSS } from "./context.js";
import { multi, single, type UtilityResult } from "./result.js";
import type { Ladder } from "./ladder.js";
import type { ParsedUtility } from "./result.js";
import { sampled, STRETCH_SAMPLES } from "./samples.js";

/**
 * What a named `font-*` value is, in the order {@link resolveFont} reads it: a
 * `@weight` token, a numeric weight, or a font slot — the theme's, with its
 * settings, or a built-in one with none. Null for a name that is none of them:
 * a number outside CSS's 1–1000 is not a weight at all, and an arbitrary value
 * is read by its own grammar.
 *
 * The one reading of a `font-*` name, which the class and the applied-list
 * check ({@link checkAppliedFontWeights}) both ask, so the two cannot read a
 * name differently: a `@weight` token named `550` is that token on both.
 */
export type FontName =
	| { readonly kind: "token"; readonly css: string }
	| { readonly kind: "weight"; readonly weight: number }
	| { readonly kind: "slot"; readonly slot: FontSlot | undefined };

function readFontName(name: string, theme: ResolvedTheme): FontName | null {
	if (Object.hasOwn(theme.weights, name)) {
		return { kind: "token", css: String(theme.weights[name]) };
	}
	if (INTEGER_RE.test(name)) {
		const weight = readFontWeight(name);
		return weight === null ? null : { kind: "weight", weight };
	}
	const slot = fontSlot(theme.fonts, name);
	return slot !== undefined || isBuiltInFontSlot(name) ? { kind: "slot", slot } : null;
}

/** The property each variable a font slot writes sets, in a `font-<slot>` class. */
const SLOT_PROPERTIES: Readonly<Record<SlotVariable["role"], string>> = {
	family: "font-family",
	features: "font-feature-settings",
	variations: "font-variation-settings",
};

/**
 * `font-{weight}` from the theme, a numeric weight, a font slot, or an
 * arbitrary value that is a family or a weight.
 */
export function resolveFont(ctx: UtilityContext): UtilityResult | null {
	const { value: name, theme, report, parts } = ctx;
	const named = readFontName(name, theme);
	if (named?.kind === "token") return single("font-weight", named.css);
	if (named?.kind === "weight") {
		if (!weightIsLoaded(named.weight, theme.fonts)) {
			report.report(
				diagnostic(
					"RI-1504",
					`"${ctx.full}": no loaded font provides weight ${named.weight}. Available: ${describeLoadedWeights(theme.fonts)}. Use one of those, or add the weight to the @font block.`,
				),
			);
		}
		return single("font-weight", name);
	}
	// font-{family} from loaded fonts — also applies the slot's feature and
	// variation settings when defined, reading the variables the slot writes
	// (`slotVariables`, fonts/model.ts), so the @font directive is the single
	// source of truth. A built-in slot `@font` leaves alone holds its system stack.
	if (named?.kind === "slot") {
		const slot = named.slot ?? { kind: "system", slot: name };
		return multi(
			...slotVariables(slot).map(({ role, name: variable }): [string, string] => [
				SLOT_PROPERTIES[role],
				`var(${variable})`,
			]),
		);
	}
	// font-[arbitrary] — family vs weight decided by the shared merge-side
	// predicate, which reads the value's split, `family-name:` hint and all.
	// The predicate sees the value as written (same input as the merger).
	const arbFont = wholeCSS(ctx);
	if (arbFont === null) return null;
	if (isFontFamilyValue(parts)) return single("font-family", arbFont);
	return single("font-weight", arbFont);
}

/**
 * Check the `font-<number>` classes in one applied class list against the
 * family the same list names: the utility layer's check of a list as a whole,
 * which every surface that expands an `@apply` runs on each statement
 * ({@link appliedUtilities}).
 *
 * A standalone `font-<number>` carries no family, so {@link resolveFont} can
 * only ask whether ANY loaded font provides the weight. A class list is
 * different: `@a font-mono font-550` states both halves, so the named family
 * alone decides. Classes pair only within a variant group, since
 * `md:font-mono` does not set the family for a plain `font-550`; an unpaired
 * weight keeps the class's union verdict.
 *
 * This check and the union check are disjoint, so neither has to silence the
 * other: a weight no font provides is reported once by the union check, and
 * this one speaks only for the weights some other font does have.
 */
export function checkAppliedFontWeights(
	classes: readonly ParsedUtility[],
	theme: ResolvedTheme,
	report: Report,
): void {
	const familyByGroup = new Map<string, FontSlot>();
	const weightsByGroup = new Map<string, Array<{ raw: string; weight: number }>>();

	for (const parsed of classes) {
		if (parsed.utility !== "font" || parsed.value === null) continue;
		const named = readFontName(parsed.value, theme);
		const group = parsed.variants.join(":");
		if (named?.kind === "weight") {
			let list = weightsByGroup.get(group);
			if (!list) {
				list = [];
				weightsByGroup.set(group, list);
			}
			list.push({ raw: parsed.raw, weight: named.weight });
		} else if (named?.kind === "slot" && named.slot !== undefined) {
			// Last family wins within a group — the order the cascade resolves.
			familyByGroup.set(group, named.slot);
		}
	}

	for (const [group, list] of weightsByGroup) {
		const slot = familyByGroup.get(group);
		// A family no font of the build's loads carries every weight.
		if (!slot || !loadsFont(slot)) continue;
		for (const { raw, weight } of list) {
			if (weightIsLoaded(weight, [slot])) continue;
			// No font at all provides it — the union warning already says so, and
			// says it better. Speak only for the weight this family alone lacks.
			if (!weightIsLoaded(weight, theme.fonts)) continue;
			report.report(
				diagnostic(
					"RI-1504",
					`"${raw}": ${slot.family} doesn't provide weight ${weight}. It has ${describeSlotWeights(slot)}. Use one of those, or name a font that does.`,
				),
			);
		}
	}
}

/** `font-stretch-{n}`: a percentage, bare or written with its `%`, or arbitrary. */
export const FONT_STRETCH: Ladder = {
	property: "font-stretch",
	int: "%",
	...sampled(STRETCH_SAMPLES),
	// An integer written with its `%` (`font-stretch-120%`), kept as written.
	read: (value) => (value.endsWith("%") && INTEGER_RE.test(value.slice(0, -1)) ? value : null),
};
