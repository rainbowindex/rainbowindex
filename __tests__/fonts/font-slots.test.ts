/**
 * What an `@font` slot's name and family turn into: the `--font-<slot>` stack —
 * a reference kept verbatim, a family the trust boundary changed — and the
 * built-in slots every theme has.
 */
import { describe, expect, it } from "vitest";
import type { TokenDeclaration } from "../../src/css/print.js";
import { createThemeSnapshot } from "../../src/engine/theme-snapshot.js";
import { fontOutputOf } from "../../src/fonts/emit.js";
import { BUILT_IN_FONT_SLOTS, systemStack } from "../../src/fonts/model.js";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import { declaredProperties, parsed } from "../helpers/kit/css-parse.js";
import { parseFontBody } from "../helpers/engine/directive-bodies.js";
import type { Heard } from "../helpers/kit/diagnostics.js";
import { themeRefuses, themeValue } from "../helpers/engine/functions.js";
import { declsOf } from "../helpers/engine/resolve.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { shippedDefaults, themeOf } from "../helpers/engine/theme.js";

/** The `--font-*` declarations a block's slots emit, and what reading it reported. */
function stacks(body: string): { variables: TokenDeclaration[] } & Heard {
	const { slots, warnings, codes } = parseFontBody(body);
	return { variables: slots.flatMap((slot) => fontOutputOf(slot).variables), warnings, codes };
}

describe("a fallback the model keeps without its quotes", () => {
	it("quotes a fallback CSS cannot read bare, and leaves the rest as written", () => {
		const { variables, codes } = stacks(
			'body: "Inter", "Font 2", Georgia, "Times New Roman", "Font.X", "inherit", sans-serif;',
		);
		expect(codes).toEqual([]);
		expect(variables).toEqual([
			[
				"--font-body",
				'"Inter", "Font 2", Georgia, Times New Roman, "Font.X", "inherit", sans-serif',
			],
		]);
		// Bare, `Font 2` (a number is no identifier), `Font.X` and a CSS-wide
		// keyword each invalidate the whole font-family list.
		const declaration = `.a { font-family: ${variables[0][1]}; }`;
		expect(declaredProperties(declaration)).toEqual(["font-family"]);
	});
});

describe("a stack that starts with a keyword", () => {
	it("spells a generic family or system keyword bare, where a quote would make it a font name", () => {
		expect(
			stacks(
				"sans: system-ui, sans-serif; mono: ui-monospace, monospace; body: -apple-system, BlinkMacSystemFont, sans-serif;",
			),
		).toEqual({
			variables: [
				["--font-sans", "system-ui, sans-serif"],
				["--font-mono", "ui-monospace, monospace"],
				["--font-body", "-apple-system, BlinkMacSystemFont, sans-serif"],
			],
			warnings: [],
			codes: [],
		});
	});

	it("reads the keyword in any case, and keeps quoting a family name", () => {
		const { variables } = stacks('serif { family: Serif; } display: "My Font", serif;');
		expect(variables).toEqual([
			["--font-serif", `Serif, ${systemStack("serif")}`],
			["--font-display", '"My Font", serif'],
		]);
	});
});

describe("a family named like an Object member", () => {
	it("compiles", async () => {
		// The metrics table is an object literal, which a build reads every family
		// through: an inherited member read as a row would throw inside the
		// fallback arithmetic.
		for (const family of ['"Constructor"', '"__proto__"', '"Inter", constructor']) {
			const result = await compileStylesheet(
				entry(`@font { display { family: ${family}; face: url("/fonts/x.woff2"); } }`),
				["font-display"],
			);
			expect(result.css, family).toContain("--font-display:");
		}
	});

	it("falls back to the sans stack for a slot named `constructor`", () => {
		expect(stacks('constructor { family: "Inter"; }').variables).toEqual([
			["--font-constructor", `"Inter", ${systemStack("sans")}`],
		]);
	});
});

