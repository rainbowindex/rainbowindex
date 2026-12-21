/**
 * Bodies of options (directives/options.ts): `@fluid`, `@spacing`,
 * `@preflight`, `@cascade` and the option schemas the other directives share —
 * one reader, every unknown key and every unreadable value reported under the
 * code its directive has always used.
 *
 * Each directive checked its own keys by hand, and a silently dropped option
 * reads exactly like one that took effect.
 */

import { describe, expect, test } from "vitest";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { slotOf } from "../helpers/engine/fonts.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

describe("@fluid", () => {
	test("reads min, max, unit and multiplier, all of them or some", () => {
		expect(themeOf("@fluid { min: 20rem; max: 80rem; unit: vw; multiplier: 1.5; }").fluid).toEqual({
			min: "20rem",
			max: "80rem",
			unit: "vw",
			multiplier: 1.5,
		});
		expect(themeOf("@fluid { min: 20rem; }").fluid).toEqual({ min: "20rem" });
	});

	test("reads the text and spacing ranges from their modifiers", () => {
		const theme = themeOf(
			"@fluid text { min: 24rem; max: 90rem; unit: vw; }\n@fluid spacing { min: 18rem; max: 72rem; unit: vi; multiplier: 1.5; }",
		);
		expect(theme.familyFluid.text).toEqual({ min: "24rem", max: "90rem", unit: "vw" });
		expect(theme.familyFluid.spacing).toEqual({
			min: "18rem",
			max: "72rem",
			unit: "vi",
			multiplier: 1.5,
		});
	});

	test("merges consecutive blocks for one range instead of resetting it", () => {
		const theme = themeOf(
			"@fluid text { min: 24rem; }\n@fluid text { max: 90rem; }\n@fluid spacing { min: 18rem; multiplier: 1.5; }\n@fluid spacing { max: 72rem; }",
		);
		expect(theme.familyFluid.text).toEqual({ min: "24rem", max: "90rem" });
		expect(theme.familyFluid.spacing).toEqual({ min: "18rem", max: "72rem", multiplier: 1.5 });
	});

	test("fills the bound a named range leaves out from the global one, and merges its blocks", () => {
		// Every bound this used to assert was written by the range's own blocks,
		// so it passed with no filling at all: `short` states one bound.
		const theme = themeOf(
			"@fluid { min: 22rem; max: 88rem; }\n@fluid compact { max: 48rem; }\n@fluid wide { min: 48rem; max: 120rem; }\n@fluid compact { min: 24rem; }\n@fluid short { max: 40rem; }",
		);
		expect(theme.fluidRanges.compact).toEqual({ min: "24rem", max: "48rem" });
		expect(theme.fluidRanges.wide).toEqual({ min: "48rem", max: "120rem" });
		expect(theme.fluidRanges.short).toEqual({ min: "22rem", max: "40rem" });
	});

	// Each override was seeded with a copy of the global range when its own
	// block was read, so a global block written after it never reached it: the
	// answer depended on the order of the blocks.
	const overrides = "@fluid text { unit: vw; }\n@fluid compact { max: 48rem; }";
	test.each([
		[
			"the global range changed after them",
			`@fluid { min: 20rem; max: 80rem; }\n${overrides}\n@fluid { min: 30rem; max: 90rem; }`,
		],
		[
			"the global range changed before them",
			`@fluid { min: 20rem; max: 80rem; }\n@fluid { min: 30rem; max: 90rem; }\n${overrides}`,
		],
		[
			"the global range written after them alone",
			`${overrides}\n@fluid { min: 30rem; max: 90rem; }`,
		],
	])(
		"fills an override from the global range as it stands once every block is in: %s",
		(_order, css) => {
			const theme = themeOf(css);
			expect(theme.familyFluid.text).toEqual({ min: "30rem", max: "90rem", unit: "vw" });
			expect(theme.fluidRanges.compact).toEqual({ min: "30rem", max: "48rem" });
		},
	);

	test("reports a range once, under the block that states it, however many overrides read it", () => {
		const base = readTheme(
			"@fluid { min: 80rem; max: 20rem; }\n@fluid text { unit: vw; }\n@fluid spacing { multiplier: 2; }\n@fluid compact { min: 10rem; max: 48rem; }",
		);
		expect(base.codes).toEqual(["RI-1024"]);
		expect(base.diagnostics.map(({ span }) => span)).toEqual([base.directives[0].span]);
		// An override whose own bound makes the range wrong is its own report,
		// filed under the block that wrote the bound.
		const own = readTheme("@fluid { min: 20rem; max: 80rem; }\n@fluid text { max: 10rem; }");
		expect(own.codes).toEqual(["RI-1024"]);
		expect(own.diagnostics.map(({ span }) => span)).toEqual([own.directives[1].span]);
		// A later block that mends the range leaves nothing to report.
		expect(readTheme("@fluid { min: 80rem; max: 20rem; }\n@fluid { max: 90rem; }").codes).toEqual(
			[],
		);
	});

	test("reports a bound that is no rem length once, where it is written", () => {
		expect(
			readTheme(
				"@fluid { min: 20px; max: 80rem; }\n@fluid text { unit: vw; }\n@fluid { max: 90rem; }",
			).codes,
		).toEqual(["RI-1022"]);
	});

	test("takes container-query units", () => {
		expect(themeOf("@fluid text { unit: cqi; }").familyFluid.text?.unit).toBe("cqi");
	});

	test.each([
		// A unit it does not ramp in, a multiplier of 1, and a `min` that is no
		// rem length.
		[
			"@fluid { min: 40px; max: 20rem; unit: vh; multiplier: 1; }",
			["RI-1025", "RI-1026", "RI-1022"],
		],
		["@fluid text { min: 80rem; max: 20rem; }", ["RI-1024"]],
		["@fluid text { multiplier: 1.5; }", ["RI-1026"]],
		["@fluid bad name { min: 20rem; max: 80rem; }", ["RI-1027"]],
	])("reports what it cannot take in %s", (css, codes) => {
		expect(readTheme(css).codes).toEqual(codes);
	});

	test("reports a unit or a multiplier on a named range, and keeps the range", () => {
		const { theme, codes } = readTheme(
			"@fluid compact { min: 20rem; max: 48rem; unit: vw; }\n@fluid hero { min: 20rem; max: 48rem; multiplier: 3; }",
		);
		expect(codes).toEqual(["RI-1039", "RI-1026"]);
		expect(theme.fluidRanges.compact).toEqual({ min: "20rem", max: "48rem" });
		expect(theme.fluidRanges.hero).toEqual({ min: "20rem", max: "48rem" });
	});
});

