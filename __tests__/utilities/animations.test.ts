/**
 * `animate-*` and the enter/exit slots (`fade-*`, `zoom-*`, `spin-*`,
 * `slide-*`, `blur-in/out-*`): src/utilities/animations.ts.
 */

import { describe } from "vitest";
import { ANIMATIONS } from "../../src/utilities/animations.js";
import { negativeSpacing, spacing } from "../helpers/fixtures/emitted.js";
import { emits, everyStatic } from "../helpers/engine/emits.js";
import { themeOf } from "../helpers/engine/theme.js";

/** The enter/exit shorthand: the keyframes' name, then the three slots its modifiers set. */
const motion = (keyframes: "enter" | "exit") =>
	`${keyframes} var(--ri-anim-duration, 150ms) var(--ri-anim-easing, ease) var(--ri-anim-fill, both)`;

describe("every static the family's table lists", () => {
	everyStatic(ANIMATIONS.statics ?? {});
});

describe("animate-*", () => {
	emits([
		["animate-in", { animation: motion("enter") }],
		["animate-out", { animation: motion("exit") }],
		["animate-none", { animation: "none" }],
		// An arbitrary value is the shorthand, underscores read as spaces.
		["animate-[spin_2s_linear_infinite]", { animation: "spin 2s linear infinite" }],
		["animate-duration-300", { "animation-duration": "300ms" }],
		["animate-duration-[2s]", { "animation-duration": "2s" }],
		["animate-delay-[150ms]", { "animation-delay": "150ms" }],
		["animate-infinite", { "animation-iteration-count": "infinite" }],
		["animate-once", { "animation-iteration-count": "1" }],
		["animate-twice", { "animation-iteration-count": "2" }],
		["animate-fill-none", { "animation-fill-mode": "none" }],
		["animate-fill-forwards", { "animation-fill-mode": "forwards" }],
		["animate-fill-backwards", { "animation-fill-mode": "backwards" }],
		["animate-fill-both", { "animation-fill-mode": "both" }],
		["animate-normal", { "animation-direction": "normal" }],
		["animate-reverse", { "animation-direction": "reverse" }],
		["animate-alternate", { "animation-direction": "alternate" }],
		["animate-alternate-reverse", { "animation-direction": "alternate-reverse" }],
		["animate-running", { "animation-play-state": "running" }],
		["animate-paused", { "animation-play-state": "paused" }],
	]);

	describe("a theme animation resolves to its token, and an undeclared one to nothing", () => {
		emits(
			[
				["animate-spin", { animation: "var(--animate-spin)" }],
				["animate-pulse", { animation: "var(--animate-pulse)" }],
				["animate-wiggle", { animation: "var(--animate-wiggle)" }],
				["animate-bounce", { animation: "var(--animate-bounce)" }],
				["animate-ping", null],
			],
			themeOf(`@animate {
			spin { animation: 1s linear infinite; @keyframes spin { to { rotate: 360deg; } } }
			pulse { animation: 2s ease-in-out infinite; @keyframes pulse { 50% { opacity: 0.5; } } }
			bounce { animation: 1s infinite; @keyframes bounce { 50% { translate: 0 -25%; } } }
			wiggle { animation: 1s ease-in-out infinite; @keyframes wiggle { 0% { transform: rotate(0deg); } 100% { transform: rotate(3deg); } } }
		}`),
		);
	});

	describe("animate-ease-* reads the theme's easing", () => {
		emits(
			[["animate-ease-in", { "animation-timing-function": "cubic-bezier(0.4, 0, 1, 1)" }]],
			themeOf("@ease { in: cubic-bezier(0.4, 0, 1, 1); }"),
		);
	});
});

describe("the enter and exit slots", () => {
	emits([
		// A bare fade or zoom starts (or ends) at nothing; a number is a percentage of it.
		["fade-in", { "--ri-enter-opacity": "0" }],
		["fade-in-50", { "--ri-enter-opacity": "0.5" }],
		["fade-out", { "--ri-exit-opacity": "0" }],
		["fade-out-25", { "--ri-exit-opacity": "0.25" }],
		["zoom-in", { "--ri-enter-scale": "0" }],
		["zoom-in-95", { "--ri-enter-scale": "0.95" }],
		["zoom-out", { "--ri-exit-scale": "0" }],
		["zoom-out-95", { "--ri-exit-scale": "0.95" }],
		// A bare spin or blur takes a fixed default; a number is degrees or pixels.
		["spin-in", { "--ri-enter-rotate": "30deg" }],
		["spin-in-180", { "--ri-enter-rotate": "180deg" }],
		["spin-out", { "--ri-exit-rotate": "30deg" }],
		["spin-out-90", { "--ri-exit-rotate": "90deg" }],
		["blur-in", { "--ri-enter-blur": "20px" }],
		["blur-in-8", { "--ri-enter-blur": "8px" }],
		["blur-out", { "--ri-exit-blur": "20px" }],
		["blur-out-4", { "--ri-exit-blur": "4px" }],
		// A slide is a spacing step toward its side, or the full offset bare.
		["slide-in-from-top", { "--ri-enter-translate-y": "-100%" }],
		["slide-in-from-top-4", { "--ri-enter-translate-y": negativeSpacing("4") }],
		["slide-in-from-left", { "--ri-enter-translate-x": "-100%" }],
		["slide-in-from-bottom-0", { "--ri-enter-translate-y": "0px" }],
		["slide-out-to-right", { "--ri-exit-translate-x": "100%" }],
		["slide-out-to-bottom-4", { "--ri-exit-translate-y": spacing("4") }],
		["slide-out-to-left-[10px]", { "--ri-exit-translate-x": "calc(10px * -1)" }],
	]);

	// A leading `-` reverses a spin and mirrors a zoom: each class negates its slot.
	emits([
		["-spin-in", { "--ri-enter-rotate": "-30deg" }],
		["-spin-out", { "--ri-exit-rotate": "-30deg" }],
		["-spin-in-90", { "--ri-enter-rotate": "-90deg" }],
		["-spin-out-45", { "--ri-exit-rotate": "-45deg" }],
		["-zoom-in-95", { "--ri-enter-scale": "-0.95" }],
		["-zoom-out-50", { "--ri-exit-scale": "-0.5" }],
	]);
});
