/**
 * Background utilities — the gradients (`bg-linear-*`, `bg-conic-*`,
 * `bg-radial-*`) and their stops (`from-*`, `via-*`, `to-*`), the arbitrary
 * position and size, and the `bg-*` keyword statics. The background's colour
 * and image are the colour family's (utilities/color.ts); the stop and
 * direction model is shared with the mask gradients (utilities/gradients.ts).
 */

import type { ColorTarget } from "./color.js";
import type { UtilityContext, UtilityResolver } from "./context.js";
import {
	BACKGROUND_STOPS,
	GRADIENT_STOP_POSITION,
	gradient,
	gradientDirection,
	resolveInterpolation,
	type StopEnd,
	stopColorSlot,
	stopList,
	stopPosition,
	stopPositionSlot,
} from "./gradients.js";
import type { Ladder } from "./ladder.js";
import { multi, single, type UtilityResult } from "./result.js";
import { staticTable } from "./static-table.js";
import { ANGLE_SAMPLES } from "./samples.js";
import { colorReading, type Family, ladderRows, PARENT, type RootRow } from "./roots/types.js";
import { STATICS_ONLY } from "./value-space.js";
import { BLEND_MODES, boxes, POSITIONS, REPEATS } from "./values.js";

// ---------------------------------------------------------------------------
// Gradients
// ---------------------------------------------------------------------------

const { prefix: STOPS } = BACKGROUND_STOPS;

// Gradient stops composition — flat values with no nested var() fallback commas.
// --ri-gradient-stops holds the complete argument list for the gradient function,
// including the direction. This avoids commas inside var() fallbacks which some
// CSS processors (Vite, esbuild) incorrectly strip.
const GRADIENT_STOPS_2 = `var(--ri-gradient-position), ${stopList(STOPS, [
	["from", "transparent"],
	["to", "transparent"],
])}`;

const GRADIENT_STOPS_3 = `var(--ri-gradient-position), ${stopList(STOPS, [
	["from", "transparent"],
	["via"],
	["to", "transparent"],
])}`;

/** The stop list each stop re-emits: a middle stop draws three stops, an end two. */
const STOP_LIST: Readonly<Record<StopEnd, string>> = {
	from: GRADIENT_STOPS_2,
	via: GRADIENT_STOPS_3,
	to: GRADIENT_STOPS_2,
};

/**
 * One gradient stop's readings, for its row (`BACKGROUNDS`, below): its position,
 * written to its position slot, and its colour, written to its colour slot with
 * the stop list that reads it. The position is asked first; the colour reads
 * the value as a gradient stop's, so a `color:` hint — and an unhinted custom
 * property — is the colour.
 */
export interface StopReadings {
	readonly position: UtilityResolver;
	readonly color: ColorTarget;
}

function backgroundStop(end: StopEnd): StopReadings {
	return {
		position: stopPosition(GRADIENT_STOP_POSITION, (at) =>
			single(stopPositionSlot(STOPS, end), at),
		),
		color: {
			property: (color) =>
				multi([stopColorSlot(STOPS, end), color], ["--ri-gradient-stops", STOP_LIST[end]]),
			own: "gradient-stop",
		},
	};
}

/** `from-*`, `via-*`, `to-*`, each bound to its stop: a position, or a colour. */
const GRADIENT_STOPS: Readonly<Record<StopEnd, StopReadings>> = Object.freeze({
	from: backgroundStop("from"),
	via: backgroundStop("via"),
	to: backgroundStop("to"),
});

const LINEAR_IMAGE = "linear-gradient(var(--ri-gradient-stops))";

const GRADIENT_DIRS: Readonly<Record<string, string>> = Object.freeze({
	t: "to top",
	tr: "to top right",
	r: "to right",
	br: "to bottom right",
	b: "to bottom",
	bl: "to bottom left",
	l: "to left",
	tl: "to top left",
});

/** `bg-linear-to-{dir}[/{interpolation}]`. A direction has no negative: the
 *  root is not a negatable one. */
function resolveLinearDirection({ base, modifier }: UtilityContext): UtilityResult | null {
	const interpolation = resolveInterpolation(modifier);
	if (!Object.hasOwn(GRADIENT_DIRS, base) || interpolation === null) return null;
	return gradient(`${GRADIENT_DIRS[base]}${interpolation}`, LINEAR_IMAGE);
}

