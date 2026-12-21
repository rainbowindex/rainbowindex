/**
 * `@font` (directives/font.ts): which entries of a body are slots, written as
 * a nested rule or as a declaration, how many slots one body holds, a slot
 * block with no family, a removal inside a slot or a face, and the slots of
 * several `@font` directives in the theme.
 *
 * Most cases read one body on its own (helpers/engine/directive-bodies.ts), as the
 * resolver reads it; the ones about a removal, a slot with no family or
 * several `@font` directives read the whole stylesheet.
 *
 * A slot's family is font-family.test.ts's, its options are
 * font-slot-body.test.ts's, its faces are font-faces.test.ts's, and what an
 * `@font` diagnostic teaches is font-messages.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { parseFontBody } from "../helpers/engine/directive-bodies.js";
import { slotOf } from "../helpers/engine/fonts.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";

describe("an @font body", () => {
	it.each([
		[
			"declarations",
			'sans: "Inter" from google;\nserif: "Merriweather" from google;\nmono: "Fira Code" from google;',
		],
		[
			"nested rules and declarations",
			'sans { family: "Inter"; from: google; }\nserif: "Merriweather" from google;\nmono { family: "Fira Code"; from: google; }',
		],
	])("reads its slots in order, written as %s", (_written, body) => {
		const { slots, codes } = parseFontBody(body);
		expect(codes).toEqual([]);
		expect(slots).toMatchObject([
			{ slot: "sans", family: "Inter", kind: "google" },
			{ slot: "serif", family: "Merriweather", kind: "google" },
			{ slot: "mono", family: "Fira Code", kind: "google" },
		]);
	});

	it.each([
		["sans: system;", { slot: "sans", kind: "system" }],
		[
			'sans: "Inter", ui-sans-serif, sans-serif;',
			{ kind: "manual", fallback: ["ui-sans-serif", "sans-serif"] },
		],
		[
			'sans: "Inter",\n  ui-sans-serif,\n  sans-serif;',
			{ kind: "manual", family: "Inter", fallback: ["ui-sans-serif", "sans-serif"] },
		],
	])("reads a slot written as a declaration: %j", (body, expected) => {
		const { slots, codes } = parseFontBody(body);
		expect(codes).toEqual([]);
		expect(slots).toEqual([expect.objectContaining(expected)]);
	});

	it("reads a slot's options in a nested rule beside a slot written as a declaration", () => {
		const { slots, codes } = parseFontBody(
			'sans {\n\tfamily: "Inter";\n\tfrom: google;\n\tweight: 100 900;\n\tdisplay: optional;\n\tmetrics: "Arial" 107.64 90.49 22.48 0;\n}\nmono: "Fira Code" from google;',
		);
		expect(codes).toEqual([]);
		expect(slots.map((s) => s.slot)).toEqual(["sans", "mono"]);
		const sans = slotOf(slots[0], "google");
		expect(sans.face).toMatchObject({ weight: { text: "100 900" }, display: "optional" });
		expect(sans.metrics).toMatchObject({ kind: "manual", sizeAdjust: 107.64 });
		expect(slots[1].kind).toBe("google");
	});

	it("reads a family wrapped onto a second line before its from", () => {
		const { slots, codes } = parseFontBody(
			'sans { family: "Satoshi"\n  from google; weight: 300 900; }',
		);
		expect(codes).toEqual([]);
		const sans = slotOf(slots[0], "google");
		expect(sans.family).toBe("Satoshi");
		expect(sans.face).toMatchObject({
			source: { kind: "google" },
			weight: { text: "300 900" },
		});
	});

	it("reads its comments as nothing, at any depth", () => {
		const { slots, codes } = parseFontBody(
			'/* biome-ignore lint/correctness/noUnknownProperty: Rainbow Index custom directive syntax */\nsans: "Onest" from google;\n/* biome-ignore lint/correctness/noUnknownProperty: Rainbow Index custom directive syntax */\nmono {\n\tfamily: "Victor Mono";\n\tfrom: google;\n\t/* comment before config */\n\tweight: 300 700;\n}',
		);
		expect(codes).toEqual([]);
		expect(slots).toMatchObject([
			{ slot: "sans", family: "Onest" },
			{ slot: "mono", family: "Victor Mono" },
		]);
		expect(slotOf(slots[1], "google").face.weight?.text).toBe("300 700");
	});

	it("holds twenty slots, and drops and reports the ones past them (RI-1216)", () => {
		const slots = (count: number) =>
			parseFontBody(Array.from({ length: count }, (_, i) => `slot${i}: system;`).join("\n"));
		expect(slots(20)).toMatchObject({ codes: [] });
		expect(slots(20).slots).toHaveLength(20);
		expect(slots(21).slots).toHaveLength(20);
		expect(slots(21).codes).toEqual(["RI-1216"]);
	});

	it("caps a block at 20 slots in the nested form as in the declaration form", () => {
		const nested = parseFontBody(
			Array.from({ length: 25 }, (_, i) => `s${i} { family: "Font${i}"; }`).join("\n"),
		);
		const flat = parseFontBody(
			Array.from({ length: 25 }, (_, i) => `s${i}: "Font${i}";`).join("\n"),
		);
		expect([nested.slots.length, flat.slots.length]).toEqual([20, 20]);
		expect(nested.codes).toEqual(["RI-1216"]);
		expect(flat.warnings).toEqual(nested.warnings);
	});

	it("skips a name that is not an identifier, in either form, with RI-1035", () => {
		const { slots, warnings, codes } = parseFontBody(
			'my display { family: "Inter"; }\nbody.x > p { family: "Inter"; }\nhead line: "Inter";\nok: "Inter";',
		);
		expect(slots.map(({ slot }) => slot)).toEqual(["ok"]);
		expect(codes).toEqual(["RI-1035", "RI-1035", "RI-1035"]);
		expect(warnings).toEqual([
			expect.stringContaining('Invalid @font entry key "my display"'),
			expect.stringContaining('Invalid @font entry key "body.x > p"'),
			expect.stringContaining('Invalid @font entry key "head line"'),
		]);
	});

	it("decodes an escaped nested slot name as a key is decoded", () => {
		const { slots, codes } = parseFontBody('\\32 xl { family: "Inter"; }');
		expect(slots.map(({ slot }) => slot)).toEqual(["2xl"]);
		expect(codes).toEqual([]);
	});

	it("reports a slot with no family, and defines no slot (RI-1221)", () => {
		const { theme, codes } = readTheme("@font {\n\tbroken { weight: 400; }\n}");
		expect(codes).toEqual(["RI-1221"]);
		expect(theme.fonts).toEqual([]);
	});
});

