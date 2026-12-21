/**
 * Transform utilities — translate, rotate, scale, skew, perspective,
 * transform-origin, zoom — plus the transform-* statics.
 *
 * Every axis is a ladder (utilities/ladder.ts): the angles and scales differ
 * only in the slot they write and the unit they append, and the translations
 * in whether a percentage is legal on the axis.
 */

import { axes, fallbackSlots, optionalSlots, type SlotRegistration, writeSlot } from "../slots.js";
import type { Ladder, ValueSteps } from "../ladder.js";
import {
	AXIS_ROTATION_SAMPLES,
	ROTATION_SAMPLES,
	SCALE_SAMPLES,
	sampled,
	TRANSLATION_SAMPLES,
} from "../samples.js";
import { staticTable } from "../static-table.js";
import { type Family, ladderRows } from "../roots/types.js";
import { boxes, POSITIONS } from "../values.js";

// Composable `transform` (rotate-x/y/z + skew-x/y). Each utility sets its slot
// var and emits this. An unset slot falls back to nothing, so with no slot set
// the whole value is empty — invalid at computed-value time, which makes it
// `none`. Identity functions (`rotateX(0)`) would be valid instead, and a
// computed transform that is not `none` makes the element the containing block
// for its `position: fixed` descendants: a `fixed inset-0` modal under a bare
// `transform` wrapper would be positioned against the wrapper. Tailwind's
// fallbacks are empty for the same reason.
const TRANSFORM = optionalSlots("transform", [
	"--ri-rotate-x",
	"--ri-rotate-y",
	"--ri-rotate-z",
	"--ri-skew-x",
	"--ri-skew-y",
]);

/**
 * The translate axes' slots, `0px` where no class moved the element along one.
 * The Z axis takes lengths only ({@link TRANSLATION_Z}).
 */
const TRANSLATE_AXES = {
	x: { name: "--ri-translate-x", syntax: '"<length-percentage>"', initial: "0px" },
	y: { name: "--ri-translate-y", syntax: '"<length-percentage>"', initial: "0px" },
	z: { name: "--ri-translate-z", syntax: '"<length>"', initial: "0px" },
} as const satisfies Record<string, SlotRegistration>;

/**
 * The scale axes' slots, `1` where no class scaled along one. `scale-95` writes
 * `95%`, so a percentage is in the syntax: a value outside it is invalid at
 * computed-value time, and the browser silently takes the initial `1`.
 */
const SCALE_AXES = {
	x: { name: "--ri-scale-x", syntax: '"<number> | <percentage>"', initial: "1" },
	y: { name: "--ri-scale-y", syntax: '"<number> | <percentage>"', initial: "1" },
	z: { name: "--ri-scale-z", syntax: '"<number> | <percentage>"', initial: "1" },
} as const satisfies Record<string, SlotRegistration>;

/** A family's axes as a chain reads them, each at its registered identity. */
const readAxes = (slots: readonly SlotRegistration[]) =>
	slots.map(({ name, initial }): [string, string] => [name, initial ?? ""]);

// The two- and three-axis `translate` shorthands. `translate-3d` emits the
// second with no axis of its own, the way `transform` emits the composed chain —
// it opts the element into the Z axis so a later `translate-z-*` composes
// instead of replacing. The inline fallback is `0` rather than the registered
// `0px`: either is the identity.
const TRANSLATE_PLANAR = [TRANSLATE_AXES.x, TRANSLATE_AXES.y];
const TRANSLATE = fallbackSlots(
	"translate",
	TRANSLATE_PLANAR.map(({ name }) => [name, "0"]),
	TRANSLATE_PLANAR,
);
const TRANSLATE_3D = fallbackSlots(
	"translate",
	Object.values(TRANSLATE_AXES).map(({ name }) => [name, "0"]),
	Object.values(TRANSLATE_AXES),
);

