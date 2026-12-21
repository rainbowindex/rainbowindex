/**
 * Every shipped theme against WCAG 2.2 contrast, on every ground a component
 * sits on, in both modes.
 *
 * The registry skins paint with these roles, so a role that drifts below its
 * ratio makes every component that uses it fail an audit at once, with nothing
 * in the build to say so. Body text needs 4.5:1 (1.4.3). The tertiary step is
 * for hints and placeholders that repeat a label, and what identifies a
 * control or its state — the focus edge, a checked box, the label on a solid
 * fill set in the medium weight — needs 3:1 against what is beside it (1.4.11).
 * Highlighted code is text too: each `syntax-*` role holds 4.5:1 in every
 * well a code card draws, and on the tint inline code sits on.
 *
 * Which role is measured how, and why the others are not, is the role table's
 * (`theme-roles.ts`); this file holds the ratios and the grounds.
 * Translucent roles are composited the way the page paints them: a fill over
 * its surface, a surface over the page. Colours are read with the compiler's
 * own parser, the one behind RI-1106 and the editor's swatches, and measured
 * with WCAG arithmetic (`helpers/kit/wcag.ts`).
 */

import { describe, expect, it } from "vitest";
import { cssColorToSrgba, type Srgba } from "../../src/theme/color/color-text.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { resolveColorSwatch } from "../../src/theme/color/swatch.js";
import { type Allowed, holdRule } from "../helpers/checkout/policy.js";
import { shippedThemes, themeText } from "../helpers/engine/shipped-styles.js";
import { themeOf } from "../helpers/engine/theme.js";
import { compositeOver, wcagContrast } from "../helpers/kit/wcag.js";
import { measuredAs, measuredFamilies, rolesMeasuredAs } from "./theme-roles.js";

type Mode = "light" | "dark";

const MODES: readonly Mode[] = ["light", "dark"];
/** Each shipped theme in each mode, the theme read as a build reads it; one that warns throws. */
const CASES = shippedThemes().flatMap((file) => {
	const theme = themeOf(themeText(file));
	return MODES.map((mode) => ({ file, mode, theme }));
});

/**
 * What a shipped theme sets below its ratio today, by theme and mode: each pair
 * as `ink on ground`, with why it stands. A test fails when a pair falls short
 * that is not listed here, and when one listed here no longer does
 * (`holdRule`), so the list is the theme's remaining work and cannot go stale.
 */
const SHORTFALLS: Readonly<Record<string, Readonly<Record<Mode, readonly Allowed[]>>>> = {
	"neutral.css": { light: [], dark: [] },
};

/** How a pair is named, in {@link SHORTFALLS} and in a failure. */
const pairName = (pair: { ink: string; ground: string }): string => `${pair.ink} on ${pair.ground}`;

const SURFACES = rolesMeasuredAs("surface");
const TINTS = rolesMeasuredAs("tint");
const FILLS = rolesMeasuredAs("fill");
const TONES = measuredFamilies("tone-tint");
const SOLIDS = measuredFamilies("solid");

/** A role's colour in `mode`, with the alpha it is painted at. */
function role(theme: ResolvedTheme, name: string, mode: Mode): Srgba {
	const swatch = resolveColorSwatch(theme, name);
	if (!swatch) throw new Error(`The theme defines no \`${name}\`.`);
	const css = (mode === "dark" && swatch.dark ? swatch.dark : swatch.light).css;
	const color = cssColorToSrgba(css);
	if (color === null) throw new Error(`Cannot read the colour "${css}".`);
	return color;
}

interface Ground {
	readonly name: string;
	readonly color: Srgba;
}

/** An ink on a ground, and the least ratio it must hold. */
interface Pair {
	readonly ink: string;
	readonly ground: string;
	readonly color: Srgba;
	readonly under: Srgba;
	readonly least: number;
}

