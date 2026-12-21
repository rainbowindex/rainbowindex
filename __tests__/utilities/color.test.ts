/**
 * The colour roots (src/utilities/color.ts), and the gradients and background
 * statics (src/utilities/backgrounds.ts). How a `/modifier` is read as an alpha
 * is modifier.test.ts's; a gradient's interpolation method is read here, with
 * the gradient it sets.
 */

import { describe } from "vitest";
import { BACKGROUNDS } from "../../src/utilities/backgrounds.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { colorMix as mix, gradient, THREE_STOPS, TWO_STOPS } from "../helpers/fixtures/emitted.js";
import { emits, everyStatic } from "../helpers/engine/emits.js";
import { themeOf, withFixtures } from "../helpers/engine/theme.js";

/** The former default palette: every `error-*`, `info-*`, `success-*` and `general-*` row reads it. */
const palette = withFixtures(["colors"]);

describe("every static the family's table lists", () => {
	everyStatic(BACKGROUNDS.statics ?? {});
});

describe("a colour root writes its property", () => {
	emits(
		[
			["text-error-500", { color: "var(--color-error-500)" }],
			["bg-info-200", { "background-color": "var(--color-info-200)" }],
			["bg-info-200/50", { "background-color": mix("var(--color-info-200)", "50%") }],
			["border-success-300", { "border-color": "var(--color-success-300)" }],
			// The logical block sides take a colour as the physical ones do.
			["border-bs-success-300", { "border-block-start-color": "var(--color-success-300)" }],
			["border-be-[#f00]", { "border-block-end-color": "#f00" }],
			["outline-general-500", { "outline-color": "var(--color-general-500)" }],
			["accent-info-500", { "accent-color": "var(--color-info-500)" }],
			["caret-error-500", { "caret-color": "var(--color-error-500)" }],
			["decoration-error-500", { "text-decoration-color": "var(--color-error-500)" }],
			["text-transparent", { color: "transparent" }],
			["text-current", { color: "currentColor" }],
			["bg-paper", { "background-color": "var(--color-paper)" }],
			["bg-paper/25", { "background-color": mix("var(--color-paper)", "25%") }],
			["text-ink", { color: "var(--color-ink)" }],
			["text-[#ff0000]", { color: "#ff0000" }],
			["text-[#ff0000]/0.5", { color: mix("#ff0000", "50%") }],
			// Underscores in an arbitrary colour are its spaces.
			["bg-[oklch(0.7_0.1_200)]", { "background-color": "oklch(0.7 0.1 200)" }],
		],
		palette,
	);
});

describe("gradient stops", () => {
	emits(
		[
			// A stop colour writes its slot and the stop list it joins.
			[
				"from-error-500",
				{ "--ri-gradient-from": "var(--color-error-500)", "--ri-gradient-stops": TWO_STOPS },
			],
			[
				"from-error-500/30",
				{
					"--ri-gradient-from": mix("var(--color-error-500)", "30%"),
					"--ri-gradient-stops": TWO_STOPS,
				},
			],
			[
				"via-info-300",
				{ "--ri-gradient-via": "var(--color-info-300)", "--ri-gradient-stops": THREE_STOPS },
			],
			[
				"to-info-500",
				{ "--ri-gradient-to": "var(--color-info-500)", "--ri-gradient-stops": TWO_STOPS },
			],
			// A percentage or an arbitrary length is the stop's position.
			["from-50%", { "--ri-gradient-from-position": "50%" }],
			["from-0%", { "--ri-gradient-from-position": "0%" }],
			["from-100%", { "--ri-gradient-from-position": "100%" }],
			["from-[20px]", { "--ri-gradient-from-position": "20px" }],
			["via-30%", { "--ri-gradient-via-position": "30%" }],
			["to-90%", { "--ri-gradient-to-position": "90%" }],
			["to-[80px]", { "--ri-gradient-to-position": "80px" }],
			// An arbitrary colour is the stop's colour, not its position.
			["from-[#ff0000]", { "--ri-gradient-from": "#ff0000", "--ri-gradient-stops": TWO_STOPS }],
			[
				"via-[rgb(255,0,0)]",
				{ "--ri-gradient-via": "rgb(255,0,0)", "--ri-gradient-stops": THREE_STOPS },
			],
			["to-[#00ff00]", { "--ri-gradient-to": "#00ff00", "--ri-gradient-stops": TWO_STOPS }],
			// A type hint decides a `var()` either way.
			[
				"from-[color:var(--my-color)]",
				{ "--ri-gradient-from": "var(--my-color)", "--ri-gradient-stops": TWO_STOPS },
			],
			["from-[length:var(--my-pos)]", { "--ri-gradient-from-position": "var(--my-pos)" }],
			// `via-none` clears the via stop and falls back to the two-stop list.
			["via-none", { "--ri-gradient-via": "initial", "--ri-gradient-stops": TWO_STOPS }],
			// A stop colour takes an alpha on the (--x) shorthand too.
			[
				"from-(color:--c)/50",
				{ "--ri-gradient-from": mix("var(--c)", "50%"), "--ri-gradient-stops": TWO_STOPS },
			],
		],
		palette,
	);
});

