/**
 * RI-1106 (theme/color/contrast.ts): a colour the build writes as text, measured by
 * APCA against the project's paper and ink, and the advice it gets. Which
 * colours a build writes as text is compile/compile-project.test.ts's.
 */

import { describe, expect, it } from "vitest";
import type { ColorDefinition } from "../../src/theme/color/colors.js";
import { DEFAULT_DARK_CONFIG } from "../../src/theme/dark-mode.js";
import {
	checkPaletteContrast,
	DEFAULT_PALETTE_CONTRAST_LC,
	type PaletteContrastOptions,
	type PaletteUsage,
} from "../../src/theme/color/contrast.js";
import { type Heard, heard } from "../helpers/kit/diagnostics.js";
import { FIXTURE_COLORS } from "../helpers/fixtures/fixture-colors.js";
import { DARK_OFF, paletteOf } from "./palette.js";

/**
 * What `checkPaletteContrast` reports, under the default dark mode unless
 * `options` set one: each warning's message, and its code, as the kit reads
 * every stage.
 */
function contrastOf(
	colors: Record<string, ColorDefinition>,
	usage: PaletteUsage,
	options: Partial<PaletteContrastOptions> = {},
): Heard {
	return heard(
		checkPaletteContrast(colors, usage, { darkConfig: DEFAULT_DARK_CONFIG, ...options }),
	);
}

