/**
 * What the stylesheet holds for a font slot (src/fonts/emit.ts, `fontOutputOf`):
 * the rules that load it — each stylesheet it imports, each `@font-face` it
 * writes — printed, and the `--font-<slot>` stack with the settings `@font`
 * gives the slot.
 */

import { describe, expect, it } from "vitest";
import { printTokenBlock } from "../../src/css/print.js";
import { fontOutputOf } from "../../src/fonts/emit.js";
import { slotFaces } from "../../src/fonts/faces.js";
import { systemStack } from "../../src/fonts/model.js";
import { fileFace, googleSlot, localSlot, stackSlot, systemSlot } from "../helpers/engine/fonts.js";

/** The value of a slot's `--font-<slot>` stack. */
function stackOf(slot: Parameters<typeof fontOutputOf>[0]): string {
	const [[name, value]] = fontOutputOf(slot).variables;
	expect(name, "the stack's variable").toBe(`--font-${slot.slot}`);
	return value;
}

describe("fontOutputOf — the rules that load a slot", () => {
	// Each rule is printed in one place; the rest of the suite reads what it is
	// printed from.
	it("prints each @font-face as a block of its descriptors", () => {
		expect(
			fontOutputOf(
				localSlot({
					family: "Satoshi",
					faces: [fileFace("/fonts/Satoshi-Italic.woff2", { style: "italic", weight: "300 900" })],
				}),
			).fontFaces,
		).toEqual([
			'@font-face {\n  font-family: "Satoshi";\n  src: url("/fonts/Satoshi-Italic.woff2") format("woff2");\n  font-weight: 300 900;\n  font-style: italic;\n  font-display: swap;\n}',
		]);
	});

	it("prints each stylesheet a slot loads as an @import of its URL", () => {
		const slot = googleSlot();
		const { imports } = slotFaces(slot);
		expect(imports).toHaveLength(1);
		expect(fontOutputOf(slot).imports).toEqual(imports.map((url) => `@import url("${url}");`));
	});

	it("prints every @font-face the slot loads, in the order it loads them", () => {
		const slot = localSlot({
			faces: [fileFace("/fonts/inter.woff2"), fileFace("/fonts/inter-italic.woff2")],
		});
		const loaded = slotFaces(slot).fontFaces;
		expect(loaded).toHaveLength(3);
		expect(fontOutputOf(slot).fontFaces).toEqual(
			loaded.map((descriptors) => printTokenBlock("@font-face", descriptors)),
		);
	});
});

describe("fontOutputOf — a slot that loads nothing", () => {
	it.each(["sans", "mono"] as const)("writes the %s system stack, and no face", (slot) => {
		const result = fontOutputOf(systemSlot(slot));
		expect(result.fontFaces).toEqual([]);
		expect(result.imports).toEqual([]);
		expect(result.variables).toEqual([[`--font-${slot}`, systemStack(slot)]]);
	});

	it("writes a manual stack's own fallbacks as given, with no default stack after them", () => {
		const result = fontOutputOf(stackSlot({ fallback: ["Arial", "sans-serif"] }));
		expect(result.fontFaces).toEqual([]);
		expect(result.variables).toEqual([["--font-sans", '"Inter", Arial, sans-serif']]);
	});

	it("appends the system stack to a manual stack with no fallbacks", () => {
		expect(stackOf(stackSlot({ fallback: [] }))).toBe(`"Inter", ${systemStack("sans")}`);
	});

	it.each([
		["features", { features: '"ss01" on' }, ["--font-sans--features", '"ss01" on']],
		["variation", { variation: '"wght" 500' }, ["--font-sans--variations", '"wght" 500']],
	])("writes a manual stack's %s as a variable of its own", (_what, init, variable) => {
		const { variables } = fontOutputOf(stackSlot(init));
		expect(variables).toHaveLength(2);
		expect(variables[1]).toEqual(variable);
	});
});

describe("fontOutputOf — a web font's stack", () => {
	it("stacks the family over its metrics-matched fallback, then the system stack", () => {
		expect(fontOutputOf(googleSlot()).variables).toEqual([
			["--font-sans", `"Inter", "Inter Fallback", ${systemStack("sans")}`],
		]);
	});

	it.each([
		["sans", "Inter"],
		["mono", "JetBrains Mono"],
		["serif", "Playfair Display"],
	] as const)("ends the %s variable with that slot's system stack", (slot, family) => {
		expect(stackOf(googleSlot({ slot, family, fallback: [] }))).toBe(
			`"${family}", "${family} Fallback", ${systemStack(slot)}`,
		);
	});

	it("puts a slot's own fallbacks where the system stack would be", () => {
		expect(stackOf(googleSlot({ fallback: ["Helvetica", "Arial"] }))).toBe(
			'"Inter", "Inter Fallback", Helvetica, Arial',
		);
	});

	it("names the fallback family of manual metrics, and none when the metrics are none", () => {
		const manual = {
			kind: "manual",
			sizeAdjust: 101.5,
			ascent: 91,
			descent: 21,
			lineGap: 1,
		} as const;
		expect(stackOf(googleSlot({ metrics: manual }))).toBe(
			`"Inter", "Inter Fallback", ${systemStack("sans")}`,
		);
		expect(stackOf(googleSlot({ metrics: { kind: "none" } }))).toBe(
			`"Inter", ${systemStack("sans")}`,
		);
	});

	it("stacks a local slot of a family the table does not know on the system stack alone", () => {
		const slot = localSlot({
			family: "Satoshi",
			faces: [
				fileFace("/fonts/Satoshi.woff2", { style: "normal" }),
				fileFace("/fonts/Satoshi-Italic.woff2", { style: "italic" }),
			],
		});
		expect(stackOf(slot)).toBe(`"Satoshi", ${systemStack("sans")}`);
	});

	it("writes features and variation as variables of their own", () => {
		const { variables } = fontOutputOf(
			googleSlot({ features: '"cv01" on', variation: '"wght" 600' }),
		);
		expect(variables.map(([name]) => name)).toEqual([
			"--font-sans",
			"--font-sans--features",
			"--font-sans--variations",
		]);
		expect(variables.slice(1)).toEqual([
			["--font-sans--features", '"cv01" on'],
			["--font-sans--variations", '"wght" 600'],
		]);
	});
});
