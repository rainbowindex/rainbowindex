/**
 * Which spellings of a number each surface takes, in one table.
 *
 * Every surface reads its numbers through css/numbers.ts: CSS's own `<number>`
 * where it reads CSS text, a class name's narrower spelling where it reads a
 * class, and a named narrowing where it takes less on purpose. A surface's row
 * is the spellings it accepts out of the same list, so a change to what one
 * accepts is a change to this table, made on purpose.
 */

import { describe, expect, it } from "vitest";
import { parseAlphaPercent, readAlpha } from "../../src/css/alpha.js";
import { cssColorToSrgb } from "../../src/theme/color/color-text.js";
import { parseRemValue } from "../../src/theme/fluid.js";
import { arbitraryParts } from "../../src/vocabulary/arbitrary.js";
import { arbitraryRole } from "../../src/vocabulary/own-value.js";
import { readAlphaModifier } from "../../src/utilities/modifier.js";
import { compileFunctions } from "../helpers/engine/functions.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { readTheme, shippedDefaults } from "../helpers/engine/theme.js";

/** The spellings every surface is asked about. */
const SPELLINGS = ["1", "1.5", ".5", "1.", "+5", "-5", "1e2", "1E2", "1.e2"] as const;

/** A surface: whether it takes `n` as a number, written where it reads one. */
type Takes = (n: string) => boolean;

const theme = shippedDefaults();

/** `--spacing(n)` compiled with nothing reported. */
const spacingCall: Takes = (n) => compileFunctions(`--spacing(${n})`, theme).found.length === 0;

/** A class compiled to a rule, with nothing reported. */
const compiles =
	(cls: (n: string) => string): Takes =>
	(n) => {
		const { rules, codes } = compileClasses([cls(n)]);
		return rules.length > 0 && codes.length === 0;
	};

/** `@spacing { base: <n>rem }` read with no RI-1020. */
const spacingBase: Takes = (n) =>
	!readTheme(`@spacing { base: ${n}rem; }`).codes.includes("RI-1020");

/** `--alpha()` compiled with nothing reported, its alpha read as a number rather than left as text. */
const alphaCall: Takes = (n) => {
	const { value, codes } = compileFunctions(`--alpha(red / ${n})`, theme);
	return codes.length === 0 && value !== `color-mix(in oklab, red ${n}, transparent)`;
};

/** `@rounded superellipse(<n>)` read to a corner, with nothing reported. */
const superellipse: Takes = (n) => {
	const { theme: read, codes } = readTheme(`@rounded superellipse(${n});`);
	return codes.length === 0 && read.corner !== null;
};

const SURFACES: Readonly<Record<string, readonly [Takes, string]>> = {
	"an alpha in CSS text": [(n) => typeof readAlpha(n) === "number", "1 1.5 .5 +5 -5 1e2 1E2"],
	"an alpha in a class name": [(n) => parseAlphaPercent(n) !== null, "1 1.5 .5 1."],
	"an alpha in a bracketed modifier": [
		(n) => typeof readAlphaModifier(`[${n}]`, theme) === "number",
		"1 1.5 .5 +5 -5 1e2 1E2",
	],
	"an alpha in a bare modifier": [(n) => readAlphaModifier(n, theme) !== null, "1 1.5 .5 1."],
	"an --alpha() argument": [alphaCall, "1 1.5 .5 +5 -5 1e2 1E2"],
	"a colour component": [(n) => cssColorToSrgb(`rgb(${n} 0 0)`) !== null, "1 1.5 .5 +5 -5 1e2 1E2"],
	"a hue angle": [(n) => cssColorToSrgb(`hsl(${n}deg 50% 50%)`) !== null, "1 1.5 .5 +5 -5 1e2 1E2"],
	"a --spacing() argument": [spacingCall, "1 1.5 .5 +5 -5 1e2 1E2"],
	"a fluid rem bound": [(n) => parseRemValue(`${n}rem`) !== null, "1 1.5 .5 +5 -5 1e2 1E2"],
	"a length that is no colour": [
		(n) => {
			const parts = arbitraryParts(`[${n}px]`);
			return parts !== null && arbitraryRole(parts, "none") === null;
		},
		"1 1.5 .5 +5 -5 1e2 1E2",
	],
	"a negated gradient angle": [compiles((n) => `-bg-linear-[${n}deg]`), "1 1.5 .5 +5 -5 1e2 1E2"],
	"a width variant's length": [compiles((n) => `min-[${n}px]:flex`), "1 1.5 .5 +5 1e2 1E2"],
	"a superellipse exponent": [superellipse, "1 1.5 .5 +5 -5 1e2 1E2"],
	"a spacing base": [spacingBase, "1 1.5 .5 +5 1e2 1E2"],
};

describe("the spellings of a number each surface takes", () => {
	for (const [surface, [takes, expected]] of Object.entries(SURFACES)) {
		it(surface, () => {
			expect(SPELLINGS.filter((n) => takes(n)).join(" ")).toBe(expected);
		});
	}
});
