/**
 * The color texts a theme value is written in, read into sRGB: a hex literal,
 * an `oklch()`, an `rgb()`/`rgba()` and an `hsl()`/`hsla()`. Read with the CSS
 * readers — calls from css/calls.ts, numbers and angles from css/numbers.ts,
 * whitespace from chars.ts — so a component reads here as it does everywhere
 * else.
 */

import { cssWords, trimCSSWhitespace } from "../chars.js";
import { readDimension, readHue, readNumber } from "../css/numbers.js";
import { wholeCall } from "../css/calls.js";
import { oklchToSrgb, srgbToHex, wrapHue } from "./color-space.js";

/** sRGB display values, each 0–1. */
type Rgb = [r: number, g: number, b: number];

/** A color function's three color components, as written. */
type Components = readonly [string, string, string];

/**
 * A hex color literal: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`. Read here, and by
 * `@color`'s reading of a value (directives/color-entry-value.ts), so a value the
 * directive keeps as a color is a value the swatch and the contrast check can
 * read.
 */
export const HEX_COLOR_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const PERCENT: ReadonlySet<string> = new Set(["%"]);

/**
 * The three color components of a color function's argument list, and the text
 * of its alpha — null when it states none.
 *
 * Both syntaxes at once, because CSS accepts both for the same color:
 * `rgb(16 185 129 / 10%)` and the legacy `rgba(16, 185, 129, 0.1)`, where the
 * function has a legacy form (`commas`). The alpha is only ever the tail of a
 * `/` or the fourth item of a comma list — CSS has no fourth space-separated
 * component, so `rgb(16 185 129 10)`, which lightningcss rejects as invalid,
 * reads as unmeasurable here rather than as the color its first three components
 * spell. Null likewise for a `none`, a missing component and an argument list
 * this does not recognize.
 */
function colorFunctionComponents(
	args: string,
	commas: boolean,
): { components: Components; alpha: string | null } | null {
	const [body, slashed, ...extra] = args.split("/");
	const alpha = slashed === undefined ? null : trimCSSWhitespace(slashed);
	if (extra.length > 0 || alpha === "") return null;
	if (!commas && args.includes(",")) return null;
	const legacy = body.includes(",");
	const parts = legacy
		? body
				.split(",")
				.map(trimCSSWhitespace)
				.filter((part) => part !== "")
		: cssWords(body);
	const components: Components = [parts[0], parts[1], parts[2]];
	if (parts.length === 3) return { components, alpha };
	// The legacy syntax carries its alpha as a fourth comma-separated item.
	if (parts.length === 4 && legacy && alpha === null) return { components, alpha: parts[3] };
	return null;
}

/** A `<number>` (0–`full`) or a `<percentage>`, as a 0–1 fraction. Null for
 *  anything else — a keyword, an empty string, a unit this does not read. */
function colorComponentFraction(text: string, full: number): number | null {
	const percent = readDimension(text, PERCENT);
	const value = percent === null ? readNumber(text) : percent.value;
	if (value === null) return null;
	const fraction = value / (percent === null ? full : 100);
	return Number.isFinite(fraction) ? Math.max(0, Math.min(1, fraction)) : null;
}

/** sRGB display values (0–1) from HSL, per CSS Color 4's own algorithm. */
function hslToSrgb(hue: number, saturation: number, lightness: number): Rgb {
	const h = wrapHue(hue);
	const a = saturation * Math.min(lightness, 1 - lightness);
	const channel = (n: number) => {
		const k = (n + h / 30) % 12;
		return lightness - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
	};
	return [channel(0), channel(8), channel(4)];
}

/** A color function this reads. */
interface ColorFunction {
	/** Whether it has the legacy comma form: `oklch(0.5, 0.1, 200)` is no color. */
	readonly commas: boolean;
	/** Its components as sRGB, or null where one is not a plain number. */
	readonly channels: (components: Components) => Rgb | null;
}

const RGB: ColorFunction = {
	commas: true,
	channels: ([red, green, blue]) => {
		const r = colorComponentFraction(red, 255);
		const g = colorComponentFraction(green, 255);
		const b = colorComponentFraction(blue, 255);
		return r === null || g === null || b === null ? null : [r, g, b];
	},
};

