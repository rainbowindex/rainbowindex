/**
 * A class's `/modifier` read as an alpha (utilities/modifier.ts). A modifier is
 * read as written — a number, a percentage, a fraction in brackets, a custom
 * property, a declared `@opacity` token, or CSS in brackets with `_` decoded
 * and math operators spaced, as every arbitrary value is — or it refuses the
 * whole class: what the sanitizer would leave of one that does not read
 * (`50%;color:red`) is written into no rule, and a solid colour where the
 * author asked for a translucent one would pass unnoticed.
 *
 * What a colour root writes is color.test.ts's, a gradient's interpolation
 * method is read with the gradient images there, and a shadow size's alpha is
 * effects/shadow-alpha.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { colorMix as mix } from "../helpers/fixtures/emitted.js";
import { emits } from "../helpers/engine/emits.js";
import { themeOf, withFixtures } from "../helpers/engine/theme.js";

/** The former default palette: every `error-*` and `info-*` row reads it. */
const palette = withFixtures(["colors"]);

describe("an alpha on a colour", () => {
	const error = "var(--color-error-500)";

	// Every numeric spelling normalizes; anything else is CSS for the browser.
	emits(
		[
			["text-error-500/50", { color: mix(error, "50%") }],
			["text-error-500/[50%]", { color: mix(error, "50%") }],
			["bg-error-500/[50%]", { "background-color": mix(error, "50%") }],
			["bg-error-500/[.5]", { "background-color": mix(error, "50%") }],
			["bg-error-500/[0.50]", { "background-color": mix(error, "50%") }],
			["bg-error-500/[0.5]", { "background-color": mix(error, "50%") }],
			["bg-error-500/[50.0%]", { "background-color": mix(error, "50%") }],
			["bg-error-500/12.5", { "background-color": mix(error, "12.5%") }],
			// 0.55 × 100 is 55.00000000000001 in float: the percentage is rounded.
			["bg-error-500/[0.55]", { "background-color": mix(error, "55%") }],
			// Full opacity is the colour itself.
			["bg-error-500/[1.0]", { "background-color": error }],
			["text-error-500/[100%]", { color: error }],
			["text-error-500/(--my-opacity)", { color: mix(error, "var(--my-opacity)") }],
			["bg-error-500/[var(--o)]", { "background-color": mix(error, "var(--o)") }],
			["text-error-500/[var(--o,_50%)]", { color: mix(error, "var(--o, 50%)") }],
			[
				"text-error-500/[calc(var(--opacity)*100%)]",
				{ color: mix(error, "calc(var(--opacity) * 100%)") },
			],
		],
		palette,
	);

	// `opacity-soft` emits `opacity: var(--x)`, so `/soft` reaches the same
	// value: the modifier names a real token whose value is CSS, not a number.
	describe("naming a declared @opacity token reads the token's value, CSS or number", () => {
		emits(
			[
				["bg-brand/soft", { "background-color": mix("var(--color-brand)", "var(--x)") }],
				["bg-brand/half", { "background-color": mix("var(--color-brand)", "50%") }],
			],
			themeOf("@color { brand: oklch(0.6 0.18 250); }\n@opacity { soft: var(--x); half: 50%; }"),
		);
	});
});

describe("a modifier that does not read as written emits nothing", () => {
	// Tailwind 4.3.3 emits no rule for any of these either. Each beside a class
	// whose modifier reads (above, and the gradient images in color.test.ts), so
	// the refusal is the modifier's and not the rest of the class's.
	emits(
		[
			["bg-error-500/50x", null],
			["bg-error-500/abc", null],
			["bg-error-500/(foo)", null],
			["bg-error-500/[]", null],
			["bg-current/50x", null],
			["bg-[#f00]/50x", null],
			["text-error-500/50x", null],
			["border-error-500/9x", null],
			["bg-(--brand)/50x", null],
			// What the sanitizer would leave of a bracket that breaks out is no alpha.
			["text-error-500/[100%;color:red]", null],
			["bg-error-500/[50%;color:red]", null],
			["bg-linear-45/[in_(]", null],
			["bg-linear-[red]/[50%;color:red]", null],
			["bg-conic/[50%;color:red]", null],
			// Neither a font family nor a weight takes a modifier at all.
			["font-[#f00]/[.5]", null],
		],
		palette,
	);
	emits([["font-[#f00]", { "font-family": "#f00" }]]);
});

describe("an alpha on a keyword", () => {
	// A CSS-wide keyword is not a `<color>`: `color-mix(in oklab, inherit 50%,
	// transparent)` is invalid CSS a browser drops. The keyword is emitted
	// unwrapped and an alpha on it has no reading, so the class emits nothing;
	// Tailwind 4.3.3 emits no rule for these either.
	emits([
		["bg-inherit/50", null],
		["text-inherit/50", null],
		["border-inherit/50", null],
		["ring-inherit/50", null],
		["shadow-inherit/50", null],
		["inset-shadow-inherit/50", null],
		["text-shadow-inherit/50", null],
		["drop-shadow-inherit/50", null],
		["bg-[inherit]/50", null],
		["bg-[revert]/50", null],
		["text-[unset]/50", null],
		["bg-[revert-layer]/[0.5]", null],
	]);

	// A keyword without a modifier, and a colour keyword with one, are left alone.
	emits([
		["bg-inherit", { "background-color": "inherit" }],
		["shadow-inherit", { "--ri-shadow-color": "inherit" }],
		// `transparent` and `currentColor` are colours, not CSS-wide keywords.
		["bg-transparent/50", { "background-color": mix("transparent", "50%") }],
		["bg-current/50", { "background-color": mix("currentColor", "50%") }],
	]);

	describe("declared as a @color is refused as the built-in one is", () => {
		emits(
			[
				["bg-kw", { "background-color": "inherit" }],
				["bg-kw/50", null],
			],
			themeOf("@color { kw: inherit; }"),
		);
	});
});

describe("an alpha on the (--x) shorthand", () => {
	// A modifier on the (--x) shorthand reads as on its bracket spelling.
	emits([
		["bg-(--brand)/50", { "background-color": mix("var(--brand)", "50%") }],
		["border-(--c)/25", { "border-color": mix("var(--c)", "25%") }],
		["decoration-(--c)/[.5]", { "text-decoration-color": mix("var(--c)", "50%") }],
		["fill-(--c)/(--o)", { fill: mix("var(--c)", "var(--o)") }],
		["outline-(--c)/75", { "outline-color": mix("var(--c)", "75%") }],
	]);

	it("parses as the bracket value plus the modifier", () => {
		const parsed = parseUtility("bg-(--brand)/50");
		expect(parsed.utility).toBe("bg");
		expect(parsed.value).toBe("[var(--brand)]/50");
		// A trailing slash with nothing after it is not a modifier.
		expect(parseUtility("bg-(--brand)/").value).not.toBe("[var(--brand)]/");
	});
});

/**
 * A `/` with nothing after it names no modifier: `bg-conic/` and `bg-radial/`
 * have no rule, as `shadow/` and `@container/` have none, while the bare form
 * and its interpolation do (color.test.ts, the gradient images).
 */
describe("a `/` with nothing after it names no modifier", () => {
	emits([
		["bg-conic/", null],
		["bg-radial/", null],
		["shadow/", null],
		["@container/", null],
	]);
});
