/**
 * Mask utilities — the mask-* keyword statics plus the composable gradient
 * mask-image families (linear/radial/conic, edges, axes).
 */

import { isMaskRadialSizeValue } from "../../vocabulary/family-values.js";
import { type UtilityContext, wholeCSS } from "../context.js";
import {
	MASK_STOP_POSITION,
	stopColorSlot,
	stopList,
	stopPosition,
	stopPositionSlot,
	stopSlots,
} from "../gradients.js";
import { multi, single, type UtilityResult } from "../result.js";
import { ANGLE_SAMPLES, MASK_STOP_SAMPLES, sampled } from "../samples.js";
import { layeredSlots, type SlotRegistration } from "../slots.js";
import type { Ladder } from "../ladder.js";
import { staticTable } from "../static-table.js";
import { colorReading, type Family, ladderRows, type RootRow } from "../roots/types.js";
import { STATICS_ONLY } from "../value-space.js";
import { boxes, POSITIONS, REPEATS } from "../values.js";

const BOXES = boxes("border", "padding", "content", "fill", "stroke", "view");

const MASK_STATICS = staticTable([
	{ root: "mask", property: "mask-image", values: ["none"] },
	// Mask compositing — how multiple mask layers combine
	{ root: "mask", property: "mask-composite", values: ["add", "subtract", "intersect", "exclude"] },
	{ root: "mask-clip", property: "mask-clip", values: BOXES },
	{ root: "mask", property: "mask-clip", values: { "no-clip": "no-clip" } },
	{
		root: "mask",
		property: "mask-mode",
		values: { alpha: "alpha", luminance: "luminance", match: "match-source" },
	},
	{ root: "mask-origin", property: "mask-origin", values: BOXES },
	{ root: "mask", property: "mask-position", values: POSITIONS },
	{ root: "mask", property: "mask-repeat", values: REPEATS },
	{ root: "mask", property: "mask-size", values: ["auto", "cover", "contain"] },
	{ root: "mask-type", property: "mask-type", values: ["alpha", "luminance"] },
	{ root: "mask", property: "--ri-mask-radial-shape", values: ["circle", "ellipse"] },
	{
		root: "mask-radial",
		property: "--ri-mask-radial-size",
		values: ["closest-corner", "closest-side", "farthest-corner", "farthest-side"],
	},
	{ root: "mask-radial-at", property: "--ri-mask-radial-position", values: POSITIONS },
]);

// ---------------------------------------------------------------------------
// Module-scope constants
// ---------------------------------------------------------------------------

// Composable mask images. Each gradient family reads its stops from
/** The slot a mask layer's image or stops are written into: `--ri-mask-linear`. */
const maskLayerSlot = (layer: string): string => `--ri-mask-${layer}`;

// `--ri-mask-*` custom properties so that `*-from-*` and `*-to-*` utilities
// compose — each sets only its own var plus the family's byte-identical image.
// The stop model is the background gradient's (utilities/gradients.ts), with a
// mask's own fallback: an unset `from` is opaque black. The length-percentage
// position vars rely on the @property defaults registered from MASK_SLOTS
// below; color/direction/shape/size vars carry inline fallbacks.

/** A mask layer's two stops, the colour and the position each reads. */
const maskStops = (layer: string): string =>
	stopList(maskLayerSlot(layer), [
		["from", "black"],
		["to", "transparent"],
	]);

function maskEdgeImage(direction: string, side: string): string {
	return `linear-gradient(${direction}, ${maskStops(side)})`;
}

const MASK_LINEAR_IMAGE = `linear-gradient(var(--ri-mask-linear-position, 0deg), ${maskStops("linear")})`;

const MASK_RADIAL_IMAGE = `radial-gradient(var(--ri-mask-radial-shape, ellipse) var(--ri-mask-radial-size, farthest-corner) at var(--ri-mask-radial-position, center), ${maskStops("radial")})`;

const MASK_CONIC_IMAGE = `conic-gradient(from var(--ri-mask-conic-position, 0deg), ${maskStops("conic")})`;

