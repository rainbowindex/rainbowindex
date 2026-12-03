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
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { parseAlphaPercent, readAlpha } from "../../src/css/alpha.js";
import { cssColorToSrgb } from "../../src/theme/color-text.js";
import { parseRemValue } from "../../src/theme/fluid.js";
import { arbitraryParts } from "../../src/vocabulary/arbitrary.js";
import { arbitraryRole } from "../../src/vocabulary/own-value.js";
import { codesOf } from "../helpers/diagnostics.js";
import { compileFunctions } from "../helpers/functions.js";
import { compileClasses } from "../helpers/rules.js";
import { defaultTheme } from "../helpers/theme.js";

/** The spellings every surface is asked about. */
const SPELLINGS = ["1", "1.5", ".5", "1.", "+5", "-5", "1e2", "1E2", "1.e2"] as const;

/** A surface: whether it takes `n` as a number, written where it reads one. */
type Takes = (n: string) => boolean;

const theme = defaultTheme();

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
	!codesOf(analyzeProjectCSS(`@spacing { base: ${n}rem; }`)).includes("RI-1020");

const SURFACES: Readonly<Record<string, readonly [Takes, string]>> = {
	"an alpha in CSS text": [(n) => typeof readAlpha(n) === "number", "1 1.5 .5 +5 -5 1e2 1E2"],
	"an alpha in a class name": [(n) => parseAlphaPercent(n) !== null, "1 1.5 .5 1."],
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
	"a superellipse exponent": [
		(n) => analyzeProjectCSS(`@rounded superellipse(${n});`).theme.corner !== null,
		"1 1.5 .5 +5 -5 1e2 1E2",
	],
	"a spacing base": [spacingBase, "1 1.5 .5 +5 1e2 1E2"],
};

describe("the spellings of a number each surface takes", () => {
	for (const [surface, [takes, expected]] of Object.entries(SURFACES)) {
		it(surface, () => {
			expect(SPELLINGS.filter((n) => takes(n)).join(" ")).toBe(expected);
		});
	}
});