// Every per-axis scale sets its own `--ri-scale-{axis}` and emits the same
// shorthand reading those vars, so cascade order is irrelevant and disjoint var
// keys let the merge keep `scale-x-50 scale-y-75` as two composing classes. The
// registration supplies the `1` initial value for axes the user didn't touch.
const SCALE_PLANAR = [SCALE_AXES.x, SCALE_AXES.y];
const SCALE = fallbackSlots("scale", readAxes(SCALE_PLANAR), SCALE_PLANAR);
const SCALE_3D = fallbackSlots(
	"scale",
	readAxes(Object.values(SCALE_AXES)),
	Object.values(SCALE_AXES),
);

/**
 * The translate and scale axes, as engine/support-blocks.ts registers them:
 * the slots the three-axis chains read. The identity each holds unset lets a
 * single-axis class like `-translate-x-full` or `scale-y-50` produce a valid
 * shorthand when the other axes are never set, and makes each axis animatable
 * on its own; the inline fallbacks carry the same identity in a browser without
 * `@property`.
 */
const TRANSFORM_AXIS_SLOTS: readonly SlotRegistration[] = Object.freeze([
	...TRANSLATE_3D.slots,
	...SCALE_3D.slots,
]);

const TRANSFORM_STATICS = staticTable([
	// Bare `transform` and `transform-cpu` are the same declaration — upstream
	// emits them byte-identically; `-cpu` is the v3-era spelling kept as the
	// explicit opposite of `-gpu`. Do not "dedupe" the pair away.
	{
		root: "transform",
		property: "transform",
		values: {
			"": TRANSFORM.composed,
			none: "none",
			gpu: `translateZ(0) ${TRANSFORM.composed}`,
			cpu: TRANSFORM.composed,
		},
	},
	{ root: "transform", property: "transform-style", values: { flat: "flat", "3d": "preserve-3d" } },
	{
		root: "transform",
		property: "transform-box",
		values: boxes("content", "border", "fill", "stroke", "view"),
	},
	{
		root: "translate",
		property: "translate",
		values: { none: "none", "3d": TRANSLATE_3D.composed },
	},
	{ root: "rotate", property: "rotate", values: ["none"] },
	{ root: "scale", property: "scale", values: { none: "none", "3d": SCALE_3D.composed } },
	{ root: "perspective", property: "perspective", values: ["none"] },
	{ root: "origin", property: "transform-origin", values: POSITIONS },
]);

// ---------------------------------------------------------------------------
// Ladders
// ---------------------------------------------------------------------------

/**
 * A translation: a percentage of the element's own size (`full`, a fraction),
 * a step on the spacing scale, or an arbitrary value, every one negated by the
 * sign. The fraction table is the shared one, so `translate-x-1/3` and `w-1/3`
 * agree on what a third is.
 */
const TRANSLATION: ValueSteps = {
	negatable: { full: "100%" },
	fraction: true,
	spacing: true,
	negate: "calc",
};

/**
 * The Z axis takes lengths only. `--ri-translate-z` is registered
 * `syntax: "<length>"` ({@link TRANSLATE_AXES}), so a percentage
 * there is invalid at computed-value time and the browser silently substitutes
 * the registered `0px`, so `translate-z-full` would be a rule that could not do
 * anything. Tailwind gives the Z axis no percentage values either.
 */
const TRANSLATION_Z: ValueSteps = { spacing: true, negate: "calc" };

/** What a planar translation is offered: the fractions as samples, and the spacing scale. */
const TRANSLATION_SAMPLED = sampled(TRANSLATION_SAMPLES, ["spacing"]);

/** An angle: a bare number is degrees and writes its sign; a bracket is
 *  multiplied. Numbers are the decimal grammar — read with a bare `Number()`,
 *  `rotate-Infinity` would compile to `rotate: Infinitydeg`. */
const ANGLE: ValueSteps = { decimal: "deg", negate: "sign" };

/** A scale factor: a bare number is a percentage, multiplied under the sign. */
const FACTOR: ValueSteps = { decimal: "%", negate: "calc" };

/** A transform slot's value: the slot's function around the class's value. */
const transformFunction =
	(fn: string) =>
	(expr: string): string =>
		`${fn}(${expr})`;

/** `scale-{n}`: both planar axes at once; `scale-x/y-{n}` one; `scale-z-{n}`
 *  opts into all three. */