const HSL: ColorFunction = {
	commas: true,
	channels: ([hue, saturation, lightness]) => {
		// Saturation and lightness are `<percentage>`s, and CSS Color 4 reads a
		// plain `<number>` there as that percentage: `hsl(4 82 75)` IS
		// `hsl(4 82% 75%)`, which is how lightningcss reads it too.
		const h = readHue(hue);
		const s = colorComponentFraction(saturation, 100);
		const l = colorComponentFraction(lightness, 100);
		return h === null || s === null || l === null ? null : hslToSrgb(h, s, l);
	},
};

const COLOR_FUNCTION_READERS: Readonly<Record<string, ColorFunction>> = {
	rgb: RGB,
	rgba: RGB,
	hsl: HSL,
	hsla: HSL,
	oklch: {
		commas: false,
		channels: ([lightness, chroma, hue]) => {
			// Lightness is a fraction of 1 or a percentage, chroma a `<number>`, and
			// both clamp at zero as CSS Color 4 clamps them; the hue is a `<hue>`.
			const l = colorComponentFraction(lightness, 1);
			const c = readNumber(chroma);
			const h = readHue(hue);
			if (l === null || c === null || h === null || !Number.isFinite(c)) return null;
			return oklchToSrgb(l, Math.max(0, c), h);
		},
	},
};

/**
 * A color text's sRGB and its alpha, 0–1: 1 when it states none, null when what
 * it states is not a `<number>` or a `<percentage>` (`none`). Null for a text
 * that is none of the notations above, or whose call holds a nested call: a
 * `calc()` or a `var()` inside one is not something this can measure.
 */
function readColorText(css: string): { rgb: Rgb; alpha: number | null } | null {
	const text = trimCSSWhitespace(css);
	if (HEX_COLOR_RE.test(text)) {
		const short = text.length === 4 || text.length === 5;
		const pair = (i: number) => (short ? text[1 + i].repeat(2) : text.slice(1 + i * 2, 3 + i * 2));
		const channel = (i: number) => Number.parseInt(pair(i), 16) / 255;
		const hasAlpha = text.length === 5 || text.length === 9;
		return { rgb: [channel(0), channel(1), channel(2)], alpha: hasAlpha ? channel(3) : 1 };
	}
	const call = wholeCall(text);
	if (
		call === null ||
		call.inner.includes("(") ||
		!Object.hasOwn(COLOR_FUNCTION_READERS, call.name)
	) {
		return null;
	}
	const reader = COLOR_FUNCTION_READERS[call.name];
	const parts = colorFunctionComponents(call.inner, reader.commas);
	const rgb = parts === null ? null : reader.channels(parts.components);
	if (parts === null || rgb === null) return null;
	return { rgb, alpha: parts.alpha === null ? 1 : colorComponentFraction(parts.alpha, 1) };
}

/**
 * sRGB display values (0–1) for the color texts a theme definition holds. Alpha
 * is dropped — the swatches and the APCA check want the color itself, on a
 * background they cannot know; {@link cssColorToSrgba} keeps it.
 *
 * Null for everything else: a named color, a `var()`, a `color-mix()`, a
 * `light-dark()`, and any of the four notations whose components are not plain
 * numbers. Those are real CSS the theme keeps verbatim and no reader here can
 * measure, so each treats null as "nothing to say about this value" rather than
 * as an error. The editor's swatches (theme/swatch.ts) and the APCA check
 * (theme/contrast.ts) both read a value here, so they read one value alike.
 */
export function cssColorToSrgb(css: string): [number, number, number] | null {
	return readColorText(css)?.rgb ?? null;
}

/** sRGB display values and alpha, each 0–1. */
export type Srgba = readonly [r: number, g: number, b: number, a: number];

/**
 * {@link cssColorToSrgb} with the alpha the text states, 0–1 — 1 when it states
 * none. Every place CSS writes one is read: the tail of a `/`, the fourth item
 * of a legacy comma list, and a hex's fourth digit pair (`#rgba`, `#rrggbbaa`).
 * Null for a text {@link cssColorToSrgb} cannot read, and for an alpha that is
 * not a `<number>` or a `<percentage>`, since the color it paints is then not
 * known.
 */
export function cssColorToSrgba(css: string): Srgba | null {
	const read = readColorText(css);
	return read === null || read.alpha === null ? null : [...read.rgb, read.alpha];
}

/** Best-effort hex for the CSS color texts theme definitions hold. Anything
 *  {@link cssColorToSrgb} cannot read (a named color, a `var()`) returns null —
 *  the raw CSS text still travels alongside. */
export function cssColorToHex(css: string): string | null {
	const rgb = cssColorToSrgb(css);
	return rgb === null ? null : srgbToHex(rgb);
}