describe("a family that is a var()/env() reference", () => {
	it("emits the reference verbatim, ahead of the slot's fallbacks", () => {
		// The create-next-app Tailwind entry: `--font-sans: var(--font-geist-sans)`.
		// Sanitizing it made the family `var--font-geist-sans`, a font nobody has.
		const { variables, codes } = stacks(
			"sans { family: var(--font-geist-sans); }\nmono { family: var(--font-geist-mono), monospace; }\nbrand { family: env(--brand-font, sans-serif), Georgia; }",
		);
		expect(codes).toEqual([]);
		expect(variables).toEqual([
			["--font-sans", `var(--font-geist-sans), ${systemStack("sans")}`],
			["--font-mono", "var(--font-geist-mono), monospace"],
			["--font-brand", "env(--brand-font, sans-serif), Georgia"],
		]);
	});

	it("keeps the quotes inside the reference, and parses as one font-family", () => {
		const { variables, codes } = stacks('a { family: var(--x, "Font 2"); }');
		expect(codes).toEqual([]);
		const [[, value]] = variables;
		expect(value).toBe(`var(--x, "Font 2"), ${systemStack("sans")}`);
		// A value holding a `var()` is one lightningcss carries through rather
		// than parsing into a font-family list, so the check is that it survives
		// the round trip intact — an unbalanced quote would not.
		expect(parsed(`.a{font-family:${value}}`)).toContain('var(--x, "Font 2")');
	});

	it("reads the function name in any case, as CSS reads it", () => {
		// CSS function names are case-insensitive, so `VAR(--X)` is the same
		// reference as `var(--x)`. Reading it as a name sanitized it to `VAR--X`.
		const { variables, codes } = stacks("a { family: VAR(--X); }\nb { family: Env(--Y); }");
		expect(codes).toEqual([]);
		expect(variables).toEqual([
			["--font-a", `VAR(--X), ${systemStack("sans")}`],
			["--font-b", `Env(--Y), ${systemStack("sans")}`],
		]);
	});

	it("keeps sanitizing anything that is not one, and says so", () => {
		// The shape is bounded: one var()/env() around a name with an optional
		// fallback, and nothing that could leave the declaration.
		for (const family of ["notvar(--x)", "var(--x) Inter", "calc(--x)"]) {
			const { variables, codes } = stacks(`a { family: ${family}; }`);
			expect(codes, family).toEqual(["RI-1217"]);
			expect(variables[0][1], family).not.toContain(family);
		}
	});

	it("has nothing to load, and reports a slot that asks it to", () => {
		const { warnings, codes } = stacks("a { family: var(--x); from: google; }");
		expect(codes).toEqual(["RI-1217"]);
		expect(warnings[0]).toContain("also loads a font");
	});
});

