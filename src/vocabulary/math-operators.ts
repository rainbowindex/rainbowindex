/**
 * Spacing the operators of a math function in an arbitrary value, the way
 * Tailwind CSS v4 spaces them (`addWhitespaceAroundMathOperators` in its
 * `utils/math-operators.ts`, which this follows rule for rule):
 * `w-[calc(100%-2rem)]` is written without spaces, because a class cannot hold
 * one, and CSS reads `100%-2rem` as one token — only `calc(100% - 2rem)` is a
 * subtraction.
 *
 * Only inside a math function (`calc`, `min`, `clamp`, … — the one list,
 * css/keywords.ts), and inside a parenthesis nested in one: anywhere else a `-`
 * is part of a name (`var(--a-b)`, `linear-gradient(to-right)`). A sign is left
 * alone — after an operator, an opening paren or a comma — and so is the
 * exponent of a number (`1e-3`). Every arbitrary value that names a math
 * function is spaced here as it is decoded, so the rules are this file's alone.
 *
 * Part of the vocabulary, browser-safe, because `ri()` decodes arbitrary values
 * as the compiler does.
 */

import {
	CC_COMMA,
	CC_HYPHEN,
	CC_LOWER_E,
	CC_PAREN_CLOSE,
	CC_PAREN_OPEN,
	CC_PERCENT,
	CC_PLUS,
	CC_SLASH,
	CC_SPACE,
	CC_STAR,
	CC_UPPER_E,
	isDigitCode,
	isLetterCode,
	isLowerCode,
} from "../chars.js";
import { trimCSSWhitespaceEnd } from "../css/whitespace.js";
import { MATH_FUNCTIONS } from "../css/keywords.js";
import { hasMathFunction } from "../css/calls.js";

// The four codes named for the operator each one is in a math expression.
const ADD = CC_PLUS;
const SUB = CC_HYPHEN;
const MUL = CC_STAR;
const DIV = CC_SLASH;

// A Set for the per-paren membership check, so the lookup allocates nothing on
// this per-arbitrary-value path. The names are the one math list's (css/keywords.ts).
const MATH_FUNCTIONS_SET = new Set(MATH_FUNCTIONS);

/** Whether a code is one of the four arithmetic operators: `+`, `-`, `*`, `/`. */
export function isMathOperator(code: number): boolean {
	return code === ADD || code === SUB || code === MUL || code === DIV;
}

/** How an operator inside a math function is written: as it is, with a space after it, or with one on each side. */
type OperatorSpacing = "none" | "after" | "around";

/**
 * The spacing of the operator at `i`, given what has been written so far.
 * `afterValue` is whether a number with its unit (`2rem`, `50%`) ended right
 * before it.
 */
function operatorSpacing(
	written: string,
	input: string,
	i: number,
	afterValue: boolean,
): OperatorSpacing {
	const trimmed = trimCSSWhitespaceEnd(written);
	const prev = trimmed.charCodeAt(trimmed.length - 1);
	const prevPrev = trimmed.charCodeAt(trimmed.length - 2);
	const next = input.charCodeAt(i + 1);
	// The exponent of a number: `-3.4e-2`.
	if ((prev === CC_LOWER_E || prev === CC_UPPER_E) && isDigitCode(prevPrev)) return "none";
	// A sign: after another operator, or at the start of an argument.
	if (isMathOperator(prev) || prev === CC_PAREN_OPEN || prev === CC_COMMA) return "none";
	// Already spaced before it: space it after as well.
	if (input.charCodeAt(i - 1) === CC_SPACE) return "after";
	if (
		isDigitCode(prev) ||
		isDigitCode(next) ||
		// The end of a call or of a parenthesised expression, or the start of one.
		prev === CC_PAREN_CLOSE ||
		next === CC_PAREN_OPEN ||
		isMathOperator(next) ||
		afterValue
	) {
		return "around";
	}
	return "none";
}

/** `input` with the operators of its math functions spaced, or `input` itself when it names none. */
export function addWhitespaceAroundMathOperators(input: string): string {
	// The shared gate requires `fn(`, not a bare substring — `1.5rem` must not
	// match "rem" and trigger the full char loop below.
	if (!hasMathFunction(input)) {
		return input;
	}

	let result = "";
	// One entry per open paren, innermost first: whether its contents are math.
	const formattable: boolean[] = [];

	let valuePos: number | null = null;
	let lastValuePos: number | null = null;

	for (let i = 0; i < input.length; i++) {
		const char = input.charCodeAt(i);

		// A number and its unit (`123px`, `50%`) are one value: `valuePos` is its
		// latest character while it lasts, `lastValuePos` its last once it is over.
		if (isDigitCode(char)) {
			valuePos = i;
		} else if (valuePos !== null && (char === CC_PERCENT || isLetterCode(char))) {
			valuePos = i;
		} else {
			lastValuePos = valuePos;
			valuePos = null;
		}

		// Consecutive whitespace inside a math function collapses to one.
		if (char === CC_SPACE && formattable[0] && result.charCodeAt(result.length - 1) === CC_SPACE) {
			continue;
		}

		if (char === CC_PAREN_OPEN) {
			result += input[i];
			// The name the paren opens, read back from it.
			let start = i;
			for (let j = i - 1; j >= 0; j--) {
				const inner = input.charCodeAt(j);
				if (isDigitCode(inner) || isLowerCode(inner)) start = j;
				else break;
			}
			const fn = input.slice(start, i);
			// A known math function starts formatting; a bare paren nested in one
			// keeps it until it closes; anything else stops it.
			formattable.unshift(MATH_FUNCTIONS_SET.has(fn) || (formattable[0] === true && fn === ""));
		} else if (char === CC_PAREN_CLOSE) {
			result += input[i];
			formattable.shift();
		} else if (char === CC_COMMA && formattable[0]) {
			result += ", ";
		} else if (isMathOperator(char) && formattable[0]) {
			const spacing = operatorSpacing(result, input, i, lastValuePos === i - 1);
			result +=
				spacing === "around" ? ` ${input[i]} ` : spacing === "after" ? `${input[i]} ` : input[i];
		} else {
			result += input[i];
		}
	}

	return result;
}
