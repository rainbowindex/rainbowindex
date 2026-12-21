/**
 * Background utilities — the gradients (`bg-linear-*`, `bg-conic-*`,
 * `bg-radial-*`), their directions and interpolation, their stops (`from-*`,
 * `via-*`, `to-*`), the arbitrary position and size, and the `bg-*` keyword
 * statics. The stop model is shared with the mask gradients
 * (utilities/gradients.ts).
 */

import { trimCSSWhitespace } from "../css/whitespace.js";
import { readAngleDegrees } from "../css/numbers.js";
import { isGradientPositionValue } from "../vocabulary/family-values.js";
import { readBracketAfterSlash } from "../vocabulary/rule-text.js";
import { INTEGER_RE, NON_COLOR_TYPES } from "../vocabulary/value-types.js";
import { type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import {
	BACKGROUND_STOPS,
	GRADIENT_SLOTS,
	type StopEnd,
	type StopPosition,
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
import { BLEND_MODES, boxes, POSITIONS, REPEATS, type StepReading, signed } from "./values.js";

// ---------------------------------------------------------------------------
// Stops
// ---------------------------------------------------------------------------

const { prefix: STOPS } = BACKGROUND_STOPS;

/** The slot a gradient's direction lands in, which its stop list reads first. */
const GRADIENT_POSITION = "--ri-gradient-position";

// Gradient stops composition — flat values with no nested var() fallback commas.
/** The slot that holds a gradient function's whole argument list. */
const GRADIENT_STOPS = "--ri-gradient-stops";

// --ri-gradient-stops holds the complete argument list for the gradient function,
// including the direction. This avoids commas inside var() fallbacks which some
// CSS processors (Vite, esbuild) incorrectly strip.
const GRADIENT_STOPS_2 = `var(${GRADIENT_POSITION}), ${stopList(STOPS, [
	["from", "transparent"],
	["to", "transparent"],
])}`;

const GRADIENT_STOPS_3 = `var(${GRADIENT_POSITION}), ${stopList(STOPS, [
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
 * A background stop's position: an integer percentage up to 100, as written
 * (`from-10%`), or an arbitrary value of a position's type. Anything else is the
 * colour, a custom property unhinted among them.
 */
const GRADIENT_STOP_POSITION: StopPosition = (ctx) => {
	const { value, parts } = ctx;
	if (!isGradientPositionValue(value, parts)) return null;
	if (value.endsWith("%")) return `${Number(value.slice(0, -1))}%`;
	return wholeCSS(ctx);
};

/**
 * One gradient stop's root — `from`, `via` or `to` — reading its position,
 * written to its position slot, then its colour, written to its colour slot
 * with the stop list that reads it. The colour reads the value as a gradient
 * stop's, so a `color:` hint — and an unhinted custom property — is the colour.
 */
function backgroundStop(end: StopEnd): RootRow {
	return {
		roots: [end],
		resolvers: [
			stopPosition(GRADIENT_STOP_POSITION, (at) => single(stopPositionSlot(STOPS, end), at)),
			colorReading({
				property: (color) =>
					multi([stopColorSlot(STOPS, end), color], [GRADIENT_STOPS, STOP_LIST[end]]),
				own: NON_COLOR_TYPES["gradient-stop"],
			}),
		],
	};
}

// ---------------------------------------------------------------------------
// Directions
// ---------------------------------------------------------------------------

/** The color interpolation method a gradient's `/modifier` names. */
const INTERPOLATION_METHODS: Readonly<Record<string, string>> = Object.freeze({
	oklab: " in oklab",
	oklch: " in oklch",
	srgb: " in srgb",
	hsl: " in hsl",
	longer: " in oklch longer hue",
	shorter: " in oklch shorter hue",
	increasing: " in oklch increasing hue",
	decreasing: " in oklch decreasing hue",
});

/**
 * The interpolation a gradient's `/modifier` names, with a leading space; ""
 * for no modifier, or one that names no method (`/zzz` is ignored). Null
 * refuses the class: a bracket that does not read as written —
 * `/[in_(]`, `/[50%;color:red]` — is not emitted without the part it lost, the
 * way an alpha is not (utilities/modifier.ts).
 */
function resolveInterpolation(modifier: string | null): string | null {
	if (modifier === null) return "";
	if (Object.hasOwn(INTERPOLATION_METHODS, modifier)) return INTERPOLATION_METHODS[modifier];
	if (!modifier.startsWith("[")) return "";
	const arbitrary = readBracketAfterSlash(modifier);
	return arbitrary === null ? null : ` ${arbitrary}`;
}

/** The gradient's position slot and the image that reads it. */
function gradient(position: string, image: string): UtilityResult {
	return multi([GRADIENT_POSITION, position], ["background-image", image]);
}

/** What distinguishes one gradient direction root from another. */
interface GradientDirection {
	/** The image the root draws, reading the stop list. */
	readonly image: string;
	/**
	 * What an integer angle is written after (`45` is `45deg`): `""` for a
	 * linear gradient, `from ` for a conic one, absent for a root with no angle
	 * (a radial gradient).
	 */
	readonly angle?: "" | "from ";
	/**
	 * Whether a literal bracket angle negates under a `-`, as an integer does:
	 * `-bg-linear-[45deg]` is `calc(45deg * -1)`. Every other arbitrary
	 * position — a direction, a custom property of unknown type, a whole conic
	 * position — has no negative, as in Tailwind.
	 */
	readonly signedBracket?: true;
	/**
	 * Whether the bare root draws the image (`bg-conic`, `bg-conic/oklab`): a
	 * conic and a radial gradient have a bare form, a linear one has none.
	 */
	readonly bare?: true;
}

/**
 * A gradient direction root: its `/interpolation`, then the bare form, an
 * integer angle, or an arbitrary position, each signed the one way the row
 * says ({@link signed}) — an angle multiplied, the rest refused under a `-`.
 */
function gradientDirection({
	image,
	angle,
	signedBracket,
	bare,
}: GradientDirection): UtilityResolver {
	return (ctx) => {
		const interpolation = resolveInterpolation(ctx.modifier);
		if (interpolation === null) return null;
		if (bare && ctx.bare) {
			if (ctx.negative) return null;
			return interpolation
				? gradient(trimCSSWhitespace(interpolation), image)
				: single("background-image", image);
		}
		const position = directionPosition(ctx, angle, signedBracket === true);
		if (position === null) return null;
		const css = signed(position.reading, ctx.negative);
		return css === null ? null : gradient(`${position.after}${css}${interpolation}`, image);
	};
}

/**
 * A direction root's position, unsigned, and what it is written after: an
 * integer angle after the root's angle prefix (`from 45deg`), or a bracket as
 * written.
 */
function directionPosition(
	{ base, css }: UtilityContext,
	angle: GradientDirection["angle"],
	signedBracket: boolean,
): { readonly reading: StepReading; readonly after: string } | null {
	if (angle !== undefined && INTEGER_RE.test(base)) {
		return { reading: { css: `${base}deg`, form: "calc" }, after: angle };
	}
	if (css === null) return null;
	const form = signedBracket && readAngleDegrees(css) !== null ? "calc" : "refuse";
	return { reading: { css, form }, after: "" };
}

const LINEAR_IMAGE = `linear-gradient(var(${GRADIENT_STOPS}))`;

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
	image: `conic-gradient(var(${GRADIENT_STOPS}))`,
	angle: "from ",
	bare: true,
});

/** `bg-radial` and `bg-radial-[arbitrary]`: no angle, and no negative. */
const resolveRadial = gradientDirection({
	image: `radial-gradient(var(${GRADIENT_STOPS}))`,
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
		"via-none": multi([stopColorSlot(STOPS, "via"), "initial"], [GRADIENT_STOPS, GRADIENT_STOPS_2]),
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
		...(["from", "via", "to"] as const).map((end) => backgroundStop(end)),
	],
	statics: BACKGROUND_STATICS,
	support: [
		{
			// A gradient image built directly wants its stop positions too.
			id: "gradient",
			registrations: GRADIENT_SLOTS,
			test: (css) =>
				css.includes("--ri-gradient-") ||
				css.includes("linear-gradient(") ||
				css.includes("radial-gradient(") ||
				css.includes("conic-gradient("),
		},
	],
};