describe("@spacing", () => {
	test("reads its base", () => {
		expect(themeOf("@spacing { base: 0.3rem; }").spacing.base).toBe("0.3rem");
	});

	test("takes no word without a value, and keeps the shipped base", () => {
		const { theme, codes } = readTheme("@spacing { !96; }");
		expect(codes).toEqual(["RI-1054"]);
		expect(theme.spacing.base).toBe("0.25rem");
	});
});

describe("@preflight", () => {
	test.each([
		["@preflight;", { core: true, forms: true }],
		["@preflight off;", { core: false, forms: false, modern: false }],
		["@preflight { core: on; forms: off; }", { core: true, forms: false, typography: true }],
	])("%s", (css, expected) => {
		expect(themeOf(css).preflight).toMatchObject(expected);
	});

	test("applies every block, each on top of the last", () => {
		expect(
			themeOf("@preflight { forms: off; }\n@preflight { interactive: off; }").preflight,
		).toMatchObject({ forms: false, interactive: false, core: true });
		// A selective re-enable after `off` keeps the rest off.
		expect(themeOf("@preflight off;\n@preflight { forms: on; }").preflight).toMatchObject({
			forms: true,
			core: false,
		});
	});

	test.each(["@preflight { }", "@preflight { /* every category */ }"])(
		"reads a body that states no category as the bare form: %s",
		(bare) => {
			// A comment states nothing: it used to make the body selective, so a
			// category an earlier block turned off stayed off.
			const { theme, codes } = readTheme(`@preflight { forms: off; }\n${bare}`);
			expect(codes).toEqual([]);
			expect(theme.preflight).toMatchObject({ forms: true, core: true });
		},
	);
});

