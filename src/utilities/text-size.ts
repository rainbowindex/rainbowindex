/**
 * Text sizes: `text-{size}[/{line-height}]`, an arbitrary font size, and the fluid
 * `text-fluid-{size}` ramp between two sizes.
 */

import { diagnostic } from "../diagnostics.js";
import { weakMemo } from "../memo.js";
import type { Report } from "../report.js";
import { parseRemValue } from "../theme/fluid.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { splitModifier } from "../vocabulary/grammar.js";
import type { OwnValueName } from "../vocabulary/own-value.js";
import { INTEGER_RE } from "../vocabulary/value-types.js";
import { fluidRamp, rampClamp } from "./fluid.js";
import { slashValue } from "../vocabulary/rule-text.js";
import { ownCSS, type UtilityContext, type UtilityResolver } from "./context.js";
import { multi, single, type UtilityResult } from "./result.js";
import { spacingMultiple } from "./values.js";

// ---------------------------------------------------------------------------
// Line heights
// ---------------------------------------------------------------------------

/**
 * A text line-height modifier (`text-lg/{mod}`): read as `leading-*` reads its
 * value, so `text-lg/7` sets what `leading-7` does — the `@leading` scale, then
 * a spacing multiple — but for `px`, which is a spacing step and not a line
 * height anyone means, and with the arbitrary value spelled as after a `/`
 * ({@link slashValue}).
 */
function resolveLineHeightModifier(mod: string, theme: ResolvedTheme): string | null {
	// Theme first: `@leading { 7: 1.75rem; }` must still beat the multiple.
	if (Object.hasOwn(theme.leading, mod)) return theme.leading[mod];
	return spacingMultiple(mod) ?? slashValue(mod);
}

// ---------------------------------------------------------------------------
// Fluid Typography
// ---------------------------------------------------------------------------

/** Whether a text size is a display size: `4xl` and up. */
function isDisplayScaleName(name: string): boolean {
	const steps = name.slice(0, -"xl".length);
	return name.endsWith("xl") && INTEGER_RE.test(steps) && Number(steps) >= 4;
}

/** A text size and the rem value it states. */
interface RemSize {
	readonly name: string;
	readonly rem: number;
}

/**
 * The theme's text sizes that state a rem value, ascending by font size, for
 * the fluid lookups. One list per theme object (memo.ts).
 */
const sortedTextScale = weakMemo((theme: ResolvedTheme): RemSize[] => {
	const entries: RemSize[] = [];
	for (const [name, def] of Object.entries(theme.text)) {
		const rem = parseRemValue(def.fontSize);
		if (rem !== null) entries.push({ name, rem });
	}
	entries.sort((a, b) => a.rem - b.rem);
	return entries;
});

function generateFluidText(
	size: string,
	endSize: string | null,
	lhModifier: string | null,
	theme: ResolvedTheme,
	report: Report,
): UtilityResult | null {
	if (!Object.hasOwn(theme.text, size)) return null;
	if (endSize !== null && !Object.hasOwn(theme.text, endSize)) return null;

	const label = endSize === null ? `text-fluid-${size}` : `text-fluid-${size}/${endSize}`;

	// A modifier that resolves to nothing makes the whole class invalid.
	const lh = lhModifier !== null ? resolveLineHeightModifier(lhModifier, theme) : null;
	if (lhModifier !== null && lh === null) return null;

	// RI-1501 on every *stated* size; a derived step comes from the rem-only
	// sorted scale and cannot fail this check.
	const stated = (name: string): RemSize | null => {
		const rem = parseRemValue(theme.text[name].fontSize);
		if (rem !== null) return { name, rem };
		report.report(
			diagnostic(
				"RI-1501",
				`${label} requires a rem-based font size, but "${theme.text[name].fontSize}" isn't in rem. Express the size in rem.`,
			),
		);
		return null;
	};
	const named = stated(size);
	if (named === null) return null;
	const end = endSize === null ? named : stated(endSize);
	if (end === null) return null;

	// An explicit pair states both ends of the ramp; a single size keeps the
	// derived lower step — one below, or two below for display sizes.
	let start = named;
	if (endSize === null) {
		const scale = sortedTextScale(theme);
		const lower =
			scale.findIndex((entry) => entry.name === size) - (isDisplayScaleName(size) ? 2 : 1);
		if (lower < 0) {
			report.report(
				diagnostic(
					"RI-1502",
					`text-fluid-${size} has no smaller size to interpolate from. Add a smaller step, or don't use fluid there.`,
				),
			);
			return null;
		}
		start = scale[lower];
	}

	const ramp = fluidRamp(theme, "text");
	if (ramp === null) return null;
	// The ramp runs between the two sizes' rem values; its bounds are the sizes'
	// own variables, so a size retuned at run time moves its end of the clamp.
	const bound = ({ name, rem }: RemSize) => ({ rem, css: `var(--text-${name})` });
	const fontSize = rampClamp(ramp, bound(start), bound(end));

	// The last size named wins the line-height, unless a modifier overrides it.
	return multi(["font-size", fontSize], ["line-height", lh ?? `var(--text-${end.name}-leading)`]);
}

/**
 * `text-fluid-{size}[/{size}][/{line-height}]`: fluid font-size. One size ramps
 * from the derived step below; a second theme size makes an explicit endpoint
 * pair. A trailing segment that is not a theme size is the line-height
 * modifier, like `text-lg/7`.
 */
export function resolveTextFluid({
	base: startSize,
	modifier: rest,
	theme,
	report,
}: UtilityContext): UtilityResult | null {
	let endSize: string | null = null;
	let lhModifier: string | null = null;
	if (rest !== null) {
		const { base: restBase, modifier: restMod } = splitModifier(rest);
		if (Object.hasOwn(theme.text, restBase)) {
			endSize = restBase;
			lhModifier = restMod;
		} else if (restMod === null) {
			lhModifier = restBase;
		} else {
			return null;
		}
	}
	return generateFluidText(startSize, endSize, lhModifier, theme, report);
}

/**
 * `text-{size}[/{line-height}]`: font-size and line-height from the theme, with
 * an optional `/modifier` overriding the line-height (`text-lg/7`,
 * `text-lg/[1.5]`); or an arbitrary font size, which is the value `own` names —
 * the `text` row's own value beside its colour (roots/contested.ts). Every
 * other value is the colour's.
 */
export function textSize(own: OwnValueName): UtilityResolver {
	return (ctx) => {
		const { base: sizeName, modifier, theme } = ctx;
		const lh = modifier !== null ? resolveLineHeightModifier(modifier, theme) : null;
		// A modifier the author wrote and that resolves to nothing invalidates the
		// whole class — the same rule the fluid path states above. Falling back to
		// the size's own leading would make `text-lg/zzz` indistinguishable from
		// `text-lg`, so a typo would silently ship different typography.
		const modifierFailed = modifier !== null && lh === null;
		if (Object.hasOwn(theme.text, sizeName)) {
			if (modifierFailed) return null;
			return multi(
				["font-size", `var(--text-${sizeName})`],
				["line-height", lh ?? `var(--text-${sizeName}-leading)`],
			);
		}
		// text-[arbitrary] — a font size is a length or a percentage, and a hint
		// overrides (`text-(length:--x)`). Everything else is the colour's: an
		// unhinted custom property, a hex, a colour function, a CSS colour name.
		const size = ownCSS(ctx, own);
		if (size === null || modifierFailed) return null;
		return lh !== null
			? multi(["font-size", size], ["line-height", lh])
			: single("font-size", size);
	};
}
