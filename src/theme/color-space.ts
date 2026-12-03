/**
 * Color space — OKLCH to sRGB, the sRGB gamut, and how a color is printed.
 *
 * Pure math, shared by the ramp that generates a palette (theme/ramp.ts) and the
 * reader of the color texts a theme value is written in (theme/color-text.ts),
 * so a stop, a warning and a swatch are the same color computed the same way.
 */

/** Maximum binary-search iterations for gamut clamping. */
const GAMUT_CLAMP_ITERATIONS = 20;

/** Convert OKLCH to OKLab. */
function oklchToOklab(l: number, c: number, h: number): [number, number, number] {
	const hRad = (h * Math.PI) / 180;
	return [l, c * Math.cos(hRad), c * Math.sin(hRad)];
}

/**
 * Convert OKLab to linear sRGB.
 * Uses the OKLab→LMS→linear-sRGB matrix chain.
 */
function oklabToLinearSrgb(l: number, a: number, b: number): [number, number, number] {
	// OKLab to LMS (cube root domain)
	const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
	const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
	const s_ = l - 0.0894841775 * a - 1.291485548 * b;

	// Undo cube root
	const lc = l_ * l_ * l_;
	const mc = m_ * m_ * m_;
	const sc = s_ * s_ * s_;

	// LMS to linear sRGB
	const r = +4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc;
	const g = -1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc;
	const bv = -0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc;

	return [r, g, bv];
}

/**
 * Check if an OKLCH color is within the sRGB gamut.
 * Returns true if all linear sRGB channels are in [0, 1] (with small epsilon).
 */
function isInSrgbGamut(l: number, c: number, h: number): boolean {
	const [la, a, b] = oklchToOklab(l, c, h);
	const [r, g, bv] = oklabToLinearSrgb(la, a, b);
	const eps = 0.001;
	return r >= -eps && r <= 1 + eps && g >= -eps && g <= 1 + eps && bv >= -eps && bv <= 1 + eps;
}

/**
 * Gamut-safe chroma scaling via binary search.
 * Reduces chroma until the OKLCH color fits within sRGB.
 */
export function gamutSafeChroma(l: number, requestedChroma: number, h: number): number {
	if (requestedChroma <= 0) return 0;
	if (isInSrgbGamut(l, requestedChroma, h)) return requestedChroma;

	let lo = 0;
	let hi = requestedChroma;
	for (let i = 0; i < GAMUT_CLAMP_ITERATIONS; i++) {
		const mid = (lo + hi) / 2;
		if (isInSrgbGamut(l, mid, h)) {
			lo = mid;
		} else {
			hi = mid;
		}
		// Early termination when convergence is reached
		if (hi - lo < 0.0005) break;
	}
	return lo;
}

/** sRGB encoding transfer (linear → display), clamped to the gamut. */
function linearToSrgb(c: number): number {
	const x = Math.max(0, Math.min(1, c));
	return x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
}

/** A hue in degrees, wrapped to one turn: `-30` is `330`, `400` is `40`. */
export function wrapHue(degrees: number): number {
	return ((degrees % 360) + 360) % 360;
}

/** sRGB display values (0–1, clamped) for an OKLCH color: OKLab, then linear sRGB, then the sRGB transfer. */
export function oklchToSrgb(l: number, c: number, h: number): [number, number, number] {
	const [la, a, b] = oklchToOklab(l, c, h);
	const [lr, lg, lb] = oklabToLinearSrgb(la, a, b);
	return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
}

/** Format an OKLCH value as a CSS string. */
export function formatOklch(l: number, c: number, h: number): string {
	return `oklch(${l} ${c} ${h})`;
}

function channelHex(value: number): string {
	return Math.round(Math.min(1, Math.max(0, value)) * 255)
		.toString(16)
		.padStart(2, "0");
}

/** sRGB display values (0–1) as a `#rrggbb` hex string, channel-clamped. */
export function srgbToHex(rgb: readonly number[]): string {
	return `#${rgb.map(channelHex).join("")}`;
}
