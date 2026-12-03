/**
 * A class's `/modifier` (utilities/modifier.ts): an alpha on a colour, and the
 * interpolation method on a gradient. A modifier is read as written — a
 * number, a percentage, a fraction in brackets, a custom property, or CSS in
 * brackets with `_` decoded and math operators spaced, as every arbitrary
 * value is — or it refuses the whole class: what the sanitizer would leave of
 * one that does not read (`50%;color:red`) is written into no rule.
 */

import { describe, expect, test } from "vitest";
import { colorMix } from "../helpers/emitted.js";
import { presetTheme } from "../helpers/preset.js";
import { declsOf } from "../helpers/resolve.js";
import { emits } from "../helpers/rows.js";
import { withFixtures } from "../helpers/theme.js";

const theme = withFixtures(["colors"], presetTheme());

describe("an alpha on a colour", () => {
	const mix = (alpha: string) => colorMix("var(--color-error-500)", alpha);

	emits(
		[
			["text-error-500/50", { color: mix("50%") }],
			["text-error-500/[50%]", { color: mix("50%") }],
			// 0.55 × 100 is 55.00000000000001 in float: the percentage is rounded.
			["bg-error-500/[0.55]", { "background-color": mix("55%") }],
			["text-error-500/(--my-opacity)", { color: mix("var(--my-opacity)") }],
			["text-error-500/[var(--o,_50%)]", { color: mix("var(--o, 50%)") }],
			["text-error-500/[calc(var(--opacity)*100%)]", { color: mix("calc(var(--opacity) * 100%)") }],
		],
		theme,
	);
});

describe("a modifier that does not read as written", () => {
	// Each refused class beside the same class with a modifier that reads, so a
	// refusal is the modifier's and not the rest of the class's.
	test.each([
		["text-error-500/[100%;color:red]", "text-error-500/[100%]"],
		["bg-red-500/[50%;color:red]", "bg-red-500/[50%]"],
		["shadow-lg/[1.5;color:red]", "shadow-lg/[0.5]"],
		["bg-linear-45/[in_(]", "bg-linear-45/[in_oklch]"],
		["bg-linear-[red]/[50%;color:red]", "bg-linear-[red]/[in_oklch]"],
		["bg-conic/[50%;color:red]", "bg-conic/[in_oklch]"],
	])("refuses %s, where %s compiles", (refused, read) => {
		expect(declsOf(refused, theme)).toBeNull();
		expect(declsOf(read, theme)).not.toBeNull();
	});

	// A modifier that reads is kept as written.
	emits(
		[
			["bg-red-500/[50%]", { "background-color": colorMix("var(--color-red-500)", "50%") }],
			[
				"bg-linear-45/[in_oklch]",
				{
					"--ri-gradient-position": "45deg in oklch",
					"background-image": "linear-gradient(var(--ri-gradient-stops))",
				},
			],
		],
		theme,
	);
});
