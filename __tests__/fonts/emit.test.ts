/**
 * What a font slot emits: what it loads (src/fonts/faces.ts) — a Google face's
 * stylesheet URL, a file face's `@font-face` and the metrics-matched fallback
 * face, each as its descriptors — and what the stylesheet holds for it
 * (src/fonts/emit.ts): those rules printed, the system stacks and the
 * `--font-*` variables. Then the preload links.
 */

import { describe, expect, it } from "vitest";
import { printTokenBlock } from "../../src/css/print.js";
import { fontOutputOf } from "../../src/fonts/emit.js";
import { slotFaces } from "../../src/fonts/faces.js";
import { slotMetrics } from "../../src/fonts/metrics.js";
import { type FileFace, type FontMetrics, SYSTEM_STACKS } from "../../src/fonts/model.js";
import { getFontPreloadLinks } from "../../src/fonts/preload.js";
import { readFontSlots } from "../helpers/directive-bodies.js";
import {
	fileFace,
	googleFace,
	googleSlot,
	localSlot,
	stackSlot,
	systemSlot,
	styleText,
} from "../helpers/fonts.js";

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

/** Inter's numbers in the metrics table, matched against Arial, its category's default. */
const INTER_ON_ARIAL: FontMetrics = {
	fallback: "Arial",
	sizeAdjust: 107.1194,
	ascent: 90.4365,
	descent: 22.518,
	lineGap: 0,
};

/** A local slot of `faces` that writes no fallback face, so its faces are all it writes. */
const files = (...faces: FileFace[]) => localSlot({ metrics: { kind: "none" }, faces });

/** The value of a slot's `--font-<slot>` stack. */
function stackOf(slot: Parameters<typeof fontOutputOf>[0]): string {
	const [[name, value]] = fontOutputOf(slot).variables;
	expect(name, "the stack's variable").toBe(`--font-${slot.slot}`);
	return value;
}

describe("SYSTEM_STACKS", () => {
	it.each([
		["sans", ["ui-sans-serif", "system-ui", "Apple Color Emoji"]],
		["serif", ["ui-serif", "Apple Color Emoji", "Noto Color Emoji"]],
		["mono", ["ui-monospace", "monospace", "Apple Color Emoji", "Noto Color Emoji"]],
	] as const)("%s holds its system families and the emoji fonts", (slot, families) => {
		for (const family of families) expect(SYSTEM_STACKS[slot]).toContain(family);
	});
});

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

	it("escapes newlines and quotes in a local src path", () => {
		const [face] = slotFaces(files(fileFace('/fonts/a"\n.woff2'))).fontFaces;
		expect(face).toContainEqual(["src", 'url("/fonts/a\\"\\a .woff2") format("woff2")']);
	});
});