describe("a removal in an @font slot", () => {
	// The resolver reports a removal at the top of a body that takes none
	// (RI-1054), but a slot's declarations are read one level down, by the slot
	// reader.

	it("is reported, `weight: initial` in a slot (RI-1054), and the slot still defined", () => {
		const read = readTheme('@font { sans { family: "Inter", sans-serif; weight: initial; } }');
		expect(read.codes).toEqual(["RI-1054"]);
		expect(withCode(read, "RI-1054")).toEqual([
			expect.stringMatching(/@font slot "sans" takes no removals.*"weight: initial"/),
		]);
		expect(read.theme.fonts.map((slot) => slot.slot)).toEqual(["sans"]);
	});

	it("written `!weight;` is text with no key (RI-1217), and the slot still defined", () => {
		const read = readTheme('@font { sans { family: "Inter", sans-serif; !weight; } }');
		expect(read.codes).toEqual(["RI-1217"]);
		expect(withCode(read, "RI-1217")).toEqual([expect.stringContaining("!weight")]);
		expect(read.theme.fonts.map((slot) => slot.slot)).toEqual(["sans"]);
	});

	it("is reported inside a face block too (RI-1054)", () => {
		const read = readTheme(
			'@font { sans { family: "Satoshi"; face { src: url("/fonts/Satoshi.woff2"); weight: initial; } } }',
		);
		expect(read.codes).toEqual(["RI-1054"]);
		expect(withCode(read, "RI-1054")).toEqual([
			expect.stringMatching(/@font slot "sans" face takes no removals/),
		]);
		expect(slotOf(read.theme.fonts[0], "local").faces).toHaveLength(1);
	});
});

describe("@font in the theme", () => {
	it("defines each slot of every @font directive, in order", () => {
		const theme = themeOf('@font { sans: "Inter" from google;\nmono: system; }');
		expect(theme.fonts.map((slot) => [slot.slot, slot.kind])).toEqual([
			["sans", "google"],
			["mono", "system"],
		]);
		expect(slotOf(theme.fonts[0], "google").family).toBe("Inter");
	});

	it("keeps only the last definition of a slot, and says so (RI-1215)", () => {
		const read = readTheme(
			'@font { sans: "Inter" from google; }\n@font { sans: "Onest" from google; }',
		);
		expect(read.theme.fonts.map((slot) => slotOf(slot, "google").family)).toEqual(["Onest"]);
		expect(read.codes).toEqual(["RI-1215"]);
		expect(withCode(read, "RI-1215")).toEqual([expect.stringContaining('"sans"')]);
	});
});
