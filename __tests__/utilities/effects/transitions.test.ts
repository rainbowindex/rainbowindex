/**
 * The transition statics, `duration-*`, `delay-*`, `ease-*` and `opacity-*`:
 * src/utilities/effects/transitions.ts.
 */

import { describe, expect, it } from "vitest";
import { TRANSITIONS } from "../../../src/utilities/effects/transitions.js";
import { compileClasses } from "../../helpers/engine/rules.js";
import { emits, everyStatic } from "../../helpers/engine/emits.js";
import { themeOf } from "../../helpers/engine/theme.js";

/** What every transition-property static writes beside the property list. */
const TIMING = {
	"transition-timing-function": "cubic-bezier(0.4, 0, 0.2, 1)",
	"transition-duration": "150ms",
};

/** The properties `transition-colors` animates: Tailwind v4's set, gradient stop slots included. */
const COLORS =
	"color, background-color, border-color, outline-color, text-decoration-color, fill, stroke, --ri-gradient-from, --ri-gradient-via, --ri-gradient-to";

describe("every static the family's table lists", () => {
	everyStatic(TRANSITIONS.statics ?? {});
});

describe("transition statics", () => {
	emits([
		// Bare `transition`: the colours plus opacity, shadows, the individual
		// transforms, filters and the discrete properties v4 added.
		[
			"transition",
			{
				"transition-property": `${COLORS}, opacity, box-shadow, transform, translate, scale, rotate, filter, -webkit-backdrop-filter, backdrop-filter, display, content-visibility, overlay, pointer-events`,
				...TIMING,
			},
		],
		["transition-colors", { "transition-property": COLORS, ...TIMING }],
		[
			"transition-transform",
			{ "transition-property": "transform, translate, scale, rotate", ...TIMING },
		],
		["transition-all", { "transition-property": "all", ...TIMING }],
		["transition-discrete", { "transition-behavior": "allow-discrete" }],
		["transition-normal", { "transition-behavior": "normal" }],
	]);
});

describe("duration-*, delay-* and ease-* time a transition only", () => {
	const timing = themeOf("@duration { slow: 400ms; }\n@ease { in: cubic-bezier(0.4, 0, 1, 1); }");

	// Each writes its one property, and no animation property beside it.
	emits(
		(
			[
				["duration-300", "transition-duration", "300ms"],
				["duration-500", "transition-duration", "500ms"],
				["duration-slow", "transition-duration", "400ms"],
				["duration-initial", "transition-duration", "initial"],
				["duration-[2s]", "transition-duration", "2s"],
				["delay-150", "transition-delay", "150ms"],
				["delay-300", "transition-delay", "300ms"],
				["delay-[150ms]", "transition-delay", "150ms"],
				["ease-in", "transition-timing-function", "cubic-bezier(0.4, 0, 1, 1)"],
				["ease-initial", "transition-timing-function", "initial"],
				[
					"ease-[cubic-bezier(0.1,0.2,0.3,0.4)]",
					"transition-timing-function",
					"cubic-bezier(0.1,0.2,0.3,0.4)",
				],
			] as const
		).map(([cls, property, value]) => [cls, { [property]: value }] as const),
		timing,
	);

	it("leaves an animation on the same element to animate-duration-*", () => {
		// The rule sorts by `transition-duration`, which orders before the
		// `animation` shorthand every `animate-*` writes, and that shorthand
		// resets `animation-duration` — so a `duration-*` that also wrote it
		// could never time an animation.
		const { css, codes } = compileClasses(
			["animate-spin", "duration-500", "animate-duration-300"],
			"@animate { spin { animation: 1s linear infinite; @keyframes spin { to { rotate: 360deg; } } } }",
		);
		expect(codes).toEqual([]);
		expect(css).toContain("animation: var(--animate-spin);");
		expect(css).not.toContain("animation-duration: 500ms");
		expect(css).toContain("animation-duration: 300ms");
		expect(css).toContain("transition-duration: 500ms");
	});
});

describe("opacity", () => {
	emits([
		["opacity-50", { opacity: "50%" }],
		["opacity-[var(--opacity)]", { opacity: "var(--opacity)" }],
	]);
});