describe("a family the trust boundary changes", () => {
	it("warns RI-1217 for every change, not only the one that empties it", () => {
		const { variables, warnings, codes } = stacks("a { family: My Font!!; }");
		expect(variables).toEqual([["--font-a", `"My Font", ${systemStack("sans")}`]]);
		expect(codes).toEqual(["RI-1217"]);
		expect(warnings[0]).toContain('reduced to "My Font"');
	});

	it("reduces the FAMILY and keeps the slot's own fallbacks", () => {
		// Reporting the change must not drop the declared stack with it: shipping
		// the system stack instead would be a second, unreported substitution on
		// top of the one the warning names.
		const { variables, warnings, codes } = stacks("sans: My Font!!, Inter;");
		expect(variables).toEqual([["--font-sans", '"My Font", Inter']]);
		expect(codes).toEqual(["RI-1217"]);
		expect(warnings[0]).toContain('family "My Font!!"');

		// Every entry of the stack is kept, in order, and a fallback the boundary
		// also changes is still reported on its own.
		const mono = stacks("mono: Cool<Font>, Menlo, monospace;");
		expect(mono.variables).toEqual([["--font-mono", '"CoolFont", Menlo, monospace']]);
		const both = stacks("sans: My Font!!, Other??;");
		expect(both.variables).toEqual([["--font-sans", '"My Font", Other']]);
		expect(both.codes).toEqual(["RI-1217", "RI-1217"]);

		// A slot that declared none still gets the system stack: no token may ship
		// a bare family name.
		expect(stacks("sans: My Font!!;").variables).toEqual([
			["--font-sans", `"My Font", ${systemStack("sans")}`],
		]);
	});

	it("still says an emptied family emits an empty variable", () => {
		const { warnings, codes } = stacks("a { family: (((; }");
		expect(codes).toEqual(["RI-1217"]);
		expect(warnings[0]).toContain("has no font family");
	});

	it("warns for a FALLBACK it changes, not only the slot's first family", () => {
		// A rewritten fallback is the same defect as a rewritten family: a name the
		// author can read in their own file, shipped as a family nobody has.
		const one = stacks("a: Inter, My Font!!;");
		expect(one.variables).toEqual([["--font-a", '"Inter", My Font']]);
		expect(one.codes).toEqual(["RI-1217"]);
		expect(one.warnings[0]).toContain('fallback "My Font!!"');
		expect(one.warnings[0]).toContain('reduced to "My Font"');

		const evil = stacks("a: Inter, url(evil.woff2);");
		expect(evil.variables).toEqual([["--font-a", '"Inter", "urlevil.woff2"']]);
		expect(evil.codes).toEqual(["RI-1217"]);
		expect(evil.warnings[0]).toContain('fallback "url(evil.woff2)"');

		// One warning per changed entry, and none for the entries left alone.
		const two = stacks("a: Inter, My Font!!, Helvetica, Other??;");
		expect(two.codes).toEqual(["RI-1217", "RI-1217"]);
		expect(stacks("a: Inter, Helvetica, Arial;").codes).toEqual([]);

		// An entry the sanitizer empties leaves the stack, and says so.
		const dropped = stacks("a: Inter, (((;");
		expect(dropped.variables).toEqual([["--font-a", `"Inter", ${systemStack("sans")}`]]);
		expect(dropped.codes).toEqual(["RI-1217"]);
		expect(dropped.warnings[0]).toContain("It was dropped from the stack");
		// Nothing between two commas is nothing the author named.
		expect(stacks("a: Inter, , Arial;").codes).toEqual([]);
	});
});

describe("the built-in slots", () => {
	// BUILT_IN_FONT_SLOTS is the one list of them; every reader below takes it
	// from there, so these hold the readers to it rather than to a copy.
	const bare = shippedDefaults();
	const declared = themeOf("@font { display: Georgia, serif; sans: system-ui; }");

	it.each(BUILT_IN_FONT_SLOTS)(
		"%s is a class, a variable and a system stack with no @font",
		async (slot) => {
			expect(declsOf(`font-${slot}`, bare)).toEqual({ "font-family": `var(--font-${slot})` });
			expect(themeValue(`--font-${slot}`, bare)).toBe(`var(--font-${slot})`);
			const names = enumerateClassNames(bare).classes.map((c) => c.name);
			expect(names).toContain(`font-${slot}`);
			const { css } = await compileStylesheet("", [`font-${slot}`]);
			expect(css).toContain(`--font-${slot}: ${systemStack(slot)};`);
		},
	);

	it("leaves a built-in slot `@font` configures off the snapshot's custom families", () => {
		// The merge layer starts with the built-ins; a configured `sans` is still
		// one of them, and only `display` is the project's own.
		const base = createThemeSnapshot(bare).fontFamilies;
		const added = [...createThemeSnapshot(declared).fontFamilies].filter((f) => !base.has(f));
		expect(added).toEqual(["display"]);
		expect([...base].sort()).toEqual([...BUILT_IN_FONT_SLOTS].sort());
	});

	it("offers each of a theme's slots once, the built-ins and the declared alike", () => {
		const names = enumerateClassNames(declared).classes.map((c) => c.name);
		for (const slot of [...BUILT_IN_FONT_SLOTS, "display"]) {
			expect(
				names.filter((n) => n === `font-${slot}`),
				slot,
			).toHaveLength(1);
		}
		expect(themeValue("--font-display", declared)).toBe("var(--font-display)");
		// Its `@font` sets no features, so `:root` writes no `--font-display--features`.
		expect(themeRefuses("--font-display--features", declared)).toEqual(["RI-2001"]);
	});
});
