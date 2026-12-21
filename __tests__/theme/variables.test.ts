/**
 * The theme's variables (theme/tokens/variables.ts) are one table that `:root`,
 * `--theme()` and the token scan all read. These tests hold the readers to the
 * table rather than to each other: what `:root` writes is what `--theme()`
 * knows, value for value, and a family the table lists is one the scan records
 * and `:root` writes when a stylesheet reads it.
 */

import { describe, expect, it } from "vitest";
import { systemStack } from "../../src/fonts/model.js";
import { designTokenTree, type Token, type Tree } from "../../src/theme/tokens/design-tokens.js";
import { createTokenUsage, recordTokenReferences } from "../../src/theme/tokens/token-refs.js";
import { THEME_VARIABLES } from "../../src/theme/tokens/variables.js";
import { rootVariables } from "../helpers/engine/compiled-css.js";
import { compileFunctions, themeRefuses, themeValue } from "../helpers/engine/functions.js";
import { literalsOf } from "../helpers/checkout/module-source.js";
import { holdRule } from "../helpers/checkout/policy.js";
import { readRepoFile, sourceFiles } from "../helpers/checkout/repo.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { themeOf } from "../helpers/engine/theme.js";

/** A theme with at least one token in every family the table lists. */
const THEME_CSS = `
@spacing { base: 0.3rem; }
@fluid { min: 20rem; max: 80rem; }
@fluid text { min: 22rem; }
@fluid card { min: 10rem; max: 30rem; }
@color { brand: 0.2 250; ink2: #111; duo: red / blue; alias2: brand; kw: currentColor; }
@text { lg: 1.125rem, 1.75; tiny: 0.5rem; }
@font {
  display { family: "Inter"; from: google; weight: 300 700; features: "ss01"; }
  body: Georgia, serif;
}
@shadow { DEFAULT: 0 1px 2px red; soft: 0 0 8px var(--color-brand-500); }
@rounded { DEFAULT: 0.25rem; roof: 24px; }
@animate { spin { animation: spin 1s linear infinite; @keyframes spin { to { rotate: 360deg; } } } }
@duration { quick: 120ms; }
@ease { snappy: cubic-bezier(0.2, 0, 0, 1); }
@breakpoint { tab: 40rem; }
@weight { heavy: 900; }
@tracking { tight: -0.02em; }
@leading { snug: 1.3; }
@blur { soft: 2px; }
@z { modal: 50; }
@opacity { dim: 50%; }
`;

const theme = themeOf(THEME_CSS);

describe("THEME_VARIABLES", () => {
	it("has a row for every family a theme writes, each with variables in this theme", () => {
		for (const family of THEME_VARIABLES) {
			expect(family.variables(theme).length, family.prefix).toBeGreaterThan(0);
		}
	});

	it("is what `:root` writes, value for value, when a stylesheet reads every variable", async () => {
		const names = THEME_VARIABLES.flatMap((family) =>
			family.variables(theme).map(({ name }) => name),
		);
		const reader = `.reader {\n${names.map((name, i) => `  --r${i}: var(${name});`).join("\n")}\n}`;
		const { css } = await compileStylesheet(`${THEME_CSS}\n${reader}`);
		const root = rootVariables(css);
		expect(Object.keys(root).length).toBeGreaterThan(40);

		// Every variable `:root` writes is one `--theme()` knows.
		for (const name of Object.keys(root)) {
			expect(themeValue(name, theme), name).toBe(`var(${name})`);
		}
		// Every variable whose value the theme states is written as that value,
		// which `--theme(… inline)` writes too; one whose value it does not state
		// (a colour, a font slot) `--theme(… inline)` refuses, with RI-2002.
		for (const family of THEME_VARIABLES) {
			for (const { name, value } of family.variables(theme)) {
				const inline = compileFunctions(`--theme(${name} inline)`, theme);
				if (value === null) {
					expect(inline.codes, name).toEqual(["RI-2002"]);
				} else {
					expect(root[name], name).toBe(value);
					expect(inline, name).toMatchObject({ value, codes: [] });
				}
			}
		}
	});

	it("gives the token scan every family `:root` writes only when read", () => {
		// A read of a family's variable lands in the family's own set, and a read
		// of a family `:root` writes whole lands nowhere.
		for (const { prefix, write } of THEME_VARIABLES) {
			const usage = createTokenUsage();
			recordTokenReferences(`var(--${prefix}-probe)`, usage);
			const recorded = Object.entries(usage).flatMap(([set, names]) =>
				names.size === 0 ? [] : [[set, [...names]]],
			);
			expect(recorded, prefix).toEqual(
				typeof write === "string" ? [] : [[write.demand, ["probe"]]],
			);
		}
	});
});

