/**
 * An `@font` slot's faces (directives/font-slot-build.ts, from the face
 * entries font-slot-body.ts reads): the files a slot loads, the descriptors
 * each face takes from the slot unless it sets its own, a face's weight, the
 * faces that duplicate one another (RI-1214), and a face default the slot
 * cannot take.
 *
 * Some cases read one slot on its own (helpers/engine/directive-bodies.ts), as the
 * resolver reads it; the rest read the whole stylesheet.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { nestedSlot, parseFontBody } from "../helpers/engine/directive-bodies.js";
import { file, slotOf, styleText } from "../helpers/engine/fonts.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { readTheme } from "../helpers/engine/theme.js";

describe("an @font slot", () => {
	// A face's own options are read once, as the slot's defaults are, before
	// the slot's kind is known: a Google or referenced slot drops its faces,
	// but an option no face takes is still reported, ahead of what the kind
	// then says about the faces (RI-1204 for Google).
	it("reports a face option no slot knows, in a Google or a referenced slot as in a local one", () => {
		const face = 'face { src: url("/a.woff2"); bogus: 1; }';
		const unknown = 'Unknown @font option "bogus" in slot "sans". The entry was ignored.';
		const local = parseFontBody(`sans { family: "Brand"; ${face} }`);
		expect(local.codes).toEqual(["RI-1217"]);
		expect(local.warnings).toEqual([expect.stringContaining(unknown)]);
		const google = parseFontBody(`sans { family: "Roboto"; from: google; ${face} }`);
		expect(google.codes).toEqual(["RI-1217", "RI-1204"]);
		expect(google.warnings[0]).toContain(unknown);
		const reference = parseFontBody(`sans { family: var(--brand); ${face} }`);
		expect(reference.codes).toEqual(["RI-1217", "RI-1217"]);
		expect(reference.warnings[0]).toContain(unknown);
	});

	it("gives a provider's face the slot's descriptors", () => {
		const { slot, codes } = nestedSlot(
			'"Inter" from google',
			"weight: 100 900; display: optional;",
			"google",
		);
		expect(codes).toEqual([]);
		expect(slot.face.weight?.text).toBe("100 900");
		expect(slot.face.display).toBe("optional");
	});

	it("loads its faces from files, each inheriting the slot's descriptors unless it sets its own", () => {
		const { slot, codes } = nestedSlot(
			'"Satoshi"',
			'weight: 300 900; face: url("/fonts/Satoshi.woff2"); face { src: url("/fonts/Satoshi-Italic.woff2"); style: italic; }',
			"local",
		);
		expect(codes).toEqual([]);
		expect(slot.faces.map((face) => face.source)).toEqual([
			file("/fonts/Satoshi.woff2"),
			file("/fonts/Satoshi-Italic.woff2"),
		]);
		expect(slot.faces.map((face) => face.weight?.text)).toEqual(["300 900", "300 900"]);
		expect(slot.faces.map((face) => styleText(face.style))).toEqual([undefined, "italic"]);
	});

	it("reads a face block as how a face is written, with the source's default style", () => {
		const { theme, codes } = readTheme(
			'@font {\n\tdisplay {\n\t\tfamily: "Satoshi";\n\t\tweight: 300 900;\n\t\tface { src: url("/fonts/S.woff2"); }\n\t\tface { src: url("/fonts/S-Italic.woff2"); style: italic; }\n\t}\n}',
		);
		expect(codes).toEqual([]);
		// The first face states no style, so it has the source's default, `normal`.
		const { faces } = slotOf(theme.fonts[0], "local");
		expect(faces).toMatchObject([
			{ source: file("/fonts/S.woff2"), weight: { text: "300 900" } },
			{
				source: file("/fonts/S-Italic.woff2"),
				weight: { text: "300 900" },
				style: { kind: "keywords", words: ["italic"] },
			},
		]);
		expect(faces[0].style).toBeUndefined();
	});

	it("reads face blocks in a nested rule", () => {
		const { slots, codes } = parseFontBody(
			'sans {\n\tfamily: "Satoshi";\n\tweight: 300 900;\n\tface { src: url("/fonts/Satoshi.woff2"); style: normal; }\n\tface { src: url("/fonts/Satoshi-Italic.woff2"); style: italic; }\n}',
		);
		expect(codes).toEqual([]);
		const { faces } = slotOf(slots[0], "local");
		expect(faces.map((face) => styleText(face.style))).toEqual(["normal", "italic"]);
	});

	it("keeps an unquoted url(https://…) and the declaration after it", () => {
		const { slot, codes } = nestedSlot(
			'"Satoshi"',
			'face: url(https://cdn.x/Satoshi.woff2); features: "cv11";',
			"local",
		);
		expect(codes).toEqual([]);
		expect(slot.faces[0].source).toEqual(file("https://cdn.x/Satoshi.woff2"));
		expect(slot.features).toBe('"cv11"');
	});

	it("takes unicode-range as a default for every face, which a face's own overrides", () => {
		const { slot, codes } = nestedSlot(
			'"Satoshi"',
			'face: url("/a.woff2"); face { src: url("/b.woff2"); weight: 700; unicode-range: U+400-4FF; } unicode-range: U+0-FF;',
			"local",
		);
		expect(codes).toEqual([]);
		expect(slot.faces.map((face) => face.unicodeRange)).toEqual(["U+0-FF", "U+400-4FF"]);
	});
});

/**
 * A stylesheet of one `sans` slot holding `faces`, and a utility that reads
 * it, so a build emits the faces.
 */