describe("gradient images", () => {
	emits([
		[
			"bg-linear-to-r",
			{ "--ri-gradient-position": "to right", "background-image": gradient("linear") },
		],
		["bg-linear-45", { "--ri-gradient-position": "45deg", "background-image": gradient("linear") }],
		[
			"bg-linear-[125deg]",
			{ "--ri-gradient-position": "125deg", "background-image": gradient("linear") },
		],
		// A bare conic or radial gradient sets no position.
		["bg-conic", { "background-image": gradient("conic") }],
		[
			"bg-conic-45",
			{ "--ri-gradient-position": "from 45deg", "background-image": gradient("conic") },
		],
		["bg-radial", { "background-image": gradient("radial") }],
		[
			"bg-radial-[circle_at_top]",
			{ "--ri-gradient-position": "circle at top", "background-image": gradient("radial") },
		],
		// The modifier names the interpolation method; a hue method interpolates in oklch.
		[
			"bg-linear-to-r/oklab",
			{ "--ri-gradient-position": "to right in oklab", "background-image": gradient("linear") },
		],
		[
			"bg-linear-to-r/shorter",
			{
				"--ri-gradient-position": "to right in oklch shorter hue",
				"background-image": gradient("linear"),
			},
		],
		[
			"bg-linear-to-r/hsl",
			{ "--ri-gradient-position": "to right in hsl", "background-image": gradient("linear") },
		],
		[
			"bg-linear-45/oklch",
			{ "--ri-gradient-position": "45deg in oklch", "background-image": gradient("linear") },
		],
		[
			"bg-conic-45/longer",
			{
				"--ri-gradient-position": "from 45deg in oklch longer hue",
				"background-image": gradient("conic"),
			},
		],
		// A bare conic gradient's method is its whole position.
		[
			"bg-conic/oklab",
			{ "--ri-gradient-position": "in oklab", "background-image": gradient("conic") },
		],
		// A bracket modifier is the method as written, `_` decoded.
		[
			"bg-linear-45/[in_oklch]",
			{ "--ri-gradient-position": "45deg in oklch", "background-image": gradient("linear") },
		],
		[
			"bg-linear-[red]/[in_oklch]",
			{ "--ri-gradient-position": "red in oklch", "background-image": gradient("linear") },
		],
		[
			"bg-conic/[in_oklch]",
			{ "--ri-gradient-position": "in oklch", "background-image": gradient("conic") },
		],
	]);
});

describe("background statics and arbitrary values", () => {
	emits([
		// An arbitrary image, or an `image` hint on a bare var(), is the image; a colour is the colour.
		["bg-[url(x.png)]", { "background-image": "url(x.png)" }],
		["bg-[image:var(--i)]", { "background-image": "var(--i)" }],
		["bg-(image:--i)", { "background-image": "var(--i)" }],
		["bg-[#abc]", { "background-color": "#abc" }],
		["bg-(--i)", { "background-color": "var(--i)" }],
		["bg-position-[10px_20px]", { "background-position": "10px 20px" }],
		["bg-position-[var(--p)]", { "background-position": "var(--p)" }],
		["bg-size-[200px_100px]", { "background-size": "200px 100px" }],
		["bg-cover", { "background-size": "cover" }],
		["bg-no-repeat", { "background-repeat": "no-repeat" }],
		// `bg-none` clears the image, not the `background` shorthand.
		["bg-none", { "background-image": "none" }],
		["bg-blend-overlay", { "background-blend-mode": "overlay" }],
		["bg-top-left", { "background-position": "top left" }],
		["bg-top-right", { "background-position": "top right" }],
		["bg-bottom-left", { "background-position": "bottom left" }],
		["bg-bottom-right", { "background-position": "bottom right" }],
	]);
});

// A shade suffix reads the shade's own variable, which only a generated colour
// has: an explicit value, a pair or a keyword has no per-shade variables, so
// accepting `bg-foo-500` would emit a dangling `var(--color-foo-500)`.
describe("a shade suffix resolves only on a colour that has shades", () => {
	describe("an explicit single-value alias answers its bare name and no shade", () => {
		emits(
			[
				["from-background-22", null],
				["bg-background-22", null],
				["bg-background", { "background-color": "var(--color-background)" }],
			],
			themeOf("@color { background: theme-22; }"),
		);
	});

	describe("an alias of a generated colour has its shades", () => {
		emits(
			[
				[
					"from-accent-500",
					{ "--ri-gradient-from": "var(--color-accent-500)", "--ri-gradient-stops": TWO_STOPS },
				],
			],
			themeOf("@color { brand: 0.18 330; accent: brand; }"),
		);
	});

	describe("a keyword alias has none", () => {
		emits([["from-blank-500", null]], themeOf("@color { blank: transparent; }"));
	});
});

/** `placeholder-<color>` is an upstream utility (Tailwind's docs document only the `placeholder:` variant). */
describe("placeholder-<color>", () => {
	const theme = themeOf(BRAND_COLOR);

	// The nested selector is the point: a plain `color` declaration would
	// recolour what the user typed.
	emits(
		[
			["placeholder-brand-500", { color: "var(--color-brand-500)" }],
			["placeholder-brand-500/50", { color: mix("var(--color-brand-500)", "50%") }],
			["placeholder-[#f00]", { color: "#f00" }],
		],
		theme,
		{ nestedSelector: "&::placeholder" },
	);

	// It is not a colour when it names nothing.
	emits([["placeholder-nope", null]], theme);
});