describe.each(CASES)("$file, $mode", ({ file, theme, mode }) => {
	const color = (name: string) => role(theme, name, mode);
	const over = (top: string, below: Ground): Ground => ({
		name: `${top} on ${below.name}`,
		color: compositeOver(color(top), below.color),
	});

	/** Each opaque surface, and each tint over the page. */
	const surfaces = (): Ground[] => {
		const page = { name: "page", color: color("page") };
		return [
			...SURFACES.map((name) => ({ name, color: color(name) })),
			...TINTS.map((name) => ({ name, color: over(name, page).color })),
		];
	};
	/** Every opaque ground: each surface, then each fill over each of them. */
	const grounds = (): Ground[] => {
		const under = surfaces();
		return [...under, ...under.flatMap((surface) => FILLS.map((fill) => over(fill, surface)))];
	};
	const on = (inks: readonly string[], under: readonly Ground[], least: number): Pair[] =>
		inks.flatMap((ink) =>
			under.map((ground) => ({
				ink,
				ground: ground.name,
				color: color(ink),
				under: ground.color,
				least,
			})),
		);

	/**
	 * Hold every pair to its ratio, but for the ones {@link SHORTFALLS} records
	 * for this theme and mode — each of which must still fall short.
	 */
	function expectHeld(pairs: readonly Pair[]): void {
		const short = pairs.flatMap((pair) => {
			const ratio = wcagContrast(compositeOver(pair.color, pair.under), pair.under);
			return ratio < pair.least ? [{ where: pairName(pair), text: ratio.toFixed(2) }] : [];
		});
		// The entries about these pairs: a test measures some of a theme's pairs.
		const measured = new Set(pairs.map(pairName));
		holdRule(
			short,
			{ allowed: (SHORTFALLS[file]?.[mode] ?? []).filter(({ where }) => measured.has(where)) },
			"raise the role to its ratio, or record the pair in SHORTFALLS with why it stands",
		);
	}

	it("sets every text role at 4.5:1 or more on every ground", () => {
		expectHeld(on(rolesMeasuredAs("text"), grounds(), 4.5));
	});

	it("sets hints at 3:1 or more on every ground", () => {
		expectHeld(on(rolesMeasuredAs("hint"), grounds(), 3));
	});

	it("draws every mark of a control or its state at 3:1 or more on every surface", () => {
		// The focus edge, a checked box, a chevron: each sits on the surface
		// around the control, not on the fill of another control.
		expectHeld(on(rolesMeasuredAs("mark"), surfaces(), 3));
	});

	it("sets each tone as text at 4.5:1 on its own tints and on the surfaces", () => {
		// A tinted badge or a subtle button sits on its tint at rest and on the
		// hover step under the pointer, and reads on both.
		const pairs = TONES.flatMap((tone) => {
			const tints = surfaces().flatMap((surface) =>
				rolesMeasuredAs("tone-tint", tone).map((tint) => over(tint, surface)),
			);
			return [
				...on(rolesMeasuredAs("on-tone-tint", tone), tints, 4.5),
				...on(rolesMeasuredAs("tone-text", tone), surfaces(), 4.5),
			];
		});
		expectHeld(pairs);
	});

	it("sets a field's placeholder at 3:1 on the tints of the tone it is in", () => {
		// An invalid field fills with the critical tint, and with its hover step
		// under the pointer; its placeholder is a hint, as the tertiary step is.
		const pairs = TONES.flatMap((tone) => {
			const tints = surfaces().flatMap((surface) =>
				rolesMeasuredAs("tone-tint", tone).map((tint) => over(tint, surface)),
			);
			return on(rolesMeasuredAs("tone-placeholder", tone), tints, 3);
		});
		expect(pairs.length).toBeGreaterThan(0);
		expectHeld(pairs);
	});

	it("writes on every solid fill at 3:1, at rest, under the pointer and pressed", () => {
		const page: Ground = { name: "page", color: color("page") };
		const pairs = SOLIDS.flatMap((family) => {
			const fills = measuredAs("solid", family).map(({ role: fill, measure }) => {
				const below = "over" in measure && measure.over ? over(measure.over, page) : page;
				const ground = over(fill, below);
				// Named by the fill alone when it lies on the page, as a button does.
				return below === page ? { ...ground, name: fill } : ground;
			});
			return on(rolesMeasuredAs("on-solid", family), fills, 3);
		});
		expectHeld(pairs);
	});

	it("sets every syntax role at 4.5:1 in every code well, and on inline code", () => {
		// A card's well is opaque. Inline code sits on the `card` tint, over
		// whatever surface holds the sentence.
		const wells = rolesMeasuredAs("well").map((name) => ({ name, color: color(name) }));
		const inline = rolesMeasuredAs("inline-code").flatMap((tint) =>
			SURFACES.map((name) => over(tint, { name, color: color(name) })),
		);
		expectHeld(on(rolesMeasuredAs("syntax"), [...wells, ...inline], 4.5));
	});

	it("writes on the standout surface at 4.5:1", () => {
		const standout = rolesMeasuredAs("standout").map((name) => ({ name, color: color(name) }));
		expectHeld(on(rolesMeasuredAs("on-standout"), standout, 4.5));
	});
});
