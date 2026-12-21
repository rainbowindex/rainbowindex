/**
 * The former default scales, as data: what a theme carried before the package
 * stopped shipping any named scale or semantic palette, for the tests whose
 * machinery needs realistic values to exercise — the responsive and container
 * variants, the filter chain, keyframe emission, fluid interpolation, the type
 * scale's `/line-height`, the colour engine's ramps.
 *
 * Definitions are byte-for-byte the former defaults, so a test that swaps a
 * shipped lookup for a fixture one keeps every assertion valid. A layer is a
 * set of theme keys and the table each is filled with; `withFixtures`
 * (theme.ts) spreads them under the theme it is given.
 */

import type {
	AnimationDefinition,
	ResolvedTheme,
	TextSize,
} from "../../../src/theme/resolved-theme.js";
import type { FluidConfig } from "../../../src/theme/fluid.js";
import { FIXTURE_COLORS } from "./fixture-colors.js";

const FIXTURE_BREAKPOINTS: Record<string, string> = {
	sm: "40rem",
	md: "48rem",
	lg: "64rem",
	xl: "80rem",
};

const FIXTURE_WEIGHTS: Record<string, number> = {
	thin: 100,
	extralight: 200,
	light: 300,
	normal: 400,
	medium: 500,
	semibold: 600,
	bold: 700,
	extrabold: 800,
	black: 900,
};

const FIXTURE_EASING: Record<string, string> = {
	in: "cubic-bezier(0.4, 0, 1, 1)",
	out: "cubic-bezier(0, 0, 0.2, 1)",
	"in-out": "cubic-bezier(0.4, 0, 0.2, 1)",
	linear: "linear",
};

const FIXTURE_BLUR: Record<string, string> = {
	xs: "2px",
	sm: "4px",
	DEFAULT: "8px",
	md: "12px",
	lg: "16px",
	xl: "24px",
	"2xl": "40px",
	"3xl": "64px",
	none: "0",
};

const FIXTURE_ANIMATIONS: Record<string, AnimationDefinition> = {
	spin: {
		shorthand: "spin 1s linear infinite",
		keyframes: `from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }`,
	},
	pulse: {
		shorthand: "pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite",
		keyframes: `0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }`,
	},
	bounce: {
		shorthand: "bounce 1s infinite",
		keyframes: `0%, 100% { transform: translateY(-25%); animation-timing-function: cubic-bezier(0.8, 0, 1, 1); }
  50% { transform: translateY(0); animation-timing-function: cubic-bezier(0, 0, 0.2, 1); }`,
	},
	ping: {
		shorthand: "ping 1s cubic-bezier(0, 0, 0.2, 1) infinite",
		keyframes: "75%, 100% { transform: scale(2); opacity: 0; }",
	},
};

const FIXTURE_FLUID: FluidConfig = {
	min: "20rem",
	max: "80rem",
};

const FIXTURE_TEXT: Record<string, TextSize> = {
	"2xs": { fontSize: "0.625rem", lineHeight: "1.2" },
	xs: { fontSize: "0.75rem", lineHeight: "1.3" },
	sm: { fontSize: "0.875rem", lineHeight: "1.4" },
	md: { fontSize: "1rem", lineHeight: "1.5" },
	lg: { fontSize: "1.25rem", lineHeight: "1.4" },
	xl: { fontSize: "1.5rem", lineHeight: "1.3" },
	"2xl": { fontSize: "1.875rem", lineHeight: "1.2" },
	"3xl": { fontSize: "2.25rem", lineHeight: "1.15" },
	"4xl": { fontSize: "2.813rem", lineHeight: "1.1" },
	"5xl": { fontSize: "3.5rem", lineHeight: "1.05" },
	"6xl": { fontSize: "4.375rem", lineHeight: "1.05" },
	"7xl": { fontSize: "5.5rem", lineHeight: "1" },
	"8xl": { fontSize: "6.875rem", lineHeight: "1" },
	"9xl": { fontSize: "8.5rem", lineHeight: "1" },
};

const FIXTURE_LEADING: Record<string, string> = {
	"3": "0.75rem",
	"4": "1rem",
	"5": "1.25rem",
	"6": "1.5rem",
	"7": "1.75rem",
	"8": "2rem",
	"9": "2.25rem",
	"10": "2.5rem",
	none: "1",
	tight: "1.25",
	snug: "1.375",
	normal: "1.5",
	relaxed: "1.625",
	loose: "2",
};

const FIXTURE_TRACKING: Record<string, string> = {
	tighter: "-0.05em",
	tight: "-0.025em",
	normal: "0em",
	wide: "0.025em",
	wider: "0.05em",
	widest: "0.1em",
};

/**
 * Each fixture layer, by the theme keys it fills. No two layers fill one key,
 * so the order they are applied in does not matter.
 */
export const FIXTURE_LAYERS = {
	colors: { colors: FIXTURE_COLORS },
	scales: {
		breakpoints: FIXTURE_BREAKPOINTS,
		weights: FIXTURE_WEIGHTS,
		easing: FIXTURE_EASING,
		blur: FIXTURE_BLUR,
		animations: FIXTURE_ANIMATIONS,
		fluid: FIXTURE_FLUID,
	},
	typography: { text: FIXTURE_TEXT, leading: FIXTURE_LEADING, tracking: FIXTURE_TRACKING },
} as const satisfies Readonly<Record<string, Partial<ResolvedTheme>>>;

/** One family of the former default scales. */
export type FixtureLayer = keyof typeof FIXTURE_LAYERS;