/** Each layer a mask gradient draws, and the image it draws there. */
const MASK_LAYER_IMAGE = Object.freeze({
	linear: MASK_LINEAR_IMAGE,
	radial: MASK_RADIAL_IMAGE,
	conic: MASK_CONIC_IMAGE,
	top: maskEdgeImage("to top", "top"),
	right: maskEdgeImage("to right", "right"),
	bottom: maskEdgeImage("to bottom", "bottom"),
	left: maskEdgeImage("to left", "left"),
});
type MaskLayer = keyof typeof MASK_LAYER_IMAGE;

/**
 * The `mask-image` every mask gradient emits: one slot per layer, intersected.
 *
 * Each family and edge writes its image into its own slot, `--ri-mask-<layer>`,
 * and emits this one byte-identical value with `mask-composite: intersect`. A
 * slot no class set holds its registered opaque default,
 * `linear-gradient(#fff, #fff)` ({@link MASK_SLOTS}), which intersects as a
 * no-op. Writing each family's image straight into
 * `mask-image` made two of them on one element replace each other —
 * `mask-t-from-50% mask-b-from-50%` faded one end only — because the rule that
 * sorted last won the property. The slots are registered `inherits: false`, so
 * a child's mask never picks up a layer its parent set.
 */
export const MASK_LAYER_SLOTS: readonly string[] = Object.freeze(
	Object.keys(MASK_LAYER_IMAGE).map((layer) => maskLayerSlot(layer)),
);
/** `mask-image`, one layer per family and edge, each always set. */
const MASK_IMAGE = layeredSlots(
	"mask-image",
	MASK_LAYER_SLOTS.map((name) => ({
		name,
		syntax: '"*"',
		initial: "linear-gradient(#fff, #fff)",
	})),
	(slot) => `var(${slot.name})`,
);

/** Where a stop sits until a class positions it: the start of the gradient, or its end. */
const STOP_POSITION_INITIAL = { from: "0%", to: "100%" } as const;

/** The layers in the order their stop positions are registered. */
const POSITION_ORDER = [
	"linear",
	"top",
	"right",
	"bottom",
	"left",
	"radial",
	"conic",
] as const satisfies readonly MaskLayer[];

/**
 * The slots the mask gradients meet on, as engine/support-blocks.ts registers
 * them.
 *
 * The layer slots: every mask gradient emits one `mask-image` intersecting all
 * seven, so a slot no class set has to be opaque (`linear-gradient(#fff, #fff)`
 * intersects as a no-op) and must not inherit — a child would otherwise draw
 * the layers its parent set.
 *
 * The stop positions: registering `0%`/`100%` lets a lone `mask-*-from-*` or
 * `mask-*-to-*` render when the opposite stop is never set, as the gradient
 * positions do.
 */
const MASK_SLOTS: readonly SlotRegistration[] = Object.freeze([
	...MASK_IMAGE.slots,
	...POSITION_ORDER.flatMap((layer) => stopSlots(maskLayerSlot(layer), STOP_POSITION_INITIAL)),
]);

/** A class's own declarations, then the layers it draws and the composition. */
function maskLayers(own: Array<[string, string]>, layers: readonly MaskLayer[]): UtilityResult {
	return multi(
		...own,
		...layers.map((layer): [string, string] => [maskLayerSlot(layer), MASK_LAYER_IMAGE[layer]]),
		[MASK_IMAGE.property, MASK_IMAGE.composed],
		["mask-composite", "intersect"],
	);
}

/**
 * The families a mask gradient stop is set on, `mask-<family>-from` and `-to`, and
 * the layers each draws: the three gradient kinds, then the four edges (one layer)
 * and the two axes (two) a mask fades across — physical sides, unlike the
 * directional families (utilities/sides.ts).
 */
const LAYERS_OF: Readonly<Record<string, readonly MaskLayer[]>> = Object.freeze({
	linear: ["linear"],
	radial: ["radial"],
	conic: ["conic"],
	t: ["top"],
	r: ["right"],
	b: ["bottom"],
	l: ["left"],
	x: ["right", "left"],
	y: ["top", "bottom"],
});

// ---------------------------------------------------------------------------
// Resolvers
// ---------------------------------------------------------------------------