describe("the stylesheet's rules for a slot", () => {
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
		expect(fontOutputOf(googleSlot()).imports).toEqual([
			`@import url("${CSS2}Inter:ital,wght@0,100..900;1,100..900&display=swap");`,
		]);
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

describe("generateFontCSS — a slot that loads nothing", () => {
	it.each(["sans", "mono"] as const)("writes the %s system stack, and no face", (slot) => {
		const result = fontOutputOf(systemSlot(slot));
		expect(result.fontFaces).toEqual([]);
		expect(result.imports).toEqual([]);
		expect(result.variables).toEqual([[`--font-${slot}`, SYSTEM_STACKS[slot]]]);
	});

	it("writes a manual stack's own fallbacks as given, with no default stack after them", () => {
		const result = fontOutputOf(stackSlot({ fallback: ["Arial", "sans-serif"] }));
		expect(result.fontFaces).toEqual([]);
		expect(result.variables).toEqual([["--font-sans", '"Inter", Arial, sans-serif']]);
	});

	it("appends the system stack to a manual stack with no fallbacks", () => {
		expect(stackOf(stackSlot({ fallback: [] }))).toBe(`"Inter", ${SYSTEM_STACKS.sans}`);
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

describe("generateFontCSS — a web font", () => {
	it("imports the stylesheet, and stacks the family over its metrics-matched fallback", () => {
		const slot = googleSlot();
		expect(slotFaces(slot)).toEqual({
			imports: [`${CSS2}Inter:ital,wght@0,100..900;1,100..900&display=swap`],
			fontFaces: [fallbackFace("Inter", INTER_ON_ARIAL)],
			fallbackFamily: "Inter Fallback",
		});
		expect(fontOutputOf(slot).variables).toEqual([
			["--font-sans", `"Inter", "Inter Fallback", ${SYSTEM_STACKS.sans}`],
		]);
	});

	it.each([
		["sans", "Inter"],
		["mono", "JetBrains Mono"],
		["serif", "Playfair Display"],
	] as const)("ends the %s variable with that slot's system stack", (slot, family) => {
		expect(stackOf(googleSlot({ slot, family, fallback: [] }))).toBe(
			`"${family}", "${family} Fallback", ${SYSTEM_STACKS[slot]}`,
		);
	});

	it("puts a slot's own fallbacks where the system stack would be", () => {
		expect(stackOf(googleSlot({ fallback: ["Helvetica", "Arial"] }))).toBe(
			'"Inter", "Inter Fallback", Helvetica, Arial',
		);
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

	it.each([
		["/a.ttf?v=2", "truetype", "font/ttf"],
		["/A.TTF", "truetype", "font/ttf"],
		["/a.woff#x", "woff", "font/woff"],
		["/a.OTF", "opentype", "font/otf"],
		["/a.woff2?v=2", "woff2", "font/woff2"],
		["/a.font", "woff2", "font/woff2"],
	])("reads the format of %s by its extension", (url, format, type) => {
		const [face] = slotFaces(files(fileFace(url))).fontFaces;
		expect(face).toContainEqual(["src", `url("${url}") format("${format}")`]);
		const [link] = getFontPreloadLinks([localSlot({ faces: [fileFace(url, { preload: true })] })]);
		expect(link.type).toBe(type);
	});

	it("writes a local slot's faces, one @font-face each, sharing the family", () => {
		const slot = localSlot({
			family: "Satoshi",
			faces: [
				fileFace("/fonts/Satoshi.woff2", { style: "normal" }),
				fileFace("/fonts/Satoshi-Italic.woff2", { style: "italic" }),
			],
		});
		const { fontFaces } = slotFaces(slot);
		expect(fontFaces).toHaveLength(2);
		expect(fontFaces[0]).toContainEqual(["font-family", '"Satoshi"']);
		expect(fontFaces[0].map(([name]) => name)).not.toContain("font-style");
		expect(fontFaces[1]).toContainEqual(["font-family", '"Satoshi"']);
		expect(fontFaces[1]).toContainEqual(["font-style", "italic"]);
		expect(stackOf(slot)).toBe(`"Satoshi", ${SYSTEM_STACKS.sans}`);
	});
});

describe("generateFontCSS — the metrics config's arms", () => {
	it("auto: matches the table's numbers for the family against the category's default", () => {
		const slot = googleSlot();
		expect(slotMetrics(slot)).toEqual({ kind: "found", metrics: INTER_ON_ARIAL });
		expect(slotFaces(slot).fontFaces).toEqual([fallbackFace("Inter", INTER_ON_ARIAL)]);
	});

	it("auto: a mono family matches the mono default, Courier New", () => {
		const [face] = slotFaces(
			googleSlot({ slot: "mono", family: "JetBrains Mono", fallback: [] }),
		).fontFaces;
		expect(face).toContainEqual(["src", 'local("Courier New")']);
	});

	it("auto: matches the first fallback the table knows", () => {
		const { fontFaces } = slotFaces(googleSlot({ fallback: ["NotAFont", "Verdana"] }));
		expect(fontFaces).toHaveLength(1);
		expect(fontFaces[0]).toContainEqual(["src", 'local("Verdana")']);
	});

	it("auto: matches a local slot of a known family too, ahead of its own face", () => {
		const { fontFaces } = slotFaces(localSlot({ faces: [fileFace("/fonts/inter.woff2")] }));
		expect(fontFaces).toHaveLength(2);
		expect(fontFaces[0]).toEqual(fallbackFace("Inter", INTER_ON_ARIAL));
	});

	it("auto: matches against a named font the table knows, and misses one it does not (RI-1220)", () => {
		const named = googleSlot({ metrics: { kind: "auto", fallback: "Arial" } });
		expect(slotFaces(named).fontFaces).toEqual([fallbackFace("Inter", INTER_ON_ARIAL)]);
		expect(slotMetrics(named).kind).toBe("found");

		const unknown = googleSlot({ metrics: { kind: "auto", fallback: "Comic Sans MS" } });
		expect(slotFaces(unknown).fontFaces).toEqual([]);
		expect(slotMetrics(unknown)).toEqual({
			kind: "missing",
			against: "Comic Sans MS",
			name: "Comic Sans MS",
		});
	});

	it("auto: writes no fallback face, and has nothing to say, for a family the table does not know", () => {
		const unknown = googleSlot({ family: "Totally Unknown Font" });
		expect(slotFaces(unknown).fontFaces).toEqual([]);
		expect(slotMetrics(unknown)).toEqual({ kind: "none" });
	});

	it("manual: writes the four percentages as given, against the named fallback", () => {
		const metrics = { fallback: "Verdana", sizeAdjust: 101.5, ascent: 91, descent: 21, lineGap: 1 };
		const slot = googleSlot({ metrics: { kind: "manual", ...metrics } });
		const faces = slotFaces(slot);
		expect(faces.fontFaces).toEqual([fallbackFace("Inter", metrics)]);
		expect(faces.imports).toHaveLength(1);
		expect(stackOf(slot)).toBe(`"Inter", "Inter Fallback", ${SYSTEM_STACKS.sans}`);
	});

	it("manual: names the slot's first fallback when the metrics name none", () => {
		const { fontFaces } = slotFaces(
			googleSlot({
				fallback: ["Helvetica"],
				metrics: { kind: "manual", sizeAdjust: 100, ascent: 90, descent: 22, lineGap: 0 },
			}),
		);
		expect(fontFaces).toHaveLength(1);
		expect(fontFaces[0]).toContainEqual(["src", 'local("Helvetica")']);
	});

	it("none: no fallback face, and the variable names no fallback family", () => {
		const slot = googleSlot({ metrics: { kind: "none" } });
		expect(slotFaces(slot)).toMatchObject({ fontFaces: [], fallbackFamily: null });
		expect(stackOf(slot)).toBe(`"Inter", ${SYSTEM_STACKS.sans}`);
	});
});

describe("generateFontCSS — a face the @font reader corrected", () => {
	// Checked when the directive is read, so the warning is filed under the
	// `@font` that wrote the face rather than raised by the emitter.
	it("collapses a compound style on a local face to its first keyword, with RI-1203", () => {
		const { slots, codes } = readFontSlots(
			'sans { family: "Satoshi"; face { src: url("/fonts/Satoshi.woff2"); style: normal italic; } }',
		);
		expect(codes).toEqual(["RI-1203"]);
		expect(styleText(slots[0].faces[0].style)).toBe("normal");
		// `normal` is the default a file face's rule leaves unwritten.
		const [face] = slotFaces(slots[0]).fontFaces;
		expect(face.map(([name]) => name)).not.toContain("font-style");
	});

	it("skips a face whose source is neither a path nor a URL, with RI-1201", () => {
		// Distinct weights, so the two faces are not also duplicates of each other.
		const { slots, codes } = readFontSlots(
			'sans { family: "Satoshi"; face { src: url("fonts/a.woff2"); weight: 400; } face { src: url("/fonts/b.woff2"); weight: 700; } }',
		);
		expect(codes).toEqual(["RI-1201"]);
		expect(slots[0].faces.map((face) => face.source)).toEqual([
			{ kind: "file", url: "/fonts/b.woff2" },
		]);
	});
});

describe("getFontPreloadLinks", () => {
	const preloaded = (family: string, src: string) =>
		localSlot({ family, faces: [fileFace(src, { preload: true })] });

	it.each([
		["a Google face that asks for none", googleSlot()],
		// The CDN answers with CSS, not a font file.
		["a Google face that asks for one", googleSlot({ face: googleFace({ preload: true }) })],
		["a system slot", systemSlot()],
		["a manual stack", stackSlot()],
	])("links nothing for %s", (_what, slot) => {
		expect(getFontPreloadLinks([slot])).toEqual([]);
	});

	it("links a local file as a crossorigin woff2 font", () => {
		const links = getFontPreloadLinks([preloaded("Inter", "/fonts/my.woff2")]);
		expect(links).toHaveLength(1);
		expect(links[0].href).toContain("/fonts/my.woff2");
		expect(links[0].as).toBe("font");
		expect(links[0].type).toBe("font/woff2");
		expect(links[0].crossorigin).toBe(true);
	});

	it("derives the MIME type from the file extension", () => {
		const links = getFontPreloadLinks([
			preloaded("A", "/fonts/a.woff"),
			preloaded("B", "/fonts/b.ttf"),
			preloaded("C", "/fonts/c.otf"),
			preloaded("D", "https://cdn.example.com/d"),
		]);
		expect(links.map((l) => l.type)).toEqual(["font/woff", "font/ttf", "font/otf", "font/woff2"]);
	});

	it("links only the local files among several slots", () => {
		const links = getFontPreloadLinks([
			googleSlot({ face: googleFace({ preload: true }) }),
			preloaded("Custom", "/fonts/custom.woff2"),
		]);
		expect(links).toHaveLength(1);
		expect(links[0].href).toBe("/fonts/custom.woff2");
	});

	it("links only the faces that opt in", () => {
		const links = getFontPreloadLinks([
			localSlot({
				family: "Satoshi",
				faces: [
					fileFace("/fonts/Satoshi.woff2", { preload: true }),
					fileFace("/fonts/Satoshi-Italic.woff2"),
				],
			}),
		]);
		expect(links).toHaveLength(1);
		expect(links[0].href).toBe("/fonts/Satoshi.woff2");
	});
});