describe("@cascade", () => {
	test("wraps everything in one layer, written as a statement", () => {
		expect(themeOf("@cascade utilities;").layer).toEqual({ mode: "one", name: "utilities" });
	});

	test("orders and names the layers, written as a body", () => {
		expect(
			themeOf(
				"@cascade {\n\torder: base, components, utilities;\n\tutilities: utilities;\n\tbase: base;\n}",
			).layer,
		).toEqual({
			mode: "split",
			order: ["base", "components", "utilities"],
			utilities: "utilities",
			base: "base",
		});
		expect(themeOf("@cascade { order: reset, base, utilities; }").layer).toEqual({
			mode: "split",
			order: ["reset", "base", "utilities"],
			utilities: null,
			base: null,
		});
	});

	test("is no layer config when there is no @cascade", () => {
		expect(themeOf(BRAND_COLOR).layer).toBeNull();
	});

	test("takes the last of several", () => {
		expect(themeOf("@cascade base;\n@cascade utilities;").layer).toEqual({
			mode: "one",
			name: "utilities",
		});
	});

	test("reports a key it does not know, naming it (RI-1120)", () => {
		const read = readTheme("@cascade { foo: bar; }");
		expect(read.codes).toEqual(["RI-1120"]);
		expect(withCode(read, "RI-1120")).toEqual([expect.stringContaining('"foo"')]);
	});
});

describe("an option a directive does not take is reported", () => {
	test.each([
		["@fluid { minn: 20rem; }", "RI-1054"],
		["@spacing { bsae: 1px; }", "RI-1054"],
		["@preflight { froms: off; }", "RI-1054"],
		["@color { brand { ramp: 0.18 330; inlin: true; } }", "RI-1127"],
		// The directives that always reported one keep their own codes.
		["@color dark { contrast: high; }", "RI-1104"],
		["@cascade { layers: base; }", "RI-1120"],
		["@register --a { syntax: '*'; inherit: true; }", "RI-1031"],
		["@rounded { --corner: 2; }", "RI-1122"],
		['@font { sans { family: "Inter"; wieght: 400; } }', "RI-1217"],
	])("%s", (css, code) => {
		expect(readTheme(css).codes).toEqual([code]);
	});

	test("the unknown key changes nothing", () => {
		const theme = themeOf("@fluid { minn: 20rem; }\n@spacing { bsae: 1px; }", {
			expecting: ["RI-1054"],
		});
		expect(theme.fluid).toEqual({});
		expect(theme.spacing.base).toBe("0.25rem");
	});
});

describe("a value an option cannot take is reported, and leaves the option as it was", () => {
	test("`@preflight { core: maybe }` does not switch core off", () => {
		const { theme, codes } = readTheme("@preflight { core: maybe; forms: off; }");
		expect(codes).toEqual(["RI-1054"]);
		expect(theme.preflight.core).toBe(true);
		expect(theme.preflight.forms).toBe(false);
	});

	test("a `@color` entry's flag takes true or false", () => {
		const bad = readTheme("@color { brand { ramp: 0.18 330; data-theme: yes; } }");
		expect(bad.codes).toEqual(["RI-1127"]);
		expect(bad.theme.colors.brand).not.toHaveProperty("themeable");
		const good = readTheme("@color { brand { ramp: 0.18 330; data-theme: true; } }");
		expect(good.codes).toEqual([]);
		expect(good.theme.colors.brand).toMatchObject({ themeable: true });
	});

	test("`@color dark` numbers must be numbers, and its mode auto or off", () => {
		const { theme, codes } = readTheme(
			"@color dark { chroma-boost: lots; hue-shift: 4; mode: sometimes; }",
		);
		expect(codes).toEqual(["RI-1127", "RI-1127"]);
		expect(theme.darkConfig).toMatchObject({ chromaBoost: 0, hueShift: 4, mode: "auto" });
	});

	test("an invalid --corner-scale is still RI-1121, and a comment above it still silences it", () => {
		expect(readTheme("@rounded { --corner-scale: -1; }").codes).toEqual(["RI-1121"]);
		expect(
			readTheme("@rounded {\n\t/* ri-disable-next-line RI-1121 */\n\t--corner-scale: -1;\n}").codes,
		).toEqual([]);
	});
});

describe("a modifier a directive cannot read is reported", () => {
	test("`@preflight of;` reads as `@preflight;`, and says so", () => {
		const { theme, codes } = readTheme("@preflight off;\n@preflight of;");
		expect(codes).toEqual(["RI-1054"]);
		expect(theme.preflight.core).toBe(true);
	});

	test("`@rounded squirclee;` sets no shape, and says so", () => {
		const { theme, codes } = readTheme("@rounded squirclee;");
		expect(codes).toEqual(["RI-1054"]);
		expect(theme.corner).toBeNull();
	});
});

describe("a removal in an option's block", () => {
	// A removal at the top of a body is the resolver's to report, by its row
	// (directives/resolver.test.ts); one level down, inside an entry's block,
	// it is an option set to a value it cannot take.
	test("an option inside a `@color` entry's block is left out, never removed", () => {
		const read = readTheme("@color { brand { ramp: 0.18 330; data-theme: true; dark: initial; } }");
		expect(read.codes).toEqual(["RI-1127"]);
		expect(withCode(read, "RI-1127")).toEqual([expect.stringContaining("sets dark to initial")]);
		expect(read.theme.colors.brand).toMatchObject({ type: "generative", themeable: true });
		expect(read.theme.colors.brand).not.toHaveProperty("dark");
	});
});