const facesIn = (faces: string) =>
	`@font { sans { family: "Inter"; ${faces} } }\n@utility x { font-family: var(--font-sans); }`;

describe("an @font face's weight", () => {
	it("names a weight, or is reported and left out", () => {
		const read = readTheme(facesIn('face { src: url("/a.woff2"); weight: heavy; }'));
		expect(read.warnings).toEqual([
			'[RI-1217] @font option "weight" in slot "sans" has the value "heavy", which names no weight. Write a number, `normal` or `bold`, a range such as `300 900` or a list such as `400, 700`. The entry was ignored.',
		]);
		expect(slotOf(read.theme.fonts[0], "local").faces[0].weight).toBeUndefined();
	});

	it.each(["var(--w)", "--theme(--weight-book inline)", "400 var(--w)"])(
		"refuses %s on a Google face, whose weight goes into a URL no compile reaches (RI-1217)",
		(weight) => {
			const read = readTheme(
				`@font { sans { family: "Inter"; from: google; weight: ${weight}; } }`,
			);
			expect(read.codes).toEqual(["RI-1217"]);
			expect(withCode(read, "RI-1217")[0]).toContain('"weight" in slot "sans"');
			expect(withCode(read, "RI-1217")[0]).toContain("holds a call");
			expect(slotOf(read.theme.fonts[0], "google").face.weight).toBeUndefined();
		},
	);

	it("takes a call on a file face, whose @font-face is compiled", () => {
		const { theme, codes } = readTheme(facesIn('face { src: url("/a.woff2"); weight: var(--w); }'));
		expect(codes).toEqual([]);
		expect(slotOf(theme.fonts[0], "local").faces[0].weight?.text).toBe("var(--w)");
	});

	it("is one weight however its list is spaced, so two such faces are one duplicate (RI-1214)", () => {
		expect(
			readTheme(
				facesIn(
					'face { src: url("/a.woff2"); weight: 400,700; } face { src: url("/b.woff2"); weight: 400, 700; }',
				),
			).codes,
		).toEqual(["RI-1214"]);
	});

	it("counts only the faces the slot emits: one RI-1201 skipped duplicates nothing", () => {
		const { codes } = readTheme(
			facesIn('face { src: url("fonts/a.woff2"); } face { src: url("/fonts/b.woff2"); }'),
		);
		expect(codes).toEqual(["RI-1201"]);
	});

	it("counts two faces whose styles RI-1203 collapses to one as duplicates (RI-1214)", () => {
		const { codes } = readTheme(
			facesIn(
				'face { src: url("/a.woff2"); style: normal italic; } face { src: url("/b.woff2"); style: normal; }',
			),
		);
		expect(codes).toEqual(["RI-1203", "RI-1214"]);
	});
});

