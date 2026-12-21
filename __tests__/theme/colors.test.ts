/**
 * Which `--color-*` variables an entry has (theme/color/colors.ts): one answer,
 * `colorVariables`, that the emitter (theme/color/declarations.ts), the colour
 * utilities, `--theme()` and its suggestions all read; and what a token's
 * variable holds, `colorToken`, which the emitter and the readers of a token
 * follow alike.
 */

import { describe, expect, it } from "vitest";
import {
	BUILTIN_COLORS,
	colorToken,
	colorVariables,
	POLES,
	resolveAliasTarget,
} from "../../src/theme/color/colors.js";
import { SPECIAL_COLOR_NAMES } from "../../src/vocabulary/colors.js";
import { compileFunctions } from "../helpers/engine/functions.js";
import { rows } from "../helpers/kit/rows.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { themeOf } from "../helpers/engine/theme.js";
import {
	SHAPE_COLORS,
	SHAPE_MATRIX,
	VIVID,
	writtenColors,
} from "../helpers/fixtures/fixture-colors.js";

const colors = SHAPE_COLORS;

describe("colorVariables follows an alias to where its chain ends", () => {
	rows(SHAPE_MATRIX, (name, { shape }) => {
		expect(colorVariables(colors, name)?.shape ?? null).toBe(shape);
	});
});

describe("colorVariables", () => {
	it("has no shape for a name the palette does not hold, an inherited one included", () => {
		expect(colorVariables(colors, "constructor")).toBeNull();
	});

	it("hands the emitter the definition the chain ends on, with the shape", () => {
		expect(colorVariables(colors, "accent")).toEqual({ shape: "stops", target: colors.brand });
		expect(colorVariables(colors, "surface")).toEqual({ shape: "single", target: colors.surface });
		expect(colorVariables(colors, "cleared")).toEqual({ shape: "single", target: colors.clear });
		expect(colorVariables(colors, "danger")).toEqual({
			shape: "single",
			target: { type: "keyword", value: "tomato" },
		});
		expect(colorVariables(colors, "loop")).toBeNull();
	});

	it("tells a missing link from a cycle", () => {
		expect(resolveAliasTarget(colors, "loop")).toEqual({ kind: "circular" });
		expect(resolveAliasTarget(colors, "nothing")).toEqual({ kind: "missing", name: "nothing" });
		expect(resolveAliasTarget(colors, "panel")).toEqual({
			kind: "color",
			name: "surface",
			def: colors.surface,
		});
	});
});

describe("colorToken", () => {
	it("answers a whole name with the entry that writes it, an alias as written", () => {
		expect(colorToken(colors, "surface")).toEqual({
			kind: "entry",
			name: "surface",
			def: colors.surface,
		});
		expect(colorToken(colors, "cleared")).toEqual({
			kind: "entry",
			name: "cleared",
			def: colors.cleared,
		});
	});

	it("answers a stop with the ramp its entry ends on, an alias of one included", () => {
		expect(colorToken(colors, "brand-500")).toEqual({
			kind: "stop",
			ramp: "brand",
			stop: 500,
			def: VIVID,
		});
		expect(colorToken(colors, "accent-450")).toEqual({
			kind: "stop",
			ramp: "accent",
			stop: 450,
			def: VIVID,
		});
	});

	it("answers a pole the palette leaves alone with the pole", () => {
		expect(colorToken(colors, "paper")).toEqual({ kind: "pole", name: "paper", def: POLES.paper });
		expect(colorToken({ ink: VIVID }, "ink")).toEqual({
			kind: "pole",
			name: "ink",
			def: POLES.ink,
		});
	});

	it("puts an entry of the whole name before the stop and the pole it shadows", () => {
		const shadowing = { brand: VIVID, "brand-500": colors.surface, paper: colors.duo };
		expect(colorToken(shadowing, "brand-500")?.kind).toBe("entry");
		expect(colorToken(shadowing, "paper")?.kind).toBe("entry");
	});

	it("answers no name under which nothing is written", () => {
		for (const token of ["brand", "clear", "loop", "dangling", "surface-500", "constructor"]) {
			expect(colorToken(colors, token), token).toBeNull();
		}
	});
});

describe("the builtin colours and the poles", () => {
	it("are the vocabulary's special names", () => {
		expect(new Set([...Object.keys(BUILTIN_COLORS), ...Object.keys(POLES)])).toEqual(
			SPECIAL_COLOR_NAMES,
		);
	});
});

describe("--theme() reads the variables the build writes", () => {
	const theme = themeOf("@color { surface: #fff; accent: surface; brand: 0.18 330; }");

	it("accepts an alias onto a single value, whose variable the build writes", () => {
		expect(compileFunctions("--theme(--color-accent)", theme)).toMatchObject({
			value: "var(--color-accent)",
			warnings: [],
		});
		// The emitter writes that variable, so the reference resolves.
		expect(writtenColors(theme.colors, { singles: new Set(["accent"]) })).toContainEqual([
			"--color-accent",
			"var(--color-surface)",
		]);
	});

	it("refuses a stop of a colour that has no stops", () => {
		expect(compileFunctions("--theme(--color-surface-500)", theme)).toMatchObject({
			codes: ["RI-2001"],
			warnings: [expect.stringContaining("--color-surface-500")],
		});
	});

	it("suggests the variables an entry has, not stops it does not", () => {
		const warningOf = (value: string) => compileFunctions(value, theme).warnings[0];
		expect(warningOf("--theme(--color-acent)")).toContain('Use "--color-accent".');
		expect(warningOf("--theme(--color-acent-500)")).not.toContain("--color-accent-500");
		expect(warningOf("--theme(--color-brnd-500)")).toContain('Use "--color-brand-500".');
	});

	it("keeps a colour class's suffix to colours with stops", () => {
		const result = compileClasses(["bg-accent", "bg-accent-500", "bg-brand-500"], theme);
		expect(result.rules.map((r) => r.selector)).toEqual([".bg-accent", ".bg-brand-500"]);
	});
});
