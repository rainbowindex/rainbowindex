/**
 * `@register` (directives/options.ts, `readRegister`): `@property` rules a
 * stylesheet declares, one definition shared by a list of names or one per
 * name, and how the build emits them.
 */

import { describe, expect, it } from "vitest";
import { type PropertyValues, ownDeclarations, readCSS } from "../helpers/engine/compiled-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

describe("@register", () => {
	it("grouped name list shares one definition across all names", () => {
		const theme = themeOf(`
			@register --ri-scroll-mask-top, --ri-scroll-mask-right, --ri-scroll-mask-bottom, --ri-scroll-mask-left {
				syntax: "<length>";
				inherits: false;
				initial-value: 0px;
			}
		`);
		expect(theme.registeredProperties).toEqual([
			{ name: "--ri-scroll-mask-top", syntax: '"<length>"', inherits: false, initial: "0px" },
			{
				name: "--ri-scroll-mask-right",
				syntax: '"<length>"',
				inherits: false,
				initial: "0px",
			},
			{
				name: "--ri-scroll-mask-bottom",
				syntax: '"<length>"',
				inherits: false,
				initial: "0px",
			},
			{ name: "--ri-scroll-mask-left", syntax: '"<length>"', inherits: false, initial: "0px" },
		]);
	});

	it("shared-defaults block: per-name entries take their value as initial-value", () => {
		const theme = themeOf(`
			@register {
				syntax: "<length>";
				inherits: true;
				--gap-sm: 4px;
				--gap-lg: 16px;
			}
		`);
		expect(theme.registeredProperties).toEqual([
			{ name: "--gap-sm", syntax: '"<length>"', inherits: true, initial: "4px" },
			{ name: "--gap-lg", syntax: '"<length>"', inherits: true, initial: "16px" },
		]);
	});

	it('defaults syntax to "*" (universal) and inherits to false; initial-value optional', () => {
		expect(themeOf(`@register --tw { }`).registeredProperties).toEqual([
			{ name: "--tw", syntax: '"*"', inherits: false, initial: undefined },
		]);
	});

	it("reads inherits as the one flag every option reads: true or false", () => {
		// `yes` and `on`-as-written used to read as a silent false. A value the
		// flag cannot take is reported (RI-1031) and leaves the default.
		const read = readTheme(`
			@register --a { syntax: "*"; inherits: yes; }
			@register --b { syntax: "*"; inherits: on; }
		`);
		expect(read.theme.registeredProperties.map((r) => [r.name, r.inherits])).toEqual([
			["--a", false],
			["--b", true],
		]);
		expect(read.codes).toEqual(["RI-1031"]);
		expect(withCode(read, "RI-1031")).toEqual([
			expect.stringContaining('Invalid @register inherits "yes"'),
		]);
	});

	it("reads the flag in any case, as CSS reads a keyword", () => {
		const theme = themeOf(`
			@register --a { syntax: "*"; inherits: TRUE; }
			@register --b { syntax: "*"; inherits: False; }
			@register --c { syntax: "*"; inherits: ON; }
		`);
		expect(theme.registeredProperties.map((r) => [r.name, r.inherits])).toEqual([
			["--a", true],
			["--b", false],
			["--c", true],
		]);
	});

	it("normalizes an unquoted syntax descriptor", () => {
		expect(
			themeOf(`@register --angle { syntax: <angle>; initial-value: 0deg; }`).registeredProperties,
		).toEqual([expect.objectContaining({ syntax: '"<angle>"' })]);
	});

	it("refuses a name that does not start with -- (RI-1028)", () => {
		const { theme, codes } = readTheme(
			`@register foo, --bar { syntax: "<length>"; initial-value: 0px; }`,
		);
		expect(codes).toEqual(["RI-1028"]);
		expect(theme.registeredProperties.map((r) => r.name)).toEqual(["--bar"]);
	});

	it("drops a typed property with no initial-value (RI-1029)", () => {
		const { theme, codes } = readTheme(`@register --x { syntax: "<color>"; }`);
		expect(codes).toEqual(["RI-1029"]);
		expect(theme.registeredProperties).toEqual([]);
	});

	it("takes the last definition of a name it declares twice (RI-1030)", () => {
		const { theme, codes } = readTheme(`
			@register --dup { syntax: "<length>"; initial-value: 1px; }
			@register --dup { syntax: "<length>"; initial-value: 9px; }
		`);
		expect(codes).toEqual(["RI-1030"]);
		expect(theme.registeredProperties).toEqual([
			{ name: "--dup", syntax: '"<length>"', inherits: false, initial: "9px" },
		]);
	});

	it("reports a block that declares no property (RI-1031)", () => {
		const { theme, codes } = readTheme(`@register { syntax: "<length>"; }`);
		expect(codes).toEqual(["RI-1031"]);
		expect(theme.registeredProperties).toEqual([]);
	});
});

describe("@register in a build", () => {
	/** The `@property` rules a build of `css` emits, in order: each name, with what its rule declares. */
	async function emitted(css: string): Promise<[string, PropertyValues][]> {
		const compiled = await compileStylesheet(entry(css));
		const rules: [string, PropertyValues][] = [];
		readCSS(compiled.css).walkAtRules("property", (rule) => {
			rules.push([rule.params, ownDeclarations(rule)]);
		});
		return rules;
	}

	it("emits one @property rule per registered name", async () => {
		const rules = await emitted(`
			@register --ri-scroll-mask-top, --ri-scroll-mask-bottom {
				syntax: "<length>";
				inherits: false;
				initial-value: 0px;
			}
			[data-ui="x"] { @apply block; }
		`);
		const definition = { syntax: '"<length>"', inherits: "false", "initial-value": "0px" };
		expect(rules).toEqual([
			["--ri-scroll-mask-top", definition],
			["--ri-scroll-mask-bottom", definition],
		]);
	});

	it("a registered property is emitted even when no utility references it", async () => {
		const rules = await emitted(`@register --standalone { syntax: "<number>"; initial-value: 0; }`);
		// `inherits` is a descriptor `@property` requires, written at its default.
		expect(rules).toEqual([
			["--standalone", { syntax: '"<number>"', inherits: "false", "initial-value": "0" }],
		]);
	});

	it("does not duplicate a @property the engine also emits for its own vars", async () => {
		// `mask-t-from-50%` makes the engine register --ri-mask-top-from-position.
		// Registering the same name via @register must not produce two blocks.
		const rules = await emitted(`
			@register --ri-mask-top-from-position { syntax: "<length-percentage>"; initial-value: 0%; }
			.m { @apply mask-t-from-50%; }
		`);
		const names = rules.map(([name]) => name);
		expect(names.filter((name) => name === "--ri-mask-top-from-position")).toHaveLength(1);
	});
});