/** `bg-linear-{angle}`, `bg-linear-[arbitrary]`, each with an optional
 *  `/interpolation`; `-bg-linear-45` and `-bg-linear-[45deg]` negate. */
const resolveLinear = gradientDirection({
	image: LINEAR_IMAGE,
	angle: "",
	signedBracket: true,
});

/** `bg-conic`, `bg-conic-{angle}` (from that angle) and `bg-conic-[arbitrary]`;
 *  the integer angle is the only form `-bg-conic-*` has. */
const resolveConic = gradientDirection({
	image: "conic-gradient(var(--ri-gradient-stops))",
	angle: "from ",
	bare: true,
});

/** `bg-radial` and `bg-radial-[arbitrary]`: no angle, and no negative. */
const resolveRadial = gradientDirection({
	image: "radial-gradient(var(--ri-gradient-stops))",
	bare: true,
});

// ---------------------------------------------------------------------------
// Ladders and keyword statics
// ---------------------------------------------------------------------------

/** `bg-position-[v]`, `bg-size-[v]`: arbitrary only — the keyword positions and
 *  sizes are statics of the `bg` root. */
const BACKGROUND_LADDERS = {
	"bg-position": { property: "background-position" },
	"bg-size": { property: "background-size" },
} as const satisfies Record<string, Ladder>;

/**
 * The `bg-*` keyword classes. The `bg` root asks them *after* its colour, so a
 * theme colour that happens to share a keyword name — a colour called `fixed` —
 * wins `bg-fixed`.
 */
const BACKGROUND_STATICS = staticTable(
	[
		{ root: "bg", property: "background-size", values: ["cover", "contain", "auto"] },
		{ root: "bg", property: "background-position", values: POSITIONS },
		{ root: "bg", property: "background-repeat", values: REPEATS },
		{ root: "bg", property: "background-attachment", values: ["fixed", "local", "scroll"] },
		{
			root: "bg-clip",
			property: "background-clip",
			values: { ...boxes("border", "padding", "content"), text: "text" },
		},
		{
			root: "bg-origin",
			property: "background-origin",
			values: boxes("border", "padding", "content"),
		},
		{ root: "bg-blend", property: "background-blend-mode", values: BLEND_MODES },
		// Background none (image only — v4; not the `background` shorthand)
		{ root: "bg", property: "background-image", values: ["none"] },
	],
	{
		// Clears the middle stop.
		"via-none": multi(
			[stopColorSlot(STOPS, "via"), "initial"],
			["--ri-gradient-stops", GRADIENT_STOPS_2],
		),
	},
);

/**
 * The background roots: the arbitrary position and size, the gradients and
 * their stops. The roots a colour shares with another family, `bg` among them,
 * are in the contested section (roots/contested.ts).
 */
export const BACKGROUNDS: Family = {
	rows: [
		...ladderRows(BACKGROUND_LADDERS),
		{
			roots: ["bg-linear-to"],
			resolvers: [resolveLinearDirection],
			kinds: STATICS_ONLY,
			whole: Object.keys(GRADIENT_DIRS),
		},
		// A theme colour named `linear`, `conic` or `radial` is asked first:
		// `bg-linear-500` is that colour's stop before it is a 500° angle.
		// The `bg` row is read at that position, against `bg`.
		//
		// A gradient's `/modifier` is its interpolation method, past a value
		// (`bg-linear-45/oklab`) and on the two that have a bare form (`bg-conic/srgb`).
		// The two with an angle negate it.
		{
			roots: ["bg-linear"],
			resolvers: [PARENT, resolveLinear],
			kinds: STATICS_ONLY,
			samples: ANGLE_SAMPLES,
			negates: true,
			valueModifier: true,
		},
		{
			roots: ["bg-conic"],
			resolvers: [PARENT, resolveConic],
			kinds: ["int"],
			negates: true,
			bareModifier: true,
			valueModifier: true,
		},
		{
			roots: ["bg-radial"],
			resolvers: [PARENT, resolveRadial],
			kinds: STATICS_ONLY,
			bareModifier: true,
			valueModifier: true,
		},
		// A stop's position, then its colour, which reads the value as a stop's.
		...Object.entries(GRADIENT_STOPS).map(
			([root, { position, color }]): RootRow => ({
				roots: [root],
				resolvers: [position, colorReading(color)],
			}),
		),
	],
	statics: BACKGROUND_STATICS,
};
