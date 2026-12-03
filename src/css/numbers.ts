/**
 * Numbers in CSS text: the grammar readers of a number, a dimension or an angle
 * build on. It reads only the keyword comparison and the word-table helper, so
 * every layer reads it.
 *
 * It is CSS Syntax's `<number>`: an optional sign, digits with an optional
 * fraction or a fraction alone, and an optional exponent — `5`, `-.5`, `+1.5`,
 * `1e3`, `2.5E-1`. `1.` is not one: CSS reads its point as a token of its own,
 * so `opacity: 1.` is invalid and a browser drops it, and a reader that took
 * it would hand on text no browser keeps. A unit follows the number with
 * nothing between, and CSS compares it ASCII case-insensitively, as a
 * {@link keyword}: `90DEG` is `90deg`.
 *
 * A surface that takes less says so with a narrower spelling named here — a
 * class name writes no sign and no exponent ({@link CLASS_NUMBER}) — or with a
 * range it checks on the value read, never with a grammar of its own.
 * `__tests__/css/number-spellings.test.ts` holds what each surface takes.
 */

import { wordList } from "../text.js";
import { keyword } from "./keywords.js";

/** CSS's `<number>`, as a regular-expression source to splice into a pattern. */
export const CSS_NUMBER = String.raw`[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?`;

/**
 * A number as a class name spells one: no sign, no exponent — `50`, `.5`,
 * `1.5`, and `50.`, which a class has always read as 50. A class's `-` is its
 * own negation, and an `e` reads as part of a word. Never written into CSS as
 * spelled: a class's number is read, and the value written.
 */
export const CLASS_NUMBER = String.raw`(?:\d+\.?\d*|\.\d+)`;

const NUMBER_RE = new RegExp(`^${CSS_NUMBER}$`);
const NUMBER_START_RE = new RegExp(`^${CSS_NUMBER}`);
/** A number and what follows it: a unit, `%`, or nothing. */
const DIMENSION_RE = new RegExp(`^(${CSS_NUMBER})(%|[a-zA-Z]*)$`);

/** `text`, whole, as a CSS number; null when it is not one. */
export function readNumber(text: string): number | null {
	return NUMBER_RE.test(text) ? Number(text) : null;
}

/** Whether `text` opens with a CSS number: a shadow's offset, a token that is a length. */
export function startsWithNumber(text: string): boolean {
	return NUMBER_START_RE.test(text);
}

/**
 * The length units of CSS Values 4, lower-cased as CSS compares them: absolute,
 * font-relative, and the viewport and container units.
 */
export const LENGTH_UNITS: ReadonlySet<string> = new Set(
	wordList([
		"cm mm q in pc pt px",
		"em ex ch rem lh rlh",
		"vw vh vmin vmax vb vi svw svh lvw lvh dvw dvh",
		"cqw cqh cqi cqb cqmin cqmax",
	]),
);

/** The degrees in one of each CSS angle unit. */
const DEGREES_PER_ANGLE_UNIT: Readonly<Record<string, number>> = {
	deg: 1,
	grad: 360 / 400,
	rad: 180 / Math.PI,
	turn: 360,
};

/** The angle units, lower-cased. */
const ANGLE_UNITS: ReadonlySet<string> = new Set(Object.keys(DEGREES_PER_ANGLE_UNIT));

/** A number and its unit, lower-cased: `1.5REM` is 1.5 and `rem`; a percentage's unit is `%`. */
export interface Dimension {
	readonly value: number;
	readonly unit: string;
}

/**
 * `text`, whole, as a CSS number followed by its unit: null when it is not one,
 * or when `units` is given and holds no such unit. A bare number has none, so
 * it is no dimension; a percentage's unit is `%`.
 */
export function readDimension(text: string, units?: ReadonlySet<string>): Dimension | null {
	const match = DIMENSION_RE.exec(text);
	if (match === null || match[2] === "") return null;
	const unit = keyword(match[2]);
	return units === undefined || units.has(unit) ? { value: Number(match[1]), unit } : null;
}

/**
 * `text`'s number: a bare number's, or a dimension's with its unit set aside —
 * `0.25rem` is 0.25 — and null for any other text. For a value read for its
 * magnitude whatever it is measured in, such as a `@color` option's `0.02deg`.
 */
export function numberOf(text: string): number | null {
	return readNumber(text) ?? readDimension(text)?.value ?? null;
}

/** `text`, whole, as a CSS angle in degrees — a number with an angle unit — or null. */
export function readAngleDegrees(text: string): number | null {
	const angle = readDimension(text, ANGLE_UNITS);
	return angle === null ? null : angle.value * DEGREES_PER_ANGLE_UNIT[angle.unit];
}

/**
 * A CSS `<hue>`, in degrees: a `<number>` of them or an `<angle>`, finite. Null
 * for anything else. What a colour function's hue and `@color`'s `chroma hue`
 * read alike.
 */
export function readHue(text: string): number | null {
	const value = readNumber(text) ?? readAngleDegrees(text);
	return value !== null && Number.isFinite(value) ? value : null;
}

/** The weights CSS names, as `font-weight` reads them. */
const WEIGHT_KEYWORDS: Readonly<Record<string, number>> = { normal: 400, bold: 700 };

/**
 * `text` as an absolute CSS font weight: a number from 1 to 1000, or `normal`
 * (400) or `bold` (700) in any case, as CSS compares a keyword; null for anything
 * else. What a `@weight` value and a face's `weight` take, as `font-weight` and
 * `@font-face` do.
 */
export function readFontWeight(text: string): number | null {
	const word = keyword(text);
	if (Object.hasOwn(WEIGHT_KEYWORDS, word)) return WEIGHT_KEYWORDS[word];
	const value = readNumber(text);
	return value !== null && value >= 1 && value <= 1000 ? value : null;
}
