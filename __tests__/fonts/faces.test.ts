/**
 * What a font slot loads (src/fonts/faces.ts), as data: a Google face's
 * stylesheet URL, a file face's `@font-face` as its descriptors, and the
 * fallback face sized by the metrics the slot matches (fonts/metrics.ts) ahead
 * of what it loads.
 */

import { describe, expect, it } from "vitest";
import { slotFaces } from "../../src/fonts/faces.js";
import { slotMetrics } from "../../src/fonts/metrics.js";
import type { FileFace, FontMetrics, LoadedSlot } from "../../src/fonts/model.js";
import { fileFace, googleFace, googleSlot, localSlot } from "../helpers/fonts.js";

/** The CSS API v2 URL every Google face's stylesheet starts with. */
const CSS2 = "https://fonts.googleapis.com/css2?family=";

/** The fallback face a family stands on while it loads, sized by `metrics`, as its descriptors. */
const fallbackFace = (family: string, metrics: FontMetrics) => [
	["font-family", `"${family} Fallback"`],
	["src", `local("${metrics.fallback}")`],
	["size-adjust", `${metrics.sizeAdjust}%`],
	["ascent-override", `${metrics.ascent}%`],
	["descent-override", `${metrics.descent}%`],
	["line-gap-override", `${metrics.lineGap}%`],
];

/** The fallback faces `slot` stands on: one sized by the metrics it matches, or none. */
function matchedFallback(slot: LoadedSlot) {
	const matched = slotMetrics(slot);
	return matched.kind === "found" ? [fallbackFace(slot.family, matched.metrics)] : [];
}

/** A local slot of `faces` that writes no fallback face, so its faces are all it writes. */
const files = (...faces: FileFace[]) => localSlot({ metrics: { kind: "none" }, faces });

describe("a Google face's stylesheet URL", () => {
	it.each([
		["one weight, upright", { weight: "400", style: "normal" }, "Inter:wght@400&display=swap"],
		[
			"a range, with the source's styles",
			{ weight: "100 900" },
			"Inter:ital,wght@0,100..900;1,100..900&display=swap",
		],
		[
			"a range, upright and italic",
			{ weight: "100 900", style: "normal italic" },
			"Inter:ital,wght@0,100..900;1,100..900&display=swap",
		],
		["a comma list", { weight: "400,700", style: "normal" }, "Inter:wght@400;700&display=swap"],
		// The comma decides: read by its space, it is the malformed range `400,..700`.
		[
			"a spaced comma list",
			{ weight: "400, 700", style: "normal" },
			"Inter:wght@400;700&display=swap",
		],
		[
			"a spaced comma list in italic, a tuple per weight",
			{ weight: "400, 700", style: "italic" },
			"Inter:ital,wght@0,400;1,400;0,700;1,700&display=swap",
		],
		[
			"the display strategy the face names",
			{ display: "optional" },
			"Inter:ital,wght@0,100..900;1,100..900&display=optional",
		],
	])("writes %s", (_what, init, query) => {
		expect(slotFaces(googleSlot({ face: googleFace(init) })).imports).toEqual([`${CSS2}${query}`]);
	});

	it("writes a space in a family name as +", () => {
		expect(slotFaces(googleSlot({ family: "Open Sans" })).imports).toEqual([
			`${CSS2}Open+Sans:ital,wght@0,100..900;1,100..900&display=swap`,
		]);
	});
});

