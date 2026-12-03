/**
 * What an `@font` slot's name and family turn into: the `--font-<slot>` stack,
 * and the checks a name passes before it gets there.
 */
import { describe, expect, it } from "vitest";
import type { TokenDeclaration } from "../../src/css/print.js";
import { createThemeSnapshot } from "../../src/engine/theme-snapshot.js";
import { fontOutputOf } from "../../src/fonts/emit.js";
import { slotMetrics } from "../../src/fonts/metrics.js";
import { BUILT_IN_FONT_SLOTS } from "../../src/fonts/model.js";
import { SYSTEM_STACKS } from "../../src/fonts/model.js";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import { declaredProperties, parsed } from "../helpers/css-parse.js";
import { readFontSlots } from "../helpers/directive-bodies.js";
import { googleSlot } from "../helpers/fonts.js";
import { themeValue } from "../helpers/functions.js";
import { declsOf } from "../helpers/resolve.js";
import type { Heard } from "../helpers/diagnostics.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { entry } from "../helpers/test-project.js";
import { defaultTheme, themeOf } from "../helpers/theme.js";

/** The `--font-*` declarations a block's slots emit, and what reading it reported. */
function stacks(body: string): { variables: TokenDeclaration[] } & Heard {
	const { slots, ...said } = readFontSlots(body);
	return {
		variables: slots.flatMap((slot) => fontOutputOf(slot).variables),
		...said,
	};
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
			["--font-serif", `Serif, ${SYSTEM_STACKS.serif}`],
			["--font-display", '"My Font", serif'],
		]);
	});
});

describe("a family named like an Object member", () => {
	it("compiles, with no metrics to find", async () => {
		// The metrics table is an object literal: an inherited member read as a
		// row would throw inside the fallback arithmetic, as the family or as the
		// font its metrics are matched against.
		for (const name of ["constructor", "__proto__"]) {
			expect(slotMetrics(googleSlot({ family: name })), name).toEqual({ kind: "none" });
			expect(slotMetrics(googleSlot({ metrics: { kind: "auto", fallback: name } })), name).toEqual({
				kind: "missing",
				against: name,
				name,
			});
		}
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
			["--font-constructor", `"Inter", ${SYSTEM_STACKS.sans}`],
		]);
	});
});

describe("slot names", () => {
	it("skips a name that is not an identifier, in either form, with RI-1035", () => {
		const { variables, warnings, codes } = stacks(
			'my display { family: "Inter"; }\nbody.x > p { family: "Inter"; }\nhead line: "Inter";\nok: "Inter";',
		);
		expect(variables).toEqual([["--font-ok", `"Inter", ${SYSTEM_STACKS.sans}`]]);
		expect(codes).toEqual(["RI-1035", "RI-1035", "RI-1035"]);
		expect(warnings).toEqual([
			expect.stringContaining('Invalid @font entry key "my display"'),
			expect.stringContaining('Invalid @font entry key "body.x > p"'),
			expect.stringContaining('Invalid @font entry key "head line"'),
		]);
	});

	it("caps a block at 20 slots in the canonical form as in the declaration form", () => {
		const nested = readFontSlots(
			Array.from({ length: 25 }, (_, i) => `s${i} { family: "Font${i}"; }`).join("\n"),
		);
		const flat = readFontSlots(
			Array.from({ length: 25 }, (_, i) => `s${i}: "Font${i}";`).join("\n"),
		);
		expect([nested.slots.length, flat.slots.length]).toEqual([20, 20]);
		expect(nested.codes).toEqual(["RI-1216"]);
		expect(flat.warnings).toEqual(nested.warnings);
	});

	it("decodes an escaped canonical name as a key is decoded", () => {
		const { slots, codes } = readFontSlots('\\32 xl { family: "Inter"; }');
		expect(slots[0].slot).toBe("2xl");
		expect(codes).toEqual([]);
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
			["--font-sans", `var(--font-geist-sans), ${SYSTEM_STACKS.sans}`],
			["--font-mono", "var(--font-geist-mono), monospace"],
			["--font-brand", "env(--brand-font, sans-serif), Georgia"],
		]);
	});

	it("keeps the quotes inside the reference, and parses as one font-family", () => {
		const { variables, codes } = stacks('a { family: var(--x, "Font 2"); }');
		expect(codes).toEqual([]);
		const [[, value]] = variables;
		expect(value).toBe(`var(--x, "Font 2"), ${SYSTEM_STACKS.sans}`);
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
			["--font-a", `VAR(--X), ${SYSTEM_STACKS.sans}`],
			["--font-b", `Env(--Y), ${SYSTEM_STACKS.sans}`],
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
		expect(variables).toEqual([["--font-a", `"My Font", ${SYSTEM_STACKS.sans}`]]);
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
			["--font-sans", `"My Font", ${SYSTEM_STACKS.sans}`],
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
		expect(dropped.variables).toEqual([["--font-a", `"Inter", ${SYSTEM_STACKS.sans}`]]);
		expect(dropped.codes).toEqual(["RI-1217"]);
		expect(dropped.warnings[0]).toContain("It was dropped from the stack");
		// Nothing between two commas is nothing the author named.
		expect(stacks("a: Inter, , Arial;").codes).toEqual([]);
	});
});

describe("the built-in slots", () => {
	// BUILT_IN_FONT_SLOTS is the one list of them; every reader below takes it
	// from there, so these hold the readers to it rather than to a copy.
	const bare = defaultTheme();
	const declared = themeOf("@font { display: Georgia, serif; sans: system-ui; }");

	it.each(BUILT_IN_FONT_SLOTS)(
		"%s is a class, a variable and a system stack with no @font",
		async (slot) => {
			expect(declsOf(`font-${slot}`, bare)).toEqual({ "font-family": `var(--font-${slot})` });
			expect(themeValue(`--font-${slot}`, bare)).toBe(`var(--font-${slot})`);
			const names = enumerateClassNames(bare).classes.map((c) => c.name);
			expect(names).toContain(`font-${slot}`);
			const { css } = await compileStylesheet("", [`font-${slot}`]);
			expect(css).toContain(`--font-${slot}: ${SYSTEM_STACKS[slot]};`);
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
		expect(themeValue("--font-display--features", declared)).toBeNull();
	});
});
