/**
 * An `@font` slot's body (directives/font-slot-body.ts): its `metrics` and
 * `features` options, the options it does not know, the pre-0.5 spellings
 * among them, and where each declaration ends, in a slot and in a face block.
 * The slot's build (font-slot-build.ts) says which options each kind of slot
 * takes; those cases are here, beside the options.
 *
 * Most cases read one slot on its own (helpers/engine/directive-bodies.ts), as the
 * resolver reads it; the one about a key in any script reads the whole
 * stylesheet.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { nestedSlot, parseFontBody } from "../helpers/engine/directive-bodies.js";
import { file } from "../helpers/engine/fonts.js";
import { readTheme } from "../helpers/engine/theme.js";

describe("an @font slot's metrics", () => {
	it.each([
		["auto when unset", "", { kind: "auto" }],
		[
			"auto with the fallback font named",
			'metrics: "Segoe UI";',
			{ kind: "auto", fallback: "Segoe UI" },
		],
		[
			"manual, with a fallback font",
			'metrics: "Arial" 107.64 90.49 22.48 0;',
			{
				kind: "manual",
				fallback: "Arial",
				sizeAdjust: 107.64,
				ascent: 90.49,
				descent: 22.48,
				lineGap: 0,
			},
		],
		[
			"manual, without one",
			"metrics: 100 90 22 0;",
			{ kind: "manual", sizeAdjust: 100, ascent: 90, descent: 22, lineGap: 0 },
		],
		["none", "metrics: none;", { kind: "none" }],
		[
			// A nested slot is a rule, and a declaration in it ends at its `;`. Read
			// with every line break ending an entry, this split into a partial
			// metrics value (RI-1220) and a stray one (RI-1217).
			"manual, wrapped across lines as one value",
			'metrics: "Arial"\n 107.64 90.49 22.48 0;',
			{
				kind: "manual",
				fallback: "Arial",
				sizeAdjust: 107.64,
				ascent: 90.49,
				descent: 22.48,
				lineGap: 0,
			},
		],
	])("reads %s", (_reading, body, metrics) => {
		expect(nestedSlot('"Inter" from google', body, "google")).toMatchObject({
			slot: { metrics },
			codes: [],
		});
	});

	it.each([
		["a partial value", 'metrics: "Arial" 105 92;'],
		["an empty quoted name, rather than silently disabling them", 'metrics: "";'],
	])("ignore %s, and say so (RI-1220)", (_value, body) => {
		expect(nestedSlot('"Inter" from google', body, "google")).toMatchObject({
			slot: { metrics: { kind: "auto" } },
			codes: ["RI-1220"],
		});
	});

	it("are not stored on a stack the OS loads, which has none, and say so (RI-1220)", () => {
		const { slot, codes } = nestedSlot(
			'"Inter", ui-sans-serif',
			'metrics: "Arial" 100 90 22 0;',
			"manual",
		);
		expect(codes).toEqual(["RI-1220"]);
		expect(slot).not.toHaveProperty("metrics");
	});

	// Where a slot reads as the rest of CSS does: a fallback named in a string.
	describe("fallback", () => {
		it("reads a quoted name as CSS reads a string, escapes and all", () => {
			expect(
				nestedSlot(
					'"Inter" from google',
					String.raw`metrics: 'Bob\'s Font' 100 90 22 0;`,
					"google",
				),
			).toMatchObject({
				slot: { metrics: { kind: "manual", fallback: "Bob's Font", sizeAdjust: 100 } },
				codes: [],
			});
		});

		it("keeps a name's words apart only at CSS whitespace", () => {
			expect(
				nestedSlot('"Inter" from google', 'metrics: "Segoe UI" 100 90 22 0;', "google"),
			).toMatchObject({
				slot: { metrics: { kind: "manual", fallback: "Segoe UI", lineGap: 0 } },
				codes: [],
			});
		});
	});
});

describe("an @font slot", () => {
	it("keeps a quoted features list, whose quotes are inert in the emitted CSS", () => {
		const { slot } = nestedSlot('"Inter", ui-sans-serif', 'features: "cv11", "ss01";', "manual");
		expect(slot.features).toBe('"cv11", "ss01"');
	});

	it("takes no face entries on a provider's slot, and says so (RI-1204)", () => {
		const { slot, codes } = nestedSlot(
			'"Inter" from google',
			'face { src: url("/fonts/Inter.woff2"); }',
			"google",
		);
		expect(codes).toEqual(["RI-1204"]);
		expect(slot.face.source).toEqual({ kind: "google" }); // the provider's own
	});

	it("takes no preload on a provider's slot, and says so (RI-1219)", () => {
		expect(nestedSlot('"Inter" from google', "preload: true;", "google").codes).toEqual([
			"RI-1219",
		]);
	});

	it("still reports its body's problems when it holds the system stack", () => {
		const { warnings, codes } = nestedSlot("system", "preload: true; subzet: latin;", "system");
		expect(codes).toEqual(["RI-1217", "RI-1219"]);
		expect(withCode(warnings, "RI-1217")).toEqual([expect.stringContaining('"subzet"')]);
	});

	it("reports its face defaults' problems in the order written, among its other entries", () => {
		// The body reads each face descriptor where it stands, a default as a
		// face's own, so what it says of one comes in source order.
		const { warnings } = nestedSlot(
			'"Brand"',
			'weight: heavy; subzet: latin; face { src: url("/a.woff2"); style: slanted; } metrics: bogus 1;',
			"local",
		);
		expect(warnings).toEqual([
			expect.stringContaining('"heavy", which names no weight'),
			expect.stringContaining('"subzet"'),
			expect.stringContaining('"slanted", which names no style'),
			expect.stringContaining('invalid metrics value "bogus 1"'),
		]);
	});
});

describe("an @font slot's declarations", () => {
	it.each([
		["a provider's", '"Inter" from google', "google"],
		["a system", "system", "system"],
		["a manual stack's", '"Inter", sans-serif', "manual"],
		["a reference's", "var(--font-x)", "reference"],
	] as const)("takes no unicode-range on %s slot, and says so (RI-1219)", (_slot, family, kind) => {
		const { warnings, codes } = nestedSlot(family, "unicode-range: U+0-FF;", kind);
		expect(codes).toEqual(["RI-1219"]);
		expect(warnings).toEqual([expect.stringContaining(`no effect on ${kind} fonts`)]);
	});

	it("says one thing of an unsafe unicode-range on a slot that takes none", () => {
		const { codes } = nestedSlot(
			'"Inter" from google',
			'unicode-range: "U+0-FF} .evil{color:red; }\n',
			"google",
		);
		expect(codes).toEqual(["RI-1217"]);
	});

	it("reports an option it does not know (RI-1217)", () => {
		const { warnings, codes } = nestedSlot('"Inter" from google', "fallbak: sans-serif;", "google");
		expect(codes).toEqual(["RI-1217"]);
		expect(withCode(warnings, "RI-1217")).toEqual([expect.stringContaining('"fallbak"')]);
	});

	// The spellings from before 0.5 were deprecated in 0.4.1 with a two-minor
	// window, and 0.5, 0.6 and 0.7 have shipped: each is now an entry the
	// grammar does not know, reported as one and read into nothing.
	// A stack the OS loads loads no font, so it has no metrics to read.
	const GOOGLE = { kind: "google", metrics: { kind: "auto" } } as const;
	const STACK = { kind: "manual", metrics: undefined } as const;
	it.each([
		["from system", '"Whatever" from system', "", 1, STACK],
		["fallback:", '"Inter" from google', "fallback: Arial, sans-serif;", 1, GOOGLE],
		["unicodeRange:", '"Inter" from google', "unicodeRange: U+0000-00FF;", 1, GOOGLE],
		["subset:", '"Inter" from google', "subset: latin;", 1, GOOGLE],
		[
			"the five-key metrics cluster",
			'"Inter" from google',
			"sizeAdjust: 107.64; ascent: 90.49; descent: 22.48; lineGap: 0; metricsFallback: Arial;",
			5,
			GOOGLE,
		],
	] as const)(
		"reports the pre-0.5 spelling %s as RI-1217 and reads nothing from it",
		(_form, family, body, count, { kind, metrics }) => {
			const { slot, codes } = nestedSlot(family, body, kind);
			expect(codes).toEqual(Array(count).fill("RI-1217"));
			expect(slot.fallback).toEqual([]);
			expect("metrics" in slot ? slot.metrics : undefined).toEqual(metrics);
		},
	);

	it("reports the removed `@face { … }` block (RI-1217) and reads no face from it", () => {
		// Read as a stack the OS loads: a slot with no face.
		const { codes } = nestedSlot(
			'"Satoshi"',
			'weight: 300 900; @face { src: "/fonts/Satoshi.woff2"; style: normal; }',
			"manual",
		);
		expect(codes).toEqual(["RI-1217"]);
	});

	it("reports the removed `italic:` shorthand as an option it does not know (RI-1217)", () => {
		const { slot, warnings } = nestedSlot(
			'"Satoshi"',
			'face: url("/fonts/Satoshi.woff2"); italic: "/fonts/Satoshi-Italic.woff2";',
			"local",
		);
		expect(slot.faces).toHaveLength(1);
		expect(warnings).toEqual([expect.stringContaining('Unknown @font option "italic"')]);
	});

	it("reports a scalar key carrying a block, and reads no face hidden in it (RI-1217)", () => {
		const { slot, warnings, codes } = nestedSlot(
			'"Satoshi"',
			'weight: 400 { face: url("/hidden.woff2"); } face: url("/real.woff2");',
			"local",
		);
		expect(slot.faces.map((face) => face.source)).toEqual([file("/real.woff2")]);
		expect(codes).toEqual(["RI-1217"]);
		expect(withCode(warnings, "RI-1217")).toEqual([expect.stringContaining("takes no")]);
	});

	it("reports a face entry with no source (RI-1217)", () => {
		const { warnings, codes } = nestedSlot('"Satoshi"', "face { style: italic; }", "manual");
		expect(codes).toEqual(["RI-1217"]);
		expect(withCode(warnings, "RI-1217")).toEqual([expect.stringContaining("no `src:`")]);
	});

	it("reports a declaration that runs on into the next, rather than reading both as one value", () => {
		// The slot's declarations end at their `;`, so a missing one would
		// swallow the next declaration into its value; it is reported instead.
		const { slot, codes } = nestedSlot(
			'"Inter" from google',
			"weight: 400 700\n display: optional;",
			"google",
		);
		expect(codes).toEqual(["RI-1217"]);
		expect(slot.face.weight).toBeUndefined();
	});

	it("ends a declaration before a line that starts one, under any name a key can be", () => {
		// A next line opening `café:` was swallowed into the value above it. With
		// the `family:` refused, the slot names no font either.
		const read = readTheme('@font { sans { family: "Inter"\n\tcafé: 1; } }');
		expect(read.codes).toEqual(["RI-1217", "RI-1221"]);
		expect(withCode(read, "RI-1217")).toEqual([
			expect.stringContaining('@font slot "sans" has a "family:" declaration that runs on'),
		]);
	});
});

// A face block's entries are a slot block's grammar.
describe("an @font face block's entries", () => {
	it("read as the slot's do: a value wraps across lines up to its `;`", () => {
		const { slot, codes } = nestedSlot(
			'"Brand"',
			'face { src: url("/b.woff2"); weight: 100\n\t\t900; }',
			"local",
		);
		expect(codes).toEqual([]);
		expect(slot).toMatchObject({ faces: [{ weight: { text: "100\n\t\t900" } }] });
	});

	it("say so when a declaration runs on into the next line's own, as the slot's do", () => {
		const read = parseFontBody(
			'sans { family: "Brand"; face { src: url("/b.woff2"); weight: 400\n\t\tstyle: italic; } }',
		);
		expect(read.codes).toEqual(["RI-1217"]);
		expect(withCode(read, "RI-1217")).toEqual([
			expect.stringContaining('has a "weight:" declaration that runs on into the next line'),
		]);
	});
});
