/**
 * The colour roots (src/utilities/color.ts), and the gradients and background
 * statics (src/utilities/backgrounds.ts).
 */

import { describe, expect, it } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { BACKGROUNDS } from "../../src/utilities/backgrounds.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { colorMix as mix } from "../helpers/emitted.js";
import { emits, everyStatic } from "../helpers/rows.js";
import { themeOf, withFixtures } from "../helpers/theme.js";

/** The former default palette: every `error-*`, `info-*`, `success-*` and `general-*` row reads it. */
const palette = withFixtures(["colors"]);

/** The stops a `from-*` or `to-*` colour writes: two stops, each at its position slot. */
const TWO_STOPS =
	"var(--ri-gradient-position), var(--ri-gradient-from, transparent) var(--ri-gradient-from-position), var(--ri-gradient-to, transparent) var(--ri-gradient-to-position)";
/** The stops a `via-*` colour writes: the via stop between the two. */
const THREE_STOPS =
	"var(--ri-gradient-position), var(--ri-gradient-from, transparent) var(--ri-gradient-from-position), var(--ri-gradient-via) var(--ri-gradient-via-position), var(--ri-gradient-to, transparent) var(--ri-gradient-to-position)";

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
			// The percentage is written without float artifacts.
			["bg-error-500/[0.55]", { "background-color": mix("var(--color-error-500)", "55%") }],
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
		],
		palette,
	);
});

describe("gradient images", () => {
	const linear = "linear-gradient(var(--ri-gradient-stops))";
	const conic = "conic-gradient(var(--ri-gradient-stops))";
	const radial = "radial-gradient(var(--ri-gradient-stops))";

	emits([
		["bg-linear-to-r", { "--ri-gradient-position": "to right", "background-image": linear }],
		["bg-linear-45", { "--ri-gradient-position": "45deg", "background-image": linear }],
		["bg-linear-[125deg]", { "--ri-gradient-position": "125deg", "background-image": linear }],
		// A bare conic or radial gradient sets no position.
		["bg-conic", { "background-image": conic }],
		["bg-conic-45", { "--ri-gradient-position": "from 45deg", "background-image": conic }],
		["bg-radial", { "background-image": radial }],
		[
			"bg-radial-[circle_at_top]",
			{ "--ri-gradient-position": "circle at top", "background-image": radial },
		],
		// The modifier names the interpolation method; a hue method interpolates in oklch.
		[
			"bg-linear-to-r/oklab",
			{ "--ri-gradient-position": "to right in oklab", "background-image": linear },
		],
		[
			"bg-linear-to-r/shorter",
			{ "--ri-gradient-position": "to right in oklch shorter hue", "background-image": linear },
		],
		[
			"bg-linear-to-r/hsl",
			{ "--ri-gradient-position": "to right in hsl", "background-image": linear },
		],
		[
			"bg-linear-45/oklch",
			{ "--ri-gradient-position": "45deg in oklch", "background-image": linear },
		],
		[
			"bg-conic-45/longer",
			{ "--ri-gradient-position": "from 45deg in oklch longer hue", "background-image": conic },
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

describe("an alpha modifier", () => {
	// Every numeric spelling normalizes.
	emits(
		[
			["bg-error-500/[.5]", mix("var(--color-error-500)", "50%")],
			["bg-error-500/[0.50]", mix("var(--color-error-500)", "50%")],
			["bg-error-500/[0.5]", mix("var(--color-error-500)", "50%")],
			["bg-error-500/[50.0%]", mix("var(--color-error-500)", "50%")],
			// Full opacity is the colour itself.
			["bg-error-500/[1.0]", "var(--color-error-500)"],
			["bg-error-500/12.5", mix("var(--color-error-500)", "12.5%")],
			// Not a number: CSS for the browser.
			["bg-error-500/[var(--o)]", mix("var(--color-error-500)", "var(--o)")],
		].map(([cls, value]) => [cls, { "background-color": value }] as const),
		palette,
	);

	// Ignoring an unreadable modifier would paint a solid colour where the author
	// asked for a translucent one, silently; Tailwind 4.3.3 emits no rule for
	// any of these, and a class that produces nothing is noticed at once.
	emits(
		[
			"bg-error-500/50x",
			"bg-error-500/abc",
			"bg-error-500/(foo)",
			"bg-error-500/[]",
			"bg-current/50x",
			"bg-[#f00]/50x",
			"text-error-500/50x",
			"border-error-500/9x",
			"bg-(--brand)/50x",
		].map((cls) => [cls, null] as const),
		palette,
	);

	// A CSS-wide keyword is not a `<color>`: `color-mix(in oklab, inherit 50%,
	// transparent)` is invalid CSS a browser drops. The keyword is emitted
	// unwrapped and an alpha on it has no reading, so the class emits nothing;
	// Tailwind 4.3.3 emits no rule for these either.
	emits(
		[
			"bg-inherit/50",
			"text-inherit/50",
			"border-inherit/50",
			"ring-inherit/50",
			"shadow-inherit/50",
			"inset-shadow-inherit/50",
			"text-shadow-inherit/50",
			"drop-shadow-inherit/50",
			"bg-[inherit]/50",
			"bg-[revert]/50",
			"text-[unset]/50",
			"bg-[revert-layer]/[0.5]",
		].map((cls) => [cls, null] as const),
	);

	// A keyword without a modifier, and a colour keyword with one, are left alone.
	emits([
		["bg-inherit", { "background-color": "inherit" }],
		["shadow-inherit", { "--ri-shadow-color": "inherit" }],
		// `transparent` and `currentColor` are colours, not CSS-wide keywords.
		["bg-transparent/50", { "background-color": mix("transparent", "50%") }],
		["bg-current/50", { "background-color": mix("currentColor", "50%") }],
	]);

	describe("on a declared @color keyword is refused as on the built-in one", () => {
		emits(
			[
				["bg-kw", { "background-color": "inherit" }],
				["bg-kw/50", null],
			],
			themeOf("@color { kw: inherit; }"),
		);
	});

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

	// A modifier on the (--x) shorthand reads as on its bracket spelling.
	emits([
		["bg-(--brand)/50", { "background-color": mix("var(--brand)", "50%") }],
		["border-(--c)/25", { "border-color": mix("var(--c)", "25%") }],
		["decoration-(--c)/[.5]", { "text-decoration-color": mix("var(--c)", "50%") }],
		["fill-(--c)/(--o)", { fill: mix("var(--c)", "var(--o)") }],
		["outline-(--c)/75", { "outline-color": mix("var(--c)", "75%") }],
		[
			"from-(color:--c)/50",
			{ "--ri-gradient-from": mix("var(--c)", "50%"), "--ri-gradient-stops": TWO_STOPS },
		],
	]);

	it("on the (--x) shorthand parses as the bracket value plus the modifier", () => {
		const parsed = parseUtility("bg-(--brand)/50");
		expect(parsed.utility).toBe("bg");
		expect(parsed.value).toBe("[var(--brand)]/50");
		// A trailing slash with nothing after it is not a modifier.
		expect(parseUtility("bg-(--brand)/").value).not.toBe("[var(--brand)]/");
	});
});
