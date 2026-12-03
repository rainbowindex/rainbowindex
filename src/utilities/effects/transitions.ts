/**
 * Transition & timing utilities — the transition-* statics plus the opacity,
 * duration, delay, ease and arbitrary transition-property ladders.
 */

import { multi, single, type UtilityResult } from "../result.js";
import type { Ladder } from "../ladder.js";
import { staticTable } from "../static-table.js";
import { type Family, ladderRows } from "../roots/types.js";

/** What every `transition*` class times its properties with. */
function transition(properties: string): UtilityResult {
	return multi(
		["transition-property", properties],
		["transition-timing-function", "cubic-bezier(0.4, 0, 0.2, 1)"],
		["transition-duration", "150ms"],
	);
}

const COLOR_PROPERTIES =
	"color, background-color, border-color, outline-color, text-decoration-color, fill, stroke, --ri-gradient-from, --ri-gradient-via, --ri-gradient-to";

const TRANSITION_STATICS = staticTable(
	[
		{
			root: "transition",
			property: "transition-behavior",
			values: { normal: "normal", discrete: "allow-discrete" },
		},
	],
	{
		transition: transition(
			`${COLOR_PROPERTIES}, opacity, box-shadow, transform, translate, scale, rotate, filter, -webkit-backdrop-filter, backdrop-filter, display, content-visibility, overlay, pointer-events`,
		),
		"transition-all": transition("all"),
		"transition-colors": transition(COLOR_PROPERTIES),
		"transition-opacity": transition("opacity"),
		"transition-shadow": transition("box-shadow"),
		"transition-transform": transition("transform, translate, scale, rotate"),
		"transition-none": single("transition-property", "none"),
	},
);

/**
 * `duration-*` and `delay-*` time a transition and nothing else, as in Tailwind.
 *
 * An `animation-duration`/`animation-delay` beside the transition property
 * would never reach an animation: a rule sorts by its first property, so
 * `transition-duration` and `transition-delay` put these classes ahead of the
 * `animation` shorthand that every `animate-*` class emits, and the shorthand
 * resets both.
 *
 * `animate-duration-*` and `animate-delay-*` are how an animation is timed
 * (utilities/animations.ts): they sort after the shorthand, so they win.
 */
const TRANSITION_LADDERS = {
	opacity: { property: "opacity", scale: "opacity", int: "%", kinds: ["opacity", "percent"] },
	// A theme entry named `initial` replaces the built-in keyword rather than
	// losing to it — same theme-first order as every named scale (RI-1124).
	duration: {
		property: "transition-duration",
		scale: "duration",
		keywords: { initial: "initial" },
		int: "ms",
		kinds: ["duration", "int"],
	},
	delay: { property: "transition-delay", int: "ms", kinds: ["duration", "int"] },
	ease: {
		property: "transition-timing-function",
		scale: "ease",
		keywords: { linear: "linear", initial: "initial" },
	},
	transition: { property: transition },
} as const satisfies Record<string, Ladder>;

/** The transition roots and statics. */
export const TRANSITIONS: Family = {
	rows: ladderRows(TRANSITION_LADDERS),
	statics: TRANSITION_STATICS,
};
