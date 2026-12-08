/**
 * The APCA contrast check (RI-1106): which color a token ultimately paints, and
 * whether it reads as text against the project's paper and ink.
 */

import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import { compareCodeUnits } from "../../text.js";
import { apcaContrast, cssColorApcaY, oklchApcaY } from "./apca.js";
import { type ColorDefinition, POLES, type PoleName } from "./colors.js";
import type { DarkModeConfig } from "../dark-mode.js";
import { type ResolvedColor, resolveColorToken } from "./color-value.js";
import { appearances } from "./appearances.js";
import { REFERENCE_STOPS, rampStops } from "./ramp.js";

/** Default APCA |Lc| threshold for `checkPaletteContrast` — medium-text level. */
export const DEFAULT_PALETTE_CONTRAST_LC = 60;

export interface PaletteContrastOptions {
	/**
	 * Minimum APCA |Lc| a stop must achieve against the better of paper or ink
	 * to avoid warning. Defaults to 60 (Bronze medium-text level). Common values:
	 *   45 — Bronze large-text minimum
	 *   60 — Bronze medium-text (>24px)
	 *   75 — Bronze body-text (>18px)
	 */
	minLc?: number;
	/**
	 * The theme's dark mode, which decides what the build writes: `off` drops a
	 * pair's dark side from the stylesheet entirely (`docs/theming.md`: "mode:
	 * off emits the @color tokens with their light values only"), and a side the
	 * build does not write is a side nothing can be said about — the project
	 * could not act on the warning, because the value it names is not in its
	 * CSS.
	 */
	darkConfig: DarkModeConfig;
}

/**
 * What the check reads from the build's own reading of its CSS — a
 * `ReadonlyTokenUsage` satisfies it, and nothing else has to.
 */
export interface PaletteUsage {
	/** Whole `--color-<name>` token names a `color:` declaration reads. */
	readonly usedTextColorNames: ReadonlySet<string>;
}

/** How a warning names a side of a value it measured. */
type SideLabel = "value" | "light side" | "dark side";

/** One side of a resolved color: how a warning names it, the literal the stylesheet holds, and its luminance. */
interface MeasuredSide {
	readonly label: SideLabel;
	readonly value: string;
	readonly y: number;
}

/**
 * The sides of a resolved color the stylesheet writes and this can measure.
 *
 * The sides are the ones {@link appearances} says the stylesheet writes, so a
 * side the build does not write is not measured: a warning about it would name
 * a value that is not in the stylesheet. A pair has two. A single value has one,
 * because that is its value in every appearance, and a ramp stop is measured by
 * its light value alone. None for a keyword and a ramp asked for no stop, and a
 * literal `cssColorToSrgb` cannot read is dropped, which every reader takes as
 * "nothing to say about this value".
 */
function writtenSides(resolved: ResolvedColor, darkConfig: DarkModeConfig): MeasuredSide[] {
	const sides = appearances(resolved.def, resolved.stop, darkConfig);
	if (sides === null) return [];
	const pair = resolved.def.type === "pair";
	const written: { label: SideLabel; value: string | null }[] = [
		{ label: pair ? "light side" : "value", value: sides.light },
		{ label: "dark side", value: pair ? sides.dark : null },
	];
	return written.flatMap(({ label, value }) => {
		const y = value === null ? null : cssColorApcaY(value);
		return value === null || y === null ? [] : [{ label, value, y }];
	});
}

/** The background a stop is measured against: paper and ink, whatever the
 *  project declared them to be. */
interface ContrastPoles {
	paperY: number;
	inkY: number;
}

/**
 * The poles this palette is measured against.
 *
 * `paper` and `ink` are built-in tokens whose variables a project may redeclare
 * like any other (`@color { paper: #101010 / #f5f5f5; }` — theming.md's "later
 * blocks win"), and the check has to follow: on a near-black page it is the
 * light stops that are unreadable, not the dark ones. Every value form the
 * directive takes is followed — an explicit value, a pair, an alias to either,
 * and a stop of the project's own ramp ({@link resolveColorToken}). An entry
 * the parser keeps verbatim but this still cannot measure, a `color-mix()` or a
 * named color, leaves that pole at the built-in value.
 *
 * A pair's LIGHT side is the pole, for both tokens: the default pair is
 * `light-dark(white, black)` for paper and its opposite for ink, so the two
 * light sides are exactly the two extremes, and dark mode is covered by the
 * other token rather than by a second measurement.
 */
function contrastPoles(
	colors: Record<string, ColorDefinition>,
	darkConfig: DarkModeConfig,
): ContrastPoles {
	const poleY = (name: PoleName): number => {
		const resolved = resolveColorToken(colors, name);
		const sides = resolved && appearances(resolved.def, resolved.stop, darkConfig);
		return (sides && cssColorApcaY(sides.light)) ?? BUILT_IN_POLE_Y[name];
	};
	return { paperY: poleY("paper"), inkY: poleY("ink") };
}

