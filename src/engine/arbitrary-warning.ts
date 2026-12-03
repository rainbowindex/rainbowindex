/**
 * Why a class's arbitrary value resolved to nothing, and the RI-1002 that says
 * so: a reading of the arbitrary-value grammar (vocabulary/arbitrary.ts) and of
 * the rule text's refusals (vocabulary/rule-text.ts), kept beside them so that a
 * change to either grammar, or to what counts as scanner noise, is made here
 * and nowhere else. The compiler (engine/class-entry.ts) asks it once per class
 * that compiled to nothing and holds the answer for the compile loop and the
 * class inspector.
 *
 * Browser-safe and pure: it reads only the class as the parser cut it.
 */

import {
	CC_DOLLAR,
	CC_HYPHEN,
	CC_PLUS,
	CC_SLASH,
	CC_STAR,
	CC_UNDERSCORE,
	CSS_WHITESPACE_CLASS,
	isDigitCode,
	isLetterCode,
	skipWhile,
} from "../chars.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import {
	ARBITRARY_TYPE_HINTS,
	type ArbitraryParts,
	headOf,
	unknownHintOf,
	writtenValue,
} from "../vocabulary/arbitrary.js";
import { arbitraryProperty } from "../vocabulary/class-parts.js";
import { endOfBracket } from "../vocabulary/grammar.js";
import {
	MAX_ARBITRARY_VALUE_LENGTH,
	type Refusal,
	refusalOfWritten,
} from "../vocabulary/rule-text.js";

/** What the diagnosis reads of a parsed class: the parser's cut (utilities/parser.ts `ParsedUtility` is one). */
export interface ArbitraryClass {
	/** The class as written. */
	readonly raw: string;
	/** The class without its variants and `!`. */
	readonly utility: string;
	/** The value as the parser cut it, or null. */
	readonly value: string | null;
	/** The value's arbitrary split, or null for a named value. */
	readonly parts: ArbitraryParts | null;
}

/**
 * What is wrong with a value worth a report: a refusal the rule text makes
 * wherever the value is written (every {@link Refusal} but `unclosed`, which an
 * unclosed bracket in scanned text makes too often to be worth one), a hint
 * that names no type, or a closed bracket no family reads.
 */
export type ArbitraryValueProblem =
	| { readonly kind: Exclude<Refusal, "unclosed"> }
	| { readonly kind: "unknown-hint"; readonly hint: string }
	| { readonly kind: "malformed" };

/** CSS whitespace inside a bracket: text the scanner read across a JS expression. */
const WHITESPACE_RE = new RegExp(CSS_WHITESPACE_CLASS);
/** Attribute-selector or wildcard syntax, `data-[state=*]` read out of markup. */
const SELECTOR_SYNTAX_RE = /[=*]/;
/** Whether a code may open a JavaScript identifier as a script writes one in ASCII: a letter, `_` or `$`. */
function isIdentifierStart(code: number): boolean {
	return isLetterCode(code) || code === CC_UNDERSCORE || code === CC_DOLLAR;
}

/** Whether a code may continue such an identifier: one that opens it, or a digit. */
function isIdentifierPart(code: number): boolean {
	return isIdentifierStart(code) || isDigitCode(code);
}

/** Whether a code is one of the four arithmetic operators. */
function isArithmeticOperator(code: number): boolean {
	return code === CC_PLUS || code === CC_HYPHEN || code === CC_STAR || code === CC_SLASH;
}

/**
 * Identifier arithmetic, `[count+1]` or `[a/b]` read out of a script: an
 * identifier, then one or more operations, each an operator and an integer or
 * another identifier.
 */
function isIdentifierArithmetic(text: string): boolean {
	if (!isIdentifierStart(text.charCodeAt(0))) return false;
	let i = skipWhile(text, 1, isIdentifierPart);
	let operations = 0;
	while (i < text.length) {
		if (!isArithmeticOperator(text.charCodeAt(i))) return false;
		const operand = text.charCodeAt(i + 1);
		if (isDigitCode(operand)) i = skipWhile(text, i + 1, isDigitCode);
		else if (isIdentifierStart(operand)) i = skipWhile(text, i + 2, isIdentifierPart);
		else return false;
		operations++;
	}
	return operations > 0;
}