describe("an @font face's unicode-range", () => {
	const ranged = (url: string, range: string) =>
		`face { src: url("/${url}.woff2"); unicode-range: ${range}; }`;
	const plain = (url: string) => `face { src: url("/${url}.woff2"); }`;

	it("subsets a family: 2 faces that differ only by range both stand, and nothing warns", async () => {
		const source = facesIn(`${ranged("l", "U+0-FF")} ${ranged("c", "U+400-4FF")}`);
		const { codes, css } = await compileStylesheet(source, ["font-sans"]);
		expect(codes).toEqual([]);
		expect(css).toContain("unicode-range: U+0-FF;");
		expect(css).toContain("unicode-range: U+400-4FF;");
	});

	it.each([
		["overlapping ranges", ranged("a", "U+0-FF"), ranged("b", "U+80-17F")],
		[
			"a first face with no range, which supplies what a later range doesn't",
			plain("a"),
			ranged("b", "U+400-4FF"),
		],
	])("keeps quiet about %s", (_, first, second) => {
		expect(readTheme(facesIn(`${first} ${second}`)).codes).toEqual([]);
	});

	it.each([
		["one range", ranged("a", "U+0-FF"), ranged("b", "U+0-FF")],
		[
			"one range in another case with other zeros",
			ranged("a", "U+0-FF"),
			ranged("b", "u+0000-00ff"),
		],
		["one range as a wildcard", ranged("a", "U+400-4FF"), ranged("b", "U+4??")],
		["one list in another order", ranged("a", "U+0-FF, U+131"), ranged("b", "U+131,U+0-FF")],
		["no range on either", plain("a"), plain("b")],
		["no range, then the whole of Unicode written out", plain("a"), ranged("b", "U+0-10FFFF")],
		["a range that isn't one, written twice", ranged("a", "latin"), ranged("b", "latin")],
	])("counts %s as a duplicate (RI-1214)", (_, first, second) => {
		expect(readTheme(facesIn(`${first} ${second}`)).codes).toEqual(["RI-1214"]);
	});

	it("counts a range from the slot's default as the face's own", () => {
		const css = facesIn('unicode-range: U+0-FF; face: url("/a.woff2"); face: url("/b.woff2");');
		expect(readTheme(css).codes).toEqual(["RI-1214"]);
		const other = `unicode-range: U+0-FF; face: url("/a.woff2"); ${ranged("b", "U+400-4FF")}`;
		expect(readTheme(facesIn(other)).codes).toEqual([]);
	});

	it("takes the weight and style into account, so one range on 2 weights is no duplicate", () => {
		const faces =
			'face { src: url("/a.woff2"); unicode-range: U+0-FF; } face { src: url("/b.woff2"); unicode-range: U+0-FF; weight: 700; }';
		expect(readTheme(facesIn(faces)).codes).toEqual([]);
	});

	it("names the range of a duplicate as written, and its way out", () => {
		const { warnings } = readTheme(facesIn(`${ranged("a", "U+0-FF")} ${ranged("b", "u+0-ff")}`));
		expect(warnings).toEqual([
			'[RI-1214] @font slot "sans" has duplicate faces with weight "400", style "normal" and unicode-range "u+0-ff". The later @font-face wins. Remove the duplicate, or give it a distinct weight, style or unicode-range.',
		]);
	});

	it("reports a later face with no range, which covers every character the earlier does (RI-1214)", () => {
		const { warnings } = readTheme(facesIn(`${ranged("c", "U+400-4FF")} ${plain("base")}`));
		expect(warnings).toEqual([
			'[RI-1214] @font slot "sans" has a face at "/base.woff2" that covers every character, after another with weight "400" and style "normal". The later @font-face wins. Put it first, or give it a narrower unicode-range.',
		]);
	});

	it("reports a later face with no range once, however many ranged faces it follows", () => {
		const faces = `${ranged("a", "U+0-FF")} ${ranged("b", "U+400-4FF")} ${plain("base")}`;
		expect(readTheme(facesIn(faces)).codes).toEqual(["RI-1214"]);
	});
});

describe("a face default the slot cannot take", () => {
	// The defaults were read only by the kinds of slot that write a face, so a
	// system stack, a referenced family and a stack of files said different
	// things about one bad value. They are read once now, before the kind.
	it.each([
		["system", "system", "", "system"],
		["a referenced family", "var(--font-app)", "", "reference"],
		[
			"a stack of two files",
			"Inter",
			'face { src: url("/a.woff2"); } face { src: url("/b.woff2"); weight: 700; }',
			"local",
		],
	] as const)("is reported once on %s", (_, family, faces, kind) => {
		expect(nestedSlot(family, `weight: heavy; ${faces}`, kind).codes).toEqual(["RI-1217"]);
	});
});