/** A built-in pole's luminance: its light side, a literal of a special color the reader reads. */
function builtInPoleY(name: PoleName): number {
	const y = cssColorApcaY(POLES[name].light);
	if (y === null) throw new Error(`The built-in ${name} has no luminance: ${POLES[name].light}`);
	return y;
}

/** The luminance of each built-in pole, which a pole the palette leaves unmeasurable falls back on. */
const BUILT_IN_POLE_Y: Readonly<Record<PoleName, number>> = Object.freeze({
	paper: builtInPoleY("paper"),
	ink: builtInPoleY("ink"),
});

/** One value's APCA contrast against both poles. */
function contrastAgainst(fgY: number, poles: ContrastPoles) {
	const lcPaper = Math.abs(apcaContrast(fgY, poles.paperY));
	const lcInk = Math.abs(apcaContrast(fgY, poles.inkY));
	return { lcPaper, lcInk, best: Math.max(lcPaper, lcInk) };
}

/** The measured part of an RI-1106 sentence, shared by every kind of entry. */
function contrastReport(
	token: string,
	measured: { lcPaper: number; lcInk: number; best: number },
	minLc: number,
): string {
	return `@color "${token}" has low APCA contrast (best |Lc| ${measured.best.toFixed(0)} < ${minLc}; paper ${measured.lcPaper.toFixed(0)}, ink ${measured.lcInk.toFixed(0)}).`;
}

/**
 * What to use instead of a stop: a lower suffix is a lighter stop and a higher
 * one darker, so the nearest passing reference stop on each side is the concrete
 * advice. Named on the ramp the token named it on, so the advice names classes
 * that exist. Empty when neither side has one.
 */
function stopAdvice(ramp: string, stop: number, passes: (stop: number) => boolean): string {
	const lighter = REFERENCE_STOPS.filter((other) => other < stop && passes(other)).at(-1);
	const darker = REFERENCE_STOPS.find((other) => other > stop && passes(other));
	return [
		lighter === undefined ? null : `a lighter stop (lower suffix) such as ${ramp}-${lighter}`,
		darker === undefined ? null : `a darker stop (higher suffix) such as ${ramp}-${darker}`,
	]
		.filter((option) => option !== null)
		.join(" or ");
}

/**
 * Warn for color values that achieve less than `minLc` APCA contrast against
 * BOTH `--color-paper` and `--color-ink` — the project's own, when it declared
 * them. Such values cannot serve as text on either polar background; they are
 * background-fill-only.
 *
 * **One gate, for every kind of entry: the build writes it as text.** That is
 * the rule `docs/theming.md` states, and the only reading of a color this can
 * judge — a fill says nothing about the label that will sit on it, whose color
 * is a token of its own. So `bg-brand-500` and `bg-success-solid` are quiet
 * however mid-toned the value is, and `text-brand-500` and `text-success-solid`
 * are measured.
 *
 * Each token written as text is asked through {@link resolveColorToken}, so what
 * is measured is what its variable holds: `body: bad` written as `text-body`
 * reports `bad`'s value, `label: grey-450` that stop, and a stop an entry of its
 * name replaces is that entry's value. A stop gets the nearest passing stops as
 * advice. A value has no stop ladder, so the advice is to change it, and a pair
 * is measured on both sides. A keyword is skipped, and {@link cssColorApcaY}
 * says so for every other unmeasurable text as well.
 *
 * A side the build does not write is not measured ({@link writtenSides}).
 *
 * Returns the RI-1106 diagnostics, for the assembly layer to report, by token
 * name so that the order of the classes leaves no mark on them.
 */
export function checkPaletteContrast(
	colors: Record<string, ColorDefinition>,
	usage: PaletteUsage,
	options: PaletteContrastOptions,
): Diagnostic[] {
	const minLc = options.minLc ?? DEFAULT_PALETTE_CONTRAST_LC;
	const { darkConfig } = options;
	const poles = contrastPoles(colors, darkConfig);
	const found: Diagnostic[] = [];

	for (const token of [...usage.usedTextColorNames].sort(compareCodeUnits)) {
		const resolved = resolveColorToken(colors, token);
		if (resolved === null) continue;
		for (const side of writtenSides(resolved, darkConfig)) {
			const measured = contrastAgainst(side.y, poles);
			if (measured.best >= minLc) continue;
			const report = contrastReport(token, measured, minLc);
			if (resolved.stop === null) {
				found.push(
					diagnostic(
						"RI-1106",
						`${report} The ${side.label} \`${side.value}\` is unsuitable as text on either --color-paper or --color-ink. It has no stops to fall back on. Lighten or darken the value, or use it as a fill and give the text its own token.`,
					),
				);
				continue;
			}
			const passes = (stop: number): boolean =>
				contrastAgainst(oklchApcaY(rampStops(resolved.def, stop, darkConfig).light), poles).best >=
				minLc;
			const advice = stopAdvice(resolved.ramp, resolved.stop, passes);
			found.push(
				diagnostic(
					"RI-1106",
					`${report} Stop is unsuitable as text on either --color-paper or --color-ink.${advice ? ` For text, use ${advice}.` : ""}`,
				),
			);
		}
	}

	return found;
}