/**
 * Whether a class's arbitrary value, which resolved to nothing, is worth a report,
 * and if so, why: a value or an arbitrary property the rule text refuses for what
 * it holds (vocabulary/rule-text.ts), each refused wherever it is written; a hint
 * that names no type (`""` for a value opening with a `:`); or a closed bracket
 * that reads as a value no family takes. Null for a value that is not worth one.
 *
 * Most brackets that fail are not utilities at all: attribute-selector or
 * wildcard syntax (`data-[state=*]` extracted from markup), whitespace from a JS
 * expression, identifier arithmetic. Those are text the scanner picked up, and say
 * nothing. Nor does an empty bracket, one past the length cap, or a value with a
 * `/modifier` its family does not take.
 */
function arbitraryValueProblem({
	utility,
	value,
	parts,
}: ArbitraryClass): ArbitraryValueProblem | null {
	// A lone bracket, and an arbitrary property the parser refused, are the utility.
	const written = writtenValue(value ?? utility);
	if (written === null) return null;
	const refusal = refusalOfWritten(written);
	if (refusal !== null && refusal !== "unclosed") return { kind: refusal };
	if (value === null && arbitraryProperty(utility) !== null) return null;
	const head = parts ?? headOf(written);
	const hint = unknownHintOf(head);
	if (hint !== null) return { kind: "unknown-hint", hint };
	if (head.empty || written[0] !== "[" || endOfBracket(written, 0) !== written.length - 1) {
		return null;
	}
	const inner = written.slice(1, -1);
	if (inner.length > MAX_ARBITRARY_VALUE_LENGTH) return null;
	if (SELECTOR_SYNTAX_RE.test(inner) || WHITESPACE_RE.test(inner)) return null;
	if (isIdentifierArithmetic(inner)) return null;
	return { kind: "malformed" };
}

/**
 * What RI-1002 says after naming the class, for each problem. A record over
 * every kind, so a new {@link Refusal} is a type error here until it has words.
 *
 * Three causes have an answer of their own, where the generic advice sends the
 * reader looking for a CSS property that is not the problem: a `;`, `{` or `}`
 * and an at-rule each refuse the class wherever it is written, and a hint
 * naming no type means the class asked for a reading no family has, and what
 * to change is the hint.
 */
const ADVICE: {
	readonly [K in ArbitraryValueProblem["kind"]]: (
		problem: Extract<ArbitraryValueProblem, { kind: K }>,
	) => string;
} = {
	structure: () =>
		"It holds `;`, `{` or `}`, which end a declaration or a rule, so no arbitrary value or property may carry one: the class emits nothing. Remove the character.",
	"at-rule": () =>
		"It holds an at-rule keyword such as `@import`, which starts a rule of its own, so no arbitrary value or property may carry one: the class emits nothing. Remove it, or quote it if it's text: `content-['@import']`.",
	vector: () =>
		"It holds `expression()`, `-moz-binding`, or a `javascript:` or `data:` URL, so no arbitrary value or property may carry it: the class emits nothing. Remove it.",
	malformed: () =>
		"Arbitrary utilities use `[property:value]` syntax, such as `[padding:1rem]` or `[mask-type:luminance]`. Use a known CSS property and a well-formed value, with no stray spaces and quoted strings escaped. For a CSS variable, use `[--my-var:value]`.",
	"unknown-hint": ({ hint }) => {
		const named =
			hint === "" ? "the value opens with a `:`, which names no type" : `\`${hint}\` is no type`;
		return `${named}, so the value has no reading: the hints are ${[...ARBITRARY_TYPE_HINTS].join(", ")}. Drop the hint to let the family read the value, or name one of those.`;
	},
};

/** The advice for one problem, read through its kind's entry in {@link ADVICE}. */
function adviceFor<P extends ArbitraryValueProblem>(problem: P): string {
	const say = ADVICE[problem.kind] as (problem: P) => string;
	return say(problem);
}

/**
 * RI-1002 for a class whose utility compiled to nothing and that carries an
 * arbitrary value worth a report ({@link arbitraryValueProblem}), or null. One
 * reading for its two readers: the compile loop, which raises it for an
 * authored class, and the class inspector, which reports the class as an
 * invalid arbitrary value rather than a typo'd utility name.
 */
export function unresolvedArbitraryWarning(parsed: ArbitraryClass): Diagnostic | null {
	const problem = arbitraryValueProblem(parsed);
	if (problem === null) return null;
	const truncated = parsed.raw.length > 100 ? `${parsed.raw.slice(0, 100)}...` : parsed.raw;
	return diagnostic(
		"RI-1002",
		`Couldn't resolve arbitrary utility "${truncated}". ${adviceFor(problem)}`,
	);
}
