/**
 * Animation utilities — compositional enter/exit animations, the @animate
 * lookup for named keyframes, and timing control.
 */

import { BARE_VALUE } from "./build.js";
import { type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import { single, type UtilityResult } from "./result.js";
import type { SlotRegistration } from "./slots.js";
import { type Ladder, percentAsFraction, type ValueSteps } from "./ladder.js";
import { ENTER_EXIT_SAMPLES, SPIN_SAMPLES, sampled } from "./samples.js";
import { type KeywordFamily, staticTable } from "./static-table.js";
import { type Family, ladderRows, resolverRows } from "./roots/types.js";
import { NEGATIVE_STEP, negated, spacingMultiple } from "./values.js";
import { animationVariable } from "../theme/tokens/names.js";

/**
 * What each enter/exit slot holds, and its identity — what the keyframes do
 * with a slot no class wrote. `fade-in` writes `--ri-enter-opacity`,
 * `slide-out-to-left` `--ri-exit-translate-x`, and the `enter`/`exit` keyframes
 * (engine/support-blocks.ts) read every one.
 */
const MOTION_SLOTS = [
	["opacity", '"<number>"', "1"],
	["scale", '"<number>"', "1"],
	["rotate", '"<angle>"', "0deg"],
	["translate-x", '"<length-percentage>"', "0px"],
	["translate-y", '"<length-percentage>"', "0px"],
	["blur", '"<length>"', "0px"],
] as const;

type MotionSlot = (typeof MOTION_SLOTS)[number][0];
type Motion = "enter" | "exit";

/** Each motion, and the word its classes spell it with: `fade-in` enters. */
const MOTIONS = [
	["in", "enter"],
	["out", "exit"],
] as const satisfies readonly (readonly [string, Motion])[];

/** The slot one direction of the motion writes: `--ri-enter-opacity`. */
const motionSlot = (motion: Motion, name: MotionSlot) => `--ri-${motion}-${name}`;

/**
 * The enter/exit slots, each at its identity, as engine/support-blocks.ts
 * registers them: `inherits: false`, so a child's `animate-in` never starts from
 * a parent's `fade-in`.
 */
export const ANIMATION_SLOTS: readonly SlotRegistration[] = Object.freeze(
	(["enter", "exit"] as const).flatMap((motion) =>
		MOTION_SLOTS.map(([name, syntax, initial]) => ({
			name: motionSlot(motion, name),
			syntax,
			initial,
		})),
	),
);

const ANIMATION_TIMING =
	"var(--ri-anim-duration, 150ms) var(--ri-anim-easing, ease) var(--ri-anim-fill, both)";

const ANIMATION_STATICS = staticTable([
	// Named animations are theme-driven — see the @animate lookup below. `none`
	// is the CSS keyword, so it needs no keyframes; `in` and `out` trigger the
	// enter/exit keyframes the compositional slots below feed.
	{
		root: "animate",
		property: "animation",
		values: { none: "none", in: `enter ${ANIMATION_TIMING}`, out: `exit ${ANIMATION_TIMING}` },
	},
	{
		root: "animate",
		property: "animation-iteration-count",
		values: { infinite: "infinite", once: "1", twice: "2" },
	},
	{
		root: "animate-fill",
		property: "animation-fill-mode",
		values: ["none", "forwards", "backwards", "both"],
	},
	{
		root: "animate",
		property: "animation-direction",
		values: ["normal", "reverse", "alternate", "alternate-reverse"],
	},
	{ root: "animate", property: "animation-play-state", values: ["running", "paused"] },
	// Compositional enter/exit effects — each sets its slot var. None carries a
	// sign — bare `zoom-in` is a zero scale — and no static negates.
	...motionStatics("fade", "opacity", "0"),
	...motionStatics("zoom", "scale", "0"),
	...motionStatics("blur", "blur", "20px"),
]);

/**
 * `<name>-in` and `<name>-out`: one enter/exit amount, the same steps read into
 * the `enter` slot and the `exit` one. Keyword-only: no bracket.
 */
function motion(name: string, slot: MotionSlot, steps: ValueSteps): Record<string, Ladder> {
	return Object.fromEntries(
		MOTIONS.map(([direction, motion]) => [
			`${name}-${direction}`,
			{ ...steps, property: motionSlot(motion, slot), arbitrary: false },
		]),
	);
}

/** The bare `<name>-in` and `<name>-out`: a fixed amount in each slot, which no
 *  sign negates — a static. */
function motionStatics(name: string, slot: MotionSlot, bare: string): KeywordFamily[] {
	return MOTIONS.map(([direction, motion]) => ({
		root: `${name}-${direction}`,
		property: motionSlot(motion, slot),
		values: { [BARE_VALUE]: bare },
	}));
}

/** An enter/exit percentage, written as the fraction it is (`fade-in-50` is
 *  `0.5`), sampled: each space is every integer. */
const FRACTION_AMOUNT: ValueSteps = { int: percentAsFraction(), ...sampled(ENTER_EXIT_SAMPLES) };

const ANIMATION_LADDERS = {
	...motion("fade", "opacity", FRACTION_AMOUNT),
	// The sign mirrors the scale: `-zoom-in-50` grows in from -0.5.
	...motion("zoom", "scale", { ...FRACTION_AMOUNT, negate: "calc" }),
	// Bare is a fixed 30°, and the sign reverses the rotation. Unlike its
	// siblings', the bare form is a ladder keyword rather than a static, because
	// it negates: `-spin-in` is -30°.
	...motion("spin", "rotate", {
		negatable: { [BARE_VALUE]: "30deg" },
		int: "deg",
		negate: "sign",
		...sampled(SPIN_SAMPLES),
	}),
	...motion("blur", "blur", { int: "px" }),
	"animate-duration": { property: "animation-duration", int: "ms", kinds: ["duration"] },
	"animate-delay": { property: "animation-delay", int: "ms", kinds: ["duration"] },
	"animate-ease": { property: "animation-timing-function", scale: "ease", arbitrary: false },
} as const satisfies Record<string, Ladder>;

/** `animate-{name}` from `@animate`, or an arbitrary shorthand. */
function resolveAnimate(ctx: UtilityContext): UtilityResult | null {
	const { value, theme } = ctx;
	if (Object.hasOwn(theme.animations, value)) return single("animation", animationVariable(value));
	const arb = wholeCSS(ctx);
	return arb === null ? null : single("animation", arb);
}

/** Each side a slide names, the axis it moves along and the sign of that side. */
const SLIDE_SIDES: Readonly<Record<string, readonly [MotionSlot, 1 | -1]>> = Object.freeze({
	top: ["translate-y", -1],
	bottom: ["translate-y", 1],
	left: ["translate-x", -1],
	right: ["translate-x", 1],
});

/**
 * One slide root, bound to the slot it writes and the sign of its side: the
 * whole element's size bare, or a spacing multiple or arbitrary length, toward
 * the side named.
 */
function slide(slid: string, sign: 1 | -1): UtilityResolver {
	return (ctx) => {
		const { value, bare } = ctx;
		if (bare || value === "full") return single(slid, `${sign * 100}%`);
		// A multiple writes its own sign; a bracket is turned around whole.
		const step = spacingMultiple(value, sign < 0 ? NEGATIVE_STEP : undefined);
		if (step !== null) return single(slid, step);
		const arb = wholeCSS(ctx);
		return arb === null ? null : single(slid, sign < 0 ? negated(arb) : arb);
	};
}

/** `slide-in-from-{side}[-{n}]` and `slide-out-to-{side}[-{n}]`, each side in turn. */
const SLIDES: Readonly<Record<string, UtilityResolver>> = Object.freeze(
	Object.fromEntries(
		Object.entries(SLIDE_SIDES).flatMap(([side, [axis, sign]]) => [
			[`slide-in-from-${side}`, slide(motionSlot("enter", axis), sign)],
			[`slide-out-to-${side}`, slide(motionSlot("exit", axis), sign)],
		]),
	),
);

/** The animation roots and statics: `@animate` names, timing, and the enter/exit slots. */
export const ANIMATIONS: Family = {
	rows: [
		{ roots: ["animate"], resolvers: [resolveAnimate], kinds: ["animation"] },
		// The enter/exit amounts and the spins are sampled on their ladders.
		...ladderRows(ANIMATION_LADDERS),
		// The bare root slides by the element's whole size: the empty value part,
		// and a whole name the parser keeps.
		...resolverRows(SLIDES, { kinds: ["spacing"], whole: [BARE_VALUE] }),
	],
	statics: ANIMATION_STATICS,
};