describe("checkPaletteContrast", () => {
	/**
	 * The build's reading of its own CSS: the tokens a `color:` declaration read.
	 * `asText` defaults to the stops named, since these cases are about the
	 * measurement; the gate has its own tests.
	 */
	function usage(
		stops: Record<string, number[]> = {},
		asText: string[] = Object.entries(stops).flatMap(([name, list]) =>
			list.map((stop) => `${name}-${stop}`),
		),
	): PaletteUsage {
		return { usedTextColorNames: new Set(asText) };
	}

	it("returns no warnings when nothing was read", () => {
		const result = contrastOf(FIXTURE_COLORS, usage()).warnings;
		expect(result).toEqual([]);
	});

	it("checks nothing the build does not write as text, of any kind of entry", () => {
		// One gate for every kind of entry: a fill says nothing about the label
		// that will sit on it, whose colour is a token of its own.
		const colors = paletteOf(
			"brand: oklch(0.7 0 0); alias: brand; pair: oklch(0.7 0 0) / oklch(0.7 0 0); fog: 0 0;",
		);
		const read = usage({ brand: [500], alias: [500], pair: [500], fog: [450] }, []);
		expect(contrastOf(colors, read).warnings).toEqual([]);
	});

	it("measures a generative stop where the build writes THAT stop as text", () => {
		// `bg-brand-500` used to warn: the most ordinary class in a palette,
		// reporting a failure the project could do nothing about.
		const colors = paletteOf("fog: 0 0;");
		const read = usage({ fog: [450, 900] }, ["fog-900"]);
		expect(contrastOf(colors, read).warnings).toEqual([]);
		const asText = contrastOf(colors, usage({ fog: [450, 900] }, ["fog-450"])).warnings;
		expect(asText).toHaveLength(1);
		expect(asText[0]).toContain('"fog-450"');
	});

	it("checks an explicit value and both sides of a pair, where it is text", () => {
		const colors = paletteOf(`
			solo: oklch(0.7 0 0);
			duo: oklch(0 0 0) / oklch(0.7 0 0);
			mid: #808080;
			mixed: color-mix(in oklab, #808080 50%, #999999);
		`);
		// oklch(0.7 0 0): |Lc| 52 on paper, 50 on ink — text on neither. #808080
		// reaches 67 against paper, so it is usable text and stays quiet. A value
		// this cannot measure, the mix, says nothing rather than guessing.
		const names = ["solo", "duo", "mid", "mixed"];
		const result = contrastOf(colors, usage({}, names)).warnings;
		expect(result).toHaveLength(2);
		// By token name, whatever order the classes came in.
		expect(result[0]).toContain('@color "duo"');
		expect(result[0]).toContain("The dark side `oklch(0.7 0 0)`");
		expect(result[1]).toContain('@color "solo"');
		expect(result[1]).toContain("The value `oklch(0.7 0 0)`");
		// No stop ladder to point at, so the advice is about the value itself.
		expect(result[1]).not.toContain("suffix");
		expect(result[1]).toContain("Lighten or darken the value");
	});

	it("measures an alias by the colour at the end of its chain", () => {
		// `deep` is two hops, to prove the chain is followed rather than one level
		// read. A chain ending on a keyword (`word`) has no value to measure, and
		// says nothing; a dangling source (`gone`) is RI-1105's to report, not
		// this check's.
		const colors = paletteOf(
			"bad: oklch(0.7 0 0); body: bad; deep: body; word: tomato; gone: nowhere;",
		);
		const result = contrastOf(colors, usage({}, ["body", "deep", "word", "gone"])).warnings;
		expect(result).toHaveLength(2);
		expect(result[0]).toContain('@color "body"');
		expect(result[0]).toContain("The value `oklch(0.7 0 0)`");
		expect(result[1]).toContain('@color "deep"');
	});

	it("measures a stop reference as the one stop it names", () => {
		// The reference is followed rather than read as unmeasurable, and the
		// advice is the ladder of the ramp it named.
		const colors = paletteOf("fog: 0 0; label: fog-450; edge: fog-950;");
		const result = contrastOf(colors, usage({}, ["label", "edge"])).warnings;
		expect(result).toHaveLength(1);
		expect(result[0]).toContain('@color "label"');
		expect(result[0]).toContain("such as fog-");
		expect(result[0]).not.toContain("Lighten or darken the value");
	});

	it("says nothing about a pair's dark side when dark mode is off", () => {
		// `mode: off` emits the light value only, so the dark side is not in the
		// stylesheet and the project cannot act on a warning about it.
		const colors = paletteOf(
			"duo: oklch(0 0 0) / oklch(0.7 0 0); inverse: oklch(0.7 0 0) / oklch(0 0 0);",
		);
		const read = usage({}, ["duo", "inverse"]);
		const auto = contrastOf(colors, read).warnings;
		expect(auto).toHaveLength(2);
		const off = contrastOf(colors, read, { darkConfig: DARK_OFF }).warnings;
		expect(off).toHaveLength(1);
		expect(off[0]).toContain('@color "inverse"');
		expect(off[0]).toContain("The light side");
	});

	it("measures against the paper and ink the project declared", () => {
		// A theme whose poles are not polar at all, which is the only way to tell
		// "measured against the project's paper and ink" from "measured against
		// white and black": white reaches 107 against black and 31 against this
		// paper.
		const declared = paletteOf("paper: oklch(0.75 0 0); ink: oklch(0.8 0 0); pale: #ffffff;");
		const read = usage({}, ["pale"]);
		expect(contrastOf(declared, read).warnings).toHaveLength(1);
		expect(contrastOf(paletteOf("pale: #ffffff;"), read).warnings).toEqual([]);
	});

	it("follows the poles through an alias and through a stop of the project's ramp", () => {
		// Both are documented `@color` value forms. A pole left at white or black
		// because its value was a reference is the check measuring a page nobody
		// ships: white passes against the default ink and fails against this paper.
		const pale = (poles: string) =>
			contrastOf(paletteOf(`${poles} pale: #ffffff;`), usage({}, ["pale"]));
		expect(pale("mid: oklch(0.75 0 0); paper: mid; ink: mid;").warnings).toHaveLength(1);
		expect(pale("grey: 0 0; paper: grey-450; ink: grey-450;").warnings).toHaveLength(1);
		// A cycle has no colour at the end of it: the poles stay at their defaults
		// rather than throwing or looping. RI-1107 reports the cycle itself.
		expect(pale("paper: ink; ink: paper;").warnings).toEqual([]);
		// A cycle of references, and one that mixes the two, end the same way.
		expect(pale("paper: var(--color-ink); ink: paper;").warnings).toEqual([]);
	});

	it("follows a pole to a stop of a palette with a non-ASCII name", () => {
		// `@color` accepts `café` as a name, so a reference to `café-450` has to
		// be read as that stop: read as no reference at all, the pole stayed at
		// white and this passed.
		const colors = paletteOf("café: 0 0; paper: café-450; ink: café-450; pale: #ffffff;");
		expect(contrastOf(colors, usage({}, ["pale"])).warnings).toHaveLength(1);
	});

	it("RI-1106 names the nearest passing stop on each side, lighter below and darker above", () => {
		const colors = paletteOf("fog: 0 0;");
		const [warning] = contrastOf(colors, usage({ fog: [450] })).warnings;
		// A lower suffix is the lighter stop; the message once said the opposite.
		expect(warning).toContain("a lighter stop (lower suffix) such as fog-");
		expect(warning).toContain("a darker stop (higher suffix) such as fog-");
		const lighter = Number(/lighter stop \(lower suffix\) such as fog-(\d+)/.exec(warning)?.[1]);
		const darker = Number(/darker stop \(higher suffix\) such as fog-(\d+)/.exec(warning)?.[1]);
		expect(lighter).toBeLessThan(450);
		expect(darker).toBeGreaterThan(450);
		expect(contrastOf(colors, usage({ fog: [lighter, darker] })).warnings).toEqual([]);
	});

	it("fires RI-1106 for a stop unusable as text on both poles", () => {
		// Under the example ramp, pure gray's worst-case APCA band sits near L≈0.70
		// (suffix ~450): both LcVsPaper and LcVsInk land in the low 50s — below the default 60.
		const colors = paletteOf("fog: 0 0;");
		expect(contrastOf(colors, usage({ fog: [450] }))).toEqual({
			codes: ["RI-1106"],
			warnings: [expect.stringContaining('"fog-450"')],
		});
	});

	it("does NOT fire for the text-friendly stops 50/100/900/950 in default colors", () => {
		// These suffixes anchor each default color in the high-contrast extremes
		// where APCA easily passes the medium-text threshold against one polar bg.
		const stops: Record<string, number[]> = {};
		for (const name of Object.keys(FIXTURE_COLORS)) stops[name] = [50, 100, 900, 950];
		const result = contrastOf(FIXTURE_COLORS, usage(stops)).warnings;
		expect(result).toEqual([]);
	});

	it("honors a custom minLc threshold", () => {
		// At threshold 90 (preferred body text), a mid-light gray that comfortably
		// passes the default 60 will instead warn.
		const colors = paletteOf("fog: 0 0;");
		const read = usage({ fog: [600] });
		const lax = contrastOf(colors, read).warnings;
		const strict = contrastOf(colors, read, { minLc: 90 }).warnings;
		expect(lax).toEqual([]);
		expect(strict.length).toBeGreaterThan(0);
	});

	it("DEFAULT_PALETTE_CONTRAST_LC is the documented medium-text level", () => {
		expect(DEFAULT_PALETTE_CONTRAST_LC).toBe(60);
	});

	it("warning text includes the per-pole Lc values for actionable feedback", () => {
		const colors = paletteOf("fog: 0 0;");
		const [warning] = contrastOf(colors, usage({ fog: [450] })).warnings;
		expect(warning).toMatch(/paper \d+/);
		expect(warning).toMatch(/ink \d+/);
		expect(warning).toMatch(/best \|Lc\| \d+/);
	});

	it("emits stops in ascending suffix order for deterministic output", () => {
		// Multiple stops in the low-contrast band — output order must not depend
		// on Set iteration order, which is otherwise insertion-based.
		const colors = paletteOf("fog: 0 0;");
		const result = contrastOf(colors, usage({ fog: [450, 400, 425] })).warnings;
		expect(result.length).toBeGreaterThanOrEqual(2);
		const suffixes = result.map((w) => Number(w.match(/fog-(\d+)/)?.[1]));
		expect(suffixes).toEqual([...suffixes].sort((a, b) => a - b));
	});
});
