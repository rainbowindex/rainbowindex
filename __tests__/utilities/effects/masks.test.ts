/**
 * The mask statics, the gradient layers (linear, radial, conic and the four
 * edges) and their stops: src/utilities/effects/masks.ts.
 */

import { describe, expect, it, test } from "vitest";
import { MASKS } from "../../../src/utilities/effects/masks.js";
import { compileClasses, compiledRuleText } from "../../helpers/engine/rules.js";
import { emits, everyStatic } from "../../helpers/engine/emits.js";

type Layer = "linear" | "radial" | "conic" | "top" | "right" | "bottom" | "left";

/**
 * The composed `mask-image`: every layer, each read from its slot. A layer
 * class draws its own image into its slot and writes this same composition, so
 * whichever rule sorts last keeps every layer another class drew.
 */
const LAYERS =
	"var(--ri-mask-linear), var(--ri-mask-radial), var(--ri-mask-conic), var(--ri-mask-top), var(--ri-mask-right), var(--ri-mask-bottom), var(--ri-mask-left)";

/** A layer's two stops: colour slot with its default, then position slot. */
const stops = (layer: Layer) =>
	`var(--ri-mask-${layer}-from, black) var(--ri-mask-${layer}-from-position), var(--ri-mask-${layer}-to, transparent) var(--ri-mask-${layer}-to-position)`;

const IMAGE: Readonly<Record<Layer, string>> = {
	linear: `linear-gradient(var(--ri-mask-linear-position, 0deg), ${stops("linear")})`,
	radial: `radial-gradient(var(--ri-mask-radial-shape, ellipse) var(--ri-mask-radial-size, farthest-corner) at var(--ri-mask-radial-position, center), ${stops("radial")})`,
	conic: `conic-gradient(from var(--ri-mask-conic-position, 0deg), ${stops("conic")})`,
	top: `linear-gradient(to top, ${stops("top")})`,
	right: `linear-gradient(to right, ${stops("right")})`,
	bottom: `linear-gradient(to bottom, ${stops("bottom")})`,
	left: `linear-gradient(to left, ${stops("left")})`,
};

/** What a layer class writes, in order: its own slots, each layer's image, the composed mask. */
const drawn = (own: Record<string, string>, ...layers: Layer[]): Record<string, string> => ({
	...own,
	...Object.fromEntries(layers.map((layer) => [`--ri-mask-${layer}`, IMAGE[layer]])),
	"mask-image": LAYERS,
	"mask-composite": "intersect",
});

describe("every static the family's table lists", () => {
	everyStatic(MASKS.statics ?? {});
});

describe("mask statics and whole-property values", () => {
	emits([
		["mask-add", { "mask-composite": "add" }],
		["mask-subtract", { "mask-composite": "subtract" }],
		["mask-intersect", { "mask-composite": "intersect" }],
		["mask-exclude", { "mask-composite": "exclude" }],
		["mask-clip-padding", { "mask-clip": "padding-box" }],
		["mask-no-clip", { "mask-clip": "no-clip" }],
		["mask-luminance", { "mask-mode": "luminance" }],
		["mask-match", { "mask-mode": "match-source" }],
		["mask-origin-content", { "mask-origin": "content-box" }],
		["mask-center", { "mask-position": "center" }],
		["mask-bottom-right", { "mask-position": "bottom right" }],
		["mask-no-repeat", { "mask-repeat": "no-repeat" }],
		["mask-repeat-x", { "mask-repeat": "repeat-x" }],
		["mask-cover", { "mask-size": "cover" }],
		["mask-type-luminance", { "mask-type": "luminance" }],
		["mask-position-[center_top]", { "mask-position": "center top" }],
		["mask-position-[var(--p)]", { "mask-position": "var(--p)" }],
		["mask-size-[200px_100px]", { "mask-size": "200px 100px" }],
		["mask-[url(m.svg)]", { "mask-image": "url(m.svg)" }],
		["mask-[var(--m)]", { "mask-image": "var(--m)" }],
		// The radial layer's shape, size and position are slots its image reads.
		["mask-circle", { "--ri-mask-radial-shape": "circle" }],
		["mask-radial-closest-side", { "--ri-mask-radial-size": "closest-side" }],
		["mask-radial-at-top-left", { "--ri-mask-radial-position": "top left" }],
		["mask-radial-[50%]", { "--ri-mask-radial-size": "50%" }],
		// A size is one or two lengths or percentages, as every family reads them.
		["mask-radial-[20px_10%]", { "--ri-mask-radial-size": "20px 10%" }],
		["mask-radial-[calc(50%-1rem)]", { "--ri-mask-radial-size": "calc(50% - 1rem)" }],
		["mask-radial-[length:2rem]", { "--ri-mask-radial-size": "2rem" }],
		// A bracketed value that is no size is a whole radial gradient: a made-up
		// unit is not a length.
		["mask-radial-[circle_at_top]", { "mask-image": "radial-gradient(circle at top)" }],
		["mask-radial-[10foo]", { "mask-image": "radial-gradient(10foo)" }],
		["mask-radial-[10px_20px_30px]", { "mask-image": "radial-gradient(10px 20px 30px)" }],
	]);

	// A layer is drawn only by a value or a stop; the bare roots and the
	// edge/percentage shorthands are not Tailwind's and name nothing.
	emits(
		["mask-linear", "mask-radial", "mask-conic", "mask-t", "mask-25", "mask-50"].map(
			(cls) => [cls, null] as const,
		),
	);
});