describe("a font slot's settings variables", () => {
	const settings = themeOf(`
@font {
  display { family: "Inter"; from: google; features: "ss01"; }
  mono { family: "Fira Code"; from: google; variation: "wght" 450; }
  body: Georgia, serif;
}
`);
	it("are known to --theme() exactly where `:root` writes them, and RI-2001 elsewhere", () => {
		for (const name of ["--font-display--features", "--font-mono--variations"]) {
			expect(themeValue(name, settings), name).toBe(`var(${name})`);
		}
		// A slot whose @font sets neither, a slot @font leaves alone, and the
		// setting a slot's @font does not give it: nothing writes these.
		for (const name of [
			"--font-display--variations",
			"--font-mono--features",
			"--font-body--features",
			"--font-body--variations",
			"--font-sans--features",
			"--font-sans--variations",
		]) {
			expect(themeRefuses(name, settings), name).toEqual(["RI-2001"]);
		}
	});
});

describe("a font slot in `:root` and in tokens.json", () => {
	// One slot of each kind, beside the two built-ins `@font` leaves alone.
	const FONTS_CSS = `
@font {
  sans: Georgia, serif;
  display: system;
  body { family: var(--brand-font); }
  head { family: "Inter"; from: google; }
  file { family: "Brand"; face { src: url("/b.woff2"); } }
}
`;
	const SLOTS = ["sans", "serif", "mono", "display", "body", "head", "file"];

	it("has a family token for every slot `:root` writes, and a system slot's stack in both", async () => {
		const reader = `.reader {\n${SLOTS.map((s) => `  --r-${s}: var(--font-${s});`).join("\n")}\n}`;
		const { css } = await compileStylesheet(`${FONTS_CSS}\n${reader}`);
		const root = rootVariables(css);
		const font = designTokenTree(themeOf(FONTS_CSS)).font as Tree<Token>;
		const read = Object.fromEntries(
			SLOTS.map((slot) => [
				slot,
				{ root: root[`--font-${slot}`], json: (font[slot] as Token | undefined)?.json?.$value },
			]),
		);
		expect(read).toEqual({
			sans: { root: `"Georgia", serif`, json: "Georgia" },
			serif: { root: systemStack("serif"), json: systemStack("serif") },
			mono: { root: systemStack("mono"), json: systemStack("mono") },
			display: { root: systemStack("sans"), json: systemStack("sans") },
			body: { root: `var(--brand-font), ${systemStack("sans")}`, json: "var(--brand-font)" },
			head: { root: expect.stringMatching(/^"Inter", /), json: "Inter" },
			file: { root: expect.stringMatching(/^"Brand", /), json: "Brand" },
		});
	});
});

describe("the readers of the table", () => {
	it("spell no family's variable: a family's naming rule is its row's", () => {
		// A colour stop, a fluid family's fallback, a size's leading and a slot's
		// settings each used to be a rule in one of the readers, keyed by the
		// family's prefix — so a font setting read as a slot of its own name, and
		// `generate-tokens` kept a type table beside the rows. Each is a field of
		// its row now (`beyond`, `suffixes`, `path`, `type`). Every module is
		// read, so the next reader is held from the day it lands.
		const spelled = sourceFiles().flatMap((file) =>
			literalsOf(readRepoFile(file), file)
				.filter(({ text }) => THEME_VARIABLES.some(({ prefix }) => text.startsWith(`--${prefix}-`)))
				.map(({ text }) => ({ where: file, text })),
		);
		holdRule(
			spelled,
			{
				allowed: [
					{
						where: "src/fonts/model.ts",
						why: "`fontSlot`: the slot's names, which the font row reads",
					},
					{
						where: "src/theme/fluid.ts",
						why: "the fluid families' bounds, which the fluid row reads",
					},
					{
						where: "src/merge/prefix-props.generated.ts",
						why: "generated from the rows (`pnpm gen claims`)",
					},
					{
						where: "src/migrate/theme.ts",
						why: "Tailwind's own theme namespaces, which a migration reads",
					},
					{
						where: "src/migrate/preset-scales.ts",
						why: "Tailwind's own theme namespaces, which a migration reads",
					},
				],
				pending: [
					{
						where: "src/cascade/property-groups.ts",
						count: 2,
						to: "the scope names in theme/fluid.ts",
					},
				],
			},
			"read the family's variable off its THEME_VARIABLES row",
		);
	});
});
