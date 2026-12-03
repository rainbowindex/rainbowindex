/**
 * Translate, rotate, scale, skew, perspective, transform-origin, zoom,
 * will-change and the transform-* statics: src/utilities/effects/transforms.ts.
 */

import { describe, expect, it, test } from "vitest";
import { FRACTIONAL } from "../../../src/utilities/values.js";
import { TRANSFORMS } from "../../../src/utilities/effects/transforms.js";
import { compileClasses } from "../../helpers/rules.js";
import { declsOf } from "../../helpers/resolve.js";
import { emits, everyStatic } from "../../helpers/rows.js";

/**
 * The individual-transform shorthands an axis class writes beside its slot.
 * Every axis reads its slot with a fallback — `0` for translate, `1` for
 * scale — because without one a single-axis class such as `-translate-x-full`
 * would resolve the shorthand to its initial `none` while the other axes'
 * slots are unset.
 */
const TRANSLATE = "var(--ri-translate-x, 0) var(--ri-translate-y, 0)";
const TRANSLATE_3D = `${TRANSLATE} var(--ri-translate-z, 0)`;
const SCALE = "var(--ri-scale-x, 1) var(--ri-scale-y, 1)";
const SCALE_3D = `${SCALE} var(--ri-scale-z, 1)`;

/**
 * The `transform` chain the rotate-axis and skew classes compose. Each slot
 * has an empty fallback, so an unset slot contributes nothing and a chain with
 * no slot set computes to `none` — an identity fallback such as `rotateX(0)`
 * would make the element the containing block of its `position: fixed`
 * descendants.
 */
const TRANSFORM =
	"var(--ri-rotate-x,) var(--ri-rotate-y,) var(--ri-rotate-z,) var(--ri-skew-x,) var(--ri-skew-y,)";

const SPACING_4 = "calc(4 * var(--spacing))";

describe("every static the family's table lists", () => {
	everyStatic(TRANSFORMS.statics ?? {});
});

describe("translate", () => {
	emits([
		["translate-x-4", { "--ri-translate-x": SPACING_4, translate: TRANSLATE }],
		[
			"translate-4",
			{ "--ri-translate-x": SPACING_4, "--ri-translate-y": SPACING_4, translate: TRANSLATE },
		],
		["translate-x-px", { "--ri-translate-x": "1px", translate: TRANSLATE }],
		["-translate-y-px", { "--ri-translate-y": "-1px", translate: TRANSLATE }],
		["-translate-x-[12px]", { "--ri-translate-x": "calc(12px * -1)", translate: TRANSLATE }],
		["translate-y-full", { "--ri-translate-y": "100%", translate: TRANSLATE }],
		["-translate-x-1/2", { "--ri-translate-x": "-50%", translate: TRANSLATE }],
		// Every fraction the sizing family knows, on either axis and the shorthand.
		["translate-x-1/3", { "--ri-translate-x": "33.333333%", translate: TRANSLATE }],
		["translate-y-2/3", { "--ri-translate-y": "66.666667%", translate: TRANSLATE }],
		["translate-x-5/12", { "--ri-translate-x": "41.666667%", translate: TRANSLATE }],
		["translate-x-2/4", { "--ri-translate-x": "50%", translate: TRANSLATE }],
		[
			"translate-3/4",
			{ "--ri-translate-x": "75%", "--ri-translate-y": "75%", translate: TRANSLATE },
		],
		["-translate-y-2/3", { "--ri-translate-y": "-66.666667%", translate: TRANSLATE }],
		["-translate-x-1/3", { "--ri-translate-x": "-33.333333%", translate: TRANSLATE }],
		// A calc() cannot take a leading minus; a computed fraction is multiplied.
		[
			"-translate-x-7/9",
			{ "--ri-translate-x": "calc(calc(7 / 9 * 100%) * -1)", translate: TRANSLATE },
		],
		// A Z length composes the three-axis shorthand.
		["translate-z-5", { "--ri-translate-z": "calc(5 * var(--spacing))", translate: TRANSLATE_3D }],
		// translate-3d opts into the Z axis without setting one.
		["translate-3d", { translate: TRANSLATE_3D }],
		["translate-none", { translate: "none" }],
		// `--ri-translate-z` is registered `syntax: "<length>"`, so a percentage is
		// invalid at computed-value time; Tailwind has no Z percentages either.
		["translate-z-full", null],
		["translate-z-1/2", null],
		["translate-z-2/3", null],
	]);

	it("reads every fraction as the sizing family reads it", () => {
		// One table, so `translate-x-1/3` and `w-1/3` cannot disagree about a third.
		for (const key of [...Object.keys(FRACTIONAL), "7/9", "13/17", "1/7"]) {
			const width = declsOf(`w-${key}`)?.width;
			expect(width, key).toBeTypeOf("string");
			expect(declsOf(`translate-x-${key}`), key).toEqual({
				"--ri-translate-x": width,
				translate: TRANSLATE,
			});
		}
	});
});