/**
 * One mask stop root, `mask-<family>-<end>`, bound to the layers it draws and
 * the end of the gradient it sets: its position, in Tailwind's mask grammar
 * ({@link MASK_STOP_POSITION}), or its colour, each written to the stop's slot
 * on every layer the root draws, then the layers. A stop is a spacing step, a
 * percentage, or a colour: the positions are samples, and the space is every
 * percentage.
 *
 * The colour is asked after the position, which takes every value of its
 * grammar: what is left is a themed name or an arbitrary colour. A custom
 * property is the position's, as Tailwind reads it, the same answer `ri()`
 * gives (`isMaskStopPositionValue`): `own: "any"` leaves the colour only a
 * value that reads as one, so `mask-linear-from-(--x)/50`, a position with a
 * modifier no position takes, compiles to nothing, as it does in Tailwind, and
 * `(color:--x)/50` is the colour.
 */
function maskStop(family: string, layers: readonly MaskLayer[], end: "from" | "to"): RootRow {
	const on = (slot: (prefix: string) => string, value: string) =>
		maskLayers(
			layers.map((layer): [string, string] => [slot(maskLayerSlot(layer)), value]),
			layers,
		);
	return {
		roots: [`mask-${family}-${end}`],
		resolvers: [
			stopPosition(MASK_STOP_POSITION, (at) => on((prefix) => stopPositionSlot(prefix, end), at)),
			colorReading({
				property: (color) => on((prefix) => stopColorSlot(prefix, end), color),
				own: "any",
			}),
		],
		kinds: ["spacing"],
		samples: MASK_STOP_SAMPLES,
	};
}

/** `mask-*-from-*` / `mask-*-to-*`: every family's two stops ({@link LAYERS_OF}), in turn. */
const MASK_STOP_ROWS: readonly RootRow[] = Object.entries(LAYERS_OF).flatMap(([family, layers]) =>
	(["from", "to"] as const).map((end) => maskStop(family, layers, end)),
);

/** Every `mask-*-from` / `mask-*-to` root, each family's two in turn. */
export const MASK_STOP_ROOT_NAMES: readonly string[] = Object.freeze(
	MASK_STOP_ROWS.flatMap(({ roots }) => roots),
);

/** `mask-radial-[<size>]` sets the size var; `mask-radial-[<value>]` is a full image. */
function resolveMaskRadial(ctx: UtilityContext): UtilityResult | null {
	const arb = wholeCSS(ctx);
	if (arb === null) return null;
	if (isMaskRadialSizeValue(ctx.parts)) return single("--ri-mask-radial-size", arb);
	return single("mask-image", `radial-gradient(${arb})`);
}

/** `mask-linear-<n>` / `mask-conic-<n>`: the gradient's angle, in degrees or
 *  arbitrary, which a leading `-` turns around. */
const maskAngle = (layer: "linear" | "conic"): Ladder => ({
	property: (angle) => maskLayers([[`--ri-mask-${layer}-position`, angle]], [layer]),
	int: "deg",
	negate: "calc",
	...sampled(ANGLE_SAMPLES),
});

const MASK_LADDERS = {
	// Bare image: mask-[<value>] / mask-(<custom-property>)
	mask: { property: "mask-image" },
	"mask-position": { property: "mask-position" },
	"mask-size": { property: "mask-size" },
	"mask-linear": maskAngle("linear"),
	"mask-conic": maskAngle("conic"),
} as const satisfies Record<string, Ladder>;

/** The mask roots and statics. */
export const MASKS: Family = {
	rows: [
		...ladderRows(MASK_LADDERS),
		{ roots: ["mask-radial"], resolvers: [resolveMaskRadial], kinds: STATICS_ONLY },
		...MASK_STOP_ROWS,
	],
	statics: MASK_STATICS,
	support: [
		{
			// Any mask slot, the unregistered shape, size and colour stops included:
			// they are read by the same `mask-image` the registered layers compose.
			id: "mask",
			registrations: MASK_SLOTS,
			test: (css) => css.includes("--ri-mask-"),
		},
	],
};