describe("the metrics-matched fallback face", () => {
	it("is a local fallback with the metrics overrides, ahead of what the slot loads", () => {
		const metrics = { fallback: "Arial", sizeAdjust: 107.64, ascent: 90.49, descent: 22.48 };
		const faces = slotFaces(googleSlot({ metrics: { kind: "manual", ...metrics, lineGap: 0 } }));
		expect(faces.fontFaces).toEqual([fallbackFace("Inter", { ...metrics, lineGap: 0 })]);
		expect(faces.fallbackFamily).toBe("Inter Fallback");
	});

	it("escapes the fallback font name against CSS string breakout", () => {
		const [face] = slotFaces(
			googleSlot({
				metrics: {
					kind: "manual",
					fallback: 'Ari"al\\',
					sizeAdjust: 100,
					ascent: 90,
					descent: 22,
					lineGap: 0,
				},
			}),
		).fontFaces;
		expect(face).toContainEqual(["src", 'local("Ari\\"al\\\\")']);
	});

	it.each([
		["the table's numbers for the family", googleSlot()],
		["the first fallback the table knows", googleSlot({ fallback: ["NotAFont", "Verdana"] })],
		[
			"the author's numbers",
			googleSlot({
				metrics: { kind: "manual", sizeAdjust: 100, ascent: 90, descent: 22, lineGap: 0 },
			}),
		],
		["no metrics asked for", googleSlot({ metrics: { kind: "none" } })],
		["a family the table does not know", googleSlot({ family: "Totally Unknown Font" })],
		[
			"a named font the table does not know",
			googleSlot({ metrics: { kind: "auto", fallback: "Comic Sans MS" } }),
		],
	])("is the one the slot's metrics find, and none where they find none: %s", (_what, slot) => {
		const faces = slotFaces(slot);
		expect(faces.fontFaces).toEqual(matchedFallback(slot));
		expect(faces.fallbackFamily).toBe(faces.fontFaces.length > 0 ? "Inter Fallback" : null);
	});

	it("stands ahead of a local slot's own faces", () => {
		const slot = localSlot({ faces: [fileFace("/fonts/inter.woff2")] });
		const { fontFaces } = slotFaces(slot);
		expect(fontFaces).toHaveLength(2);
		expect(fontFaces[0]).toEqual(matchedFallback(slot)[0]);
		expect(fontFaces[1]).toContainEqual(["src", 'url("/fonts/inter.woff2") format("woff2")']);
	});
});

describe("a face's loading rules", () => {
	it("imports a Google face's stylesheet, and writes no @font-face of its own", () => {
		const faces = slotFaces(googleSlot({ metrics: { kind: "none" } }));
		expect(faces).toEqual({
			imports: [`${CSS2}Inter:ital,wght@0,100..900;1,100..900&display=swap`],
			fontFaces: [],
			fallbackFamily: null,
		});
	});

	it("writes a file face as an @font-face, with the source's weight and display", () => {
		expect(slotFaces(files(fileFace("/fonts/custom.woff2")))).toEqual({
			imports: [],
			fontFaces: [
				[
					["font-family", '"Inter"'],
					["src", 'url("/fonts/custom.woff2") format("woff2")'],
					["font-weight", "400"],
					["font-display", "swap"],
				],
			],
			fallbackFamily: null,
		});
	});

	it("writes a file face's weight, style, display and unicode-range", () => {
		const [face] = slotFaces(
			files(
				fileFace("/fonts/custom.woff2", {
					weight: "100 900",
					style: "italic",
					display: "optional",
					unicodeRange: "U+0000-00FF",
				}),
			),
		).fontFaces;
		expect(face).toEqual([
			["font-family", '"Inter"'],
			["src", 'url("/fonts/custom.woff2") format("woff2")'],
			["font-weight", "100 900"],
			["font-style", "italic"],
			["font-display", "optional"],
			["unicode-range", "U+0000-00FF"],
		]);
	});

	it("writes a local slot's faces, one @font-face each, sharing the family", () => {
		const { fontFaces } = slotFaces(
			files(
				fileFace("/fonts/Satoshi.woff2", { style: "normal" }),
				fileFace("/fonts/Satoshi-Italic.woff2", { style: "italic" }),
			),
		);
		expect(fontFaces).toHaveLength(2);
		expect(fontFaces[0]).toContainEqual(["font-family", '"Inter"']);
		// `normal` is the default a file face's rule leaves unwritten.
		expect(fontFaces[0].map(([name]) => name)).not.toContain("font-style");
		expect(fontFaces[1]).toContainEqual(["font-family", '"Inter"']);
		expect(fontFaces[1]).toContainEqual(["font-style", "italic"]);
	});

	it("escapes newlines and quotes in a local src path", () => {
		const [face] = slotFaces(files(fileFace('/fonts/a"\n.woff2'))).fontFaces;
		expect(face).toContainEqual(["src", 'url("/fonts/a\\"\\a .woff2") format("woff2")']);
	});

	it.each([
		["/a.ttf?v=2", "truetype"],
		["/A.TTF", "truetype"],
		["/a.woff#x", "woff"],
		["/a.OTF", "opentype"],
		["/a.woff2?v=2", "woff2"],
		["/a.font", "woff2"],
	])("hints the format of %s by its extension", (url, format) => {
		const [face] = slotFaces(files(fileFace(url))).fontFaces;
		expect(face).toContainEqual(["src", `url("${url}") format("${format}")`]);
	});
});