const { scale: SCALE_BOTH, ...SCALE_AXIS_LADDERS } = axes(
	"scale",
	SCALE,
	{ x: { slot: SCALE_AXES.x.name }, y: { slot: SCALE_AXES.y.name } },
	{ ...FACTOR, ...sampled(SCALE_SAMPLES) },
	{
		axis: sampled(SCALE_SAMPLES),
		z: { slot: SCALE_AXES.z.name, chain: SCALE_3D },
	},
);

const TRANSFORM_LADDERS = {
	// The perspective keywords are fixed here: no theme scale names them, so a
	// theme can neither replace nor extend them.
	perspective: {
		property: "perspective",
		keywords: {
			dramatic: "100px",
			near: "300px",
			normal: "500px",
			midrange: "800px",
			distant: "1200px",
		},
		int: "px",
	},
	"perspective-origin": { property: "perspective-origin", keywords: POSITIONS },
	// transform-(--c) / transform-[v]: a literal transform that overrides the composition.
	transform: { property: "transform" },
	origin: { property: "transform-origin" },
	zoom: { property: "zoom", int: "%", kinds: ["percent"] },
	// `translate-{n}` writes both axes; `translate-x/y-{n}` one; `translate-z-{n}`
	// the Z axis, lengths only. The fractions are samples, beside the spacing
	// scale.
	...axes(
		"translate",
		TRANSLATE,
		{ x: { slot: TRANSLATE_AXES.x.name }, y: { slot: TRANSLATE_AXES.y.name } },
		{ ...TRANSLATION, ...TRANSLATION_SAMPLED },
		{
			axis: TRANSLATION_SAMPLED,
			z: { slot: TRANSLATE_AXES.z.name, chain: TRANSLATE_3D, steps: TRANSLATION_Z },
		},
	),
	// `rotate-{n}` is the `rotate` property; `rotate-x/y/z-{n}` a transform slot.
	rotate: { property: "rotate", ...ANGLE, ...sampled(ROTATION_SAMPLES) },
	"rotate-x": axisAngle("rotate-x", "rotateX"),
	"rotate-y": axisAngle("rotate-y", "rotateY"),
	"rotate-z": axisAngle("rotate-z", "rotateZ"),
	// `skew-{n}` writes both axes; `skew-x/y-{n}` one.
	...axes(
		"skew",
		TRANSFORM,
		{
			x: { slot: "--ri-skew-x", write: transformFunction("skewX") },
			y: { slot: "--ri-skew-y", write: transformFunction("skewY") },
		},
		{ ...ANGLE, ...sampled(ROTATION_SAMPLES) },
		{ axis: sampled(AXIS_ROTATION_SAMPLES) },
	),
	// The planar axes, then both at once: the order the generated root names
	// list them in.
	...SCALE_AXIS_LADDERS,
	scale: SCALE_BOTH,
} as const satisfies Record<string, Ladder>;

/** A rotation about one axis: its transform slot, sampled by axis angles. */
function axisAngle(slot: string, fn: string): Ladder {
	return {
		property: (expr) => writeSlot(TRANSFORM, `--ri-${slot}`, transformFunction(fn)(expr)),
		...ANGLE,
		...sampled(AXIS_ROTATION_SAMPLES),
	};
}

/** The transform roots and statics. */
export const TRANSFORMS: Family = {
	rows: ladderRows(TRANSFORM_LADDERS),
	statics: TRANSFORM_STATICS,
	support: [
		{
			// Any translate or scale slot. The prefixes leave out
			// `--ri-enter-translate-` and `--ri-exit-translate-`, which the
			// animation keyframes read.
			id: "transform-axis",
			registrations: TRANSFORM_AXIS_SLOTS,
			test: (css) => css.includes("--ri-translate-") || css.includes("--ri-scale-"),
		},
		// The `transform` chain, the same shape as the filter chains: left
		// unregistered, a parent's `rotate-x-12` rotates a child whose only
		// transform class is `skew-x-6`.
		{ id: "transform", registrations: TRANSFORM.slots },
	],
};