describe("one flag reader", () => {
	// Three boolean grammars became one: `true`/`false` and `on`/`off`, and
	// nothing else. A face's `preload` used to read `true`/`yes`/`on` as true
	// and anything else — `no` included — as a silent false.
	const face = (preload: string) =>
		`@font { sans { family: "Satoshi"; face: url("/fonts/s.woff2"); preload: ${preload}; } }`;

	test("`preload: no` is a value the option cannot take (RI-1217)", () => {
		const read = readTheme(face("no"));
		expect(read.codes).toEqual(["RI-1217"]);
		expect(withCode(read, "RI-1217")).toEqual([expect.stringContaining('"preload"')]);
		expect(slotOf(read.theme.fonts[0], "local").faces[0].preload).toBeUndefined();
	});

	test.each([
		["true", true],
		["on", true],
		["false", false],
		["off", false],
	])("`preload: %s` reads as %s", (value, expected) => {
		const { theme, codes } = readTheme(face(value));
		expect(codes).toEqual([]);
		expect(slotOf(theme.fonts[0], "local").faces[0].preload).toBe(expected);
	});

	test("a `@color` entry's flag and a `@preflight` category read the same spellings", () => {
		const { theme, codes } = readTheme(
			"@color { brand { ramp: 0.18 330; data-theme: on; parabolic: off; } }\n@preflight { core: true; forms: false; }",
		);
		expect(codes).toEqual([]);
		expect(theme.colors.brand).toMatchObject({ themeable: true, parabolic: false });
		expect(theme.preflight).toMatchObject({ core: true, forms: false });
	});

	test("the four words are keywords, read in any case", () => {
		// A CSS keyword is ASCII case-insensitive, so every flag the reader reads
		// takes `TRUE` as `true`: a face's, a colour entry's, a preflight category's.
		const { theme, codes } = readTheme(
			[
				face("TRUE"),
				"@color { brand { ramp: 0.18 330; data-theme: ON; parabolic: Off; } }",
				"@preflight { core: True; forms: FALSE; }",
			].join("\n"),
		);
		expect(codes).toEqual([]);
		expect(slotOf(theme.fonts[0], "local").faces[0].preload).toBe(true);
		expect(theme.colors.brand).toMatchObject({ themeable: true, parabolic: false });
		expect(theme.preflight).toMatchObject({ core: true, forms: false });
	});
});

describe("a keyword an option takes is read in any case, as CSS reads one", () => {
	test.each([
		["@fluid { unit: VW; }", (t: ResolvedTheme) => t.fluid.unit, "vw"],
		["@color dark { mode: OFF; }", (t: ResolvedTheme) => t.darkConfig.mode, "off"],
		["@color dark { variant: MEDIA; }", (t: ResolvedTheme) => t.darkConfig.variant.kind, "media"],
		["@preflight OFF;", (t: ResolvedTheme) => t.preflight.core, false],
	])("%s", (css, read, expected) => {
		const { theme, codes } = readTheme(css);
		expect(codes).toEqual([]);
		expect(read(theme)).toBe(expected);
	});
});

describe("a number an option takes is a CSS number", () => {
	test("`multiplier: 0x10` is no number, which `Number()` read as 16", () => {
		const { theme, codes } = readTheme("@fluid spacing { multiplier: 0x10; }");
		expect(codes).toEqual(["RI-1026"]);
		expect(theme.familyFluid.spacing?.multiplier).toBeUndefined();
	});
});

describe("an option row with a prelude and a body", () => {
	test("`@cascade <layer> { … }` reads the body and says what it dropped", () => {
		const read = readTheme("@cascade utilities { order: a, b; }");
		expect(read.codes).toEqual(["RI-1120"]);
		expect(withCode(read, "RI-1120")).toEqual([expect.stringContaining('"utilities"')]);
		expect(read.theme.layer).toMatchObject({ mode: "split", order: ["a", "b"] });
	});

	test("`@preflight off { … }` turns everything off and says what it dropped", () => {
		const { theme, codes } = readTheme("@preflight off { core: on; }");
		expect(codes).toEqual(["RI-1054"]);
		expect(theme.preflight.core).toBe(false);
	});
});