/**
 * A stop's value with an alpha modifier, read as Tailwind 4.3.3 reads it: a
 * bare `(--x)` or `[var(--x)]` is a position, which takes no alpha, so with
 * one it is no class; a value that says it is a colour takes the alpha.
 */
describe("a mask stop with an alpha", () => {
	emits([
		["mask-linear-from-(--x)", drawn({ "--ri-mask-linear-from-position": "var(--x)" }, "linear")],
		["mask-linear-from-(--x)/50", null],
		["mask-linear-from-[var(--x)]/50", null],
		[
			"mask-linear-from-(color:--x)/50",
			drawn(
				{ "--ri-mask-linear-from": "color-mix(in oklab, var(--x) 50%, transparent)" },
				"linear",
			),
		],
	]);
});

describe("mask layers", () => {
	emits([
		// An angle sets the layer's position slot; a negative angle is multiplied.
		["mask-linear-45", drawn({ "--ri-mask-linear-position": "45deg" }, "linear")],
		["-mask-linear-45", drawn({ "--ri-mask-linear-position": "calc(45deg * -1)" }, "linear")],
		["mask-conic-30", drawn({ "--ri-mask-conic-position": "30deg" }, "conic")],
		// A stop takes a percentage, a spacing step, an arbitrary position or a colour.
		["mask-linear-from-20%", drawn({ "--ri-mask-linear-from-position": "20%" }, "linear")],
		[
			"mask-linear-from-4",
			drawn({ "--ri-mask-linear-from-position": "calc(4 * var(--spacing))" }, "linear"),
		],
		// Zero is `0px`, whatever multiplies a step.
		["mask-linear-from-0", drawn({ "--ri-mask-linear-from-position": "0px" }, "linear")],
		["mask-linear-to-80%", drawn({ "--ri-mask-linear-to-position": "80%" }, "linear")],
		[
			"mask-linear-from-[var(--v)]",
			drawn({ "--ri-mask-linear-from-position": "var(--v)" }, "linear"),
		],
		["mask-linear-from-[#000]", drawn({ "--ri-mask-linear-from": "#000" }, "linear")],
		["mask-radial-from-30%", drawn({ "--ri-mask-radial-from-position": "30%" }, "radial")],
		["mask-conic-from-10%", drawn({ "--ri-mask-conic-from-position": "10%" }, "conic")],
		["mask-conic-to-[#00f]", drawn({ "--ri-mask-conic-to": "#00f" }, "conic")],
		// An edge draws a gradient towards its side; an axis draws both of its edges.
		["mask-t-from-50%", drawn({ "--ri-mask-top-from-position": "50%" }, "top")],
		["mask-b-to-50%", drawn({ "--ri-mask-bottom-to-position": "50%" }, "bottom")],
		[
			"mask-y-from-10%",
			drawn(
				{ "--ri-mask-top-from-position": "10%", "--ri-mask-bottom-from-position": "10%" },
				"top",
				"bottom",
			),
		],
		[
			"mask-x-to-[#000]",
			drawn({ "--ri-mask-right-to": "#000", "--ri-mask-left-to": "#000" }, "right", "left"),
		],
	]);

	test.each([
		["mask-t-from-[50%]", "mask-b-from-[50%]", "--ri-mask-top", "--ri-mask-bottom"],
		["mask-linear-from-[50%]", "mask-radial-from-[20%]", "--ri-mask-linear", "--ri-mask-radial"],
		["mask-conic-45", "mask-x-to-[90%]", "--ri-mask-conic", "--ri-mask-right"],
	])("%s and %s each draw their own layer into one mask-image", (a, b, slotA, slotB) => {
		const [ruleA, ruleB] = [compiledRuleText(a), compiledRuleText(b)];
		for (const css of [ruleA, ruleB]) {
			expect(css).toContain(`mask-image: ${LAYERS};`);
			expect(css).toContain("mask-composite: intersect;");
		}
		expect(ruleA).toContain(`${slotA}: `);
		expect(ruleB).toContain(`${slotB}: `);
	});

	it("registers every layer opaque and not inherited", () => {
		// An unset layer must be opaque, or the intersect composite would hide
		// everything a single layer class leaves visible.
		// Registered, as every slot is, `inherits: false` (engine/support-blocks.ts).
		const { registrations } = compileClasses(["mask-t-from-[50%]"]);
		for (const layer of Object.keys(IMAGE)) {
			const name = `--ri-mask-${layer}`;
			expect(registrations.find((slot) => slot.name === name)).toEqual({
				name,
				syntax: '"*"',
				initial: "linear-gradient(#fff, #fff)",
			});
		}
	});
});