describe("rotate, scale and skew", () => {
	emits([
		["rotate-45", { rotate: "45deg" }],
		["-rotate-45", { rotate: "-45deg" }],
		["-rotate-[var(--angle)]", { rotate: "calc(var(--angle) * -1)" }],
		["rotate-none", { rotate: "none" }],
		["rotate-x-45", { "--ri-rotate-x": "rotateX(45deg)", transform: TRANSFORM }],
		["-rotate-x-45", { "--ri-rotate-x": "rotateX(-45deg)", transform: TRANSFORM }],
		["rotate-y-90", { "--ri-rotate-y": "rotateY(90deg)", transform: TRANSFORM }],
		["rotate-z-180", { "--ri-rotate-z": "rotateZ(180deg)", transform: TRANSFORM }],
		// A per-axis class sets only its own slot, so `scale-x-125 scale-y-80` composes.
		["scale-75", { "--ri-scale-x": "75%", "--ri-scale-y": "75%", scale: SCALE }],
		[
			"-scale-75",
			{ "--ri-scale-x": "calc(75% * -1)", "--ri-scale-y": "calc(75% * -1)", scale: SCALE },
		],
		["scale-x-125", { "--ri-scale-x": "125%", scale: SCALE }],
		["scale-y-80", { "--ri-scale-y": "80%", scale: SCALE }],
		["-scale-x-50", { "--ri-scale-x": "calc(50% * -1)", scale: SCALE }],
		["scale-[1.125]", { "--ri-scale-x": "1.125", "--ri-scale-y": "1.125", scale: SCALE }],
		["-scale-x-[var(--foo)]", { "--ri-scale-x": "calc(var(--foo) * -1)", scale: SCALE }],
		["scale-z-50", { "--ri-scale-z": "50%", scale: SCALE_3D }],
		["scale-none", { scale: "none" }],
		[
			"skew-6",
			{ "--ri-skew-x": "skewX(6deg)", "--ri-skew-y": "skewY(6deg)", transform: TRANSFORM },
		],
		["skew-y-6", { "--ri-skew-y": "skewY(6deg)", transform: TRANSFORM }],
		["-skew-y-[12deg]", { "--ri-skew-y": "skewY(calc(12deg * -1))", transform: TRANSFORM }],
	]);
});

describe("transform statics and the whole-property values", () => {
	emits([
		// The bare enabler and `transform-cpu` write the chain with no slot of
		// their own — byte-identical, as upstream emits them.
		["transform", { transform: TRANSFORM }],
		["transform-cpu", { transform: TRANSFORM }],
		["transform-gpu", { transform: `translateZ(0) ${TRANSFORM}` }],
		["transform-[matrix(1,2,3,4,5,6)]", { transform: "matrix(1,2,3,4,5,6)" }],
		["transform-[var(--t)]", { transform: "var(--t)" }],
		["transform-flat", { "transform-style": "flat" }],
		["transform-3d", { "transform-style": "preserve-3d" }],
		["transform-border", { "transform-box": "border-box" }],
		["transform-content", { "transform-box": "content-box" }],
		["transform-fill", { "transform-box": "fill-box" }],
		["transform-stroke", { "transform-box": "stroke-box" }],
		["transform-view", { "transform-box": "view-box" }],
		["origin-center", { "transform-origin": "center" }],
		["origin-top", { "transform-origin": "top" }],
		["origin-top-right", { "transform-origin": "top right" }],
		["origin-bottom-left", { "transform-origin": "bottom left" }],
		["origin-[20%_40%]", { "transform-origin": "20% 40%" }],
		["perspective-none", { perspective: "none" }],
		["perspective-500", { perspective: "500px" }],
		["perspective-[10em]", { perspective: "10em" }],
		["perspective-dramatic", { perspective: "100px" }],
		["perspective-distant", { perspective: "1200px" }],
		["perspective-origin-top-right", { "perspective-origin": "top right" }],
		["perspective-origin-[20px_30px]", { "perspective-origin": "20px 30px" }],
		["zoom-50", { zoom: "50%" }],
		["zoom-[1.5]", { zoom: "1.5" }],
		["will-change-[opacity_transform]", { "will-change": "opacity transform" }],
	]);
});

describe("cascade order", () => {
	const order = (classes: string[]) => compileClasses(classes).rules.map((rule) => rule.selector);

	it("sorts the whole-property translate utilities after the axis ones", () => {
		// `translate-none` and `translate-3d` write the `translate` shorthand as
		// their only declaration, an axis utility as its second; sorted first, the
		// reset would reset nothing and `translate-3d` could not add the Z axis.
		// Tailwind's order agrees: translate-x-4, translate-z-4, translate-3d, translate-none.
		expect(order(["translate-3d", "translate-x-4", "translate-z-4"])).toEqual([
			".translate-x-4",
			".translate-z-4",
			".translate-3d",
		]);
		expect(order(["translate-none", "translate-x-4"])).toEqual([
			".translate-x-4",
			".translate-none",
		]);
	});

	test.each([
		["rotate-none", "rotate-45"],
		["scale-none", "scale-110"],
		["transform-none", "skew-x-3"],
	])("sorts %s after %s", (reset, value) => {
		expect(order([reset, value])).toEqual([`.${value}`, `.${reset}`]);
	});
});
