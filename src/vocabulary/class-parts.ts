/**
 * The parts of a class — its variants, its `!`, its sign, an arbitrary property
 * — each read once.
 *
 * Three layers cut a class into these parts: the compiler's parser
 * (utilities/parser.ts), `ri()` (merge/) and the markup scanner (scanner/). A
 * class two of them cut differently is a class `ri()` claims for a name the
 * compiler never compiled, so the cuts are made here, of the lexical grammar
 * (vocabulary/grammar.ts).
 *
 * Browser-safe, importing the vocabulary and the leaves only: `ri()` ships the
 * class readers.
 */

import {
	CC_BANG,
	CC_BRACKET_CLOSE,
	CC_BRACKET_OPEN,
	CC_COLON,
	CC_HYPHEN,
	CC_PAREN_OPEN,
	isLowerCode,
} from "../chars.js";
import { CSS_VAR_NAME_SRC, classTopLevelIndexOf, forEachVariant } from "./grammar.js";

// ---------------------------------------------------------------------------
// A class
// ---------------------------------------------------------------------------

/** A class cut at its variants and its `!`: `sm:hover:p-4!`. */
export interface ClassParts {
	/** The variants, outermost first: `["sm", "hover"]`. */
	readonly variants: string[];
	/** Index of the colon ending the last variant, or -1 when there is none. */
	readonly prefixEnd: number;
	/** What the variants apply to, without its `!`: `p-4`. */
	readonly utility: string;
	/** Whether the class ends in the `!` that makes its declarations important. */
	readonly important: boolean;
}

/** `cls` cut into its variants, its utility and its `!`. */
export function classParts(cls: string): ClassParts {
	const variants: string[] = [];
	const prefixEnd = forEachVariant(cls, (start, colon) => {
		variants.push(cls.slice(start, colon));
	});
	const { utility, important } = afterVariants(cls, prefixEnd);
	return { variants, prefixEnd, utility, important };
}

/**
 * What a class applies to, and whether it carries the `!` — {@link classParts}
 * without the variants, for a loop that reads every token of a file and needs
 * no list of them: the same cut, with no array and no slice per variant.
 */
export function utilityOf(cls: string): Pick<ClassParts, "utility" | "important"> {
	return afterVariants(cls, forEachVariant(cls));
}

/** The utility and `!` of `cls` past the colon at `prefixEnd`. */
function afterVariants(cls: string, prefixEnd: number): Pick<ClassParts, "utility" | "important"> {
	const important = cls.charCodeAt(cls.length - 1) === CC_BANG;
	return { utility: cls.slice(prefixEnd + 1, important ? -1 : cls.length), important };
}

/**
 * Whether a utility is the negative of another: `-mt-4` negates `mt-4`. The sign
 * is a `-` followed by a lowercase letter, because a utility name starts with
 * one — `--x` and `-[…]` are not negations — and `-physical-` is the physical
 * infix written first, not a sign before `physical-…`.
 */
function isNegativeUtility(utility: string): boolean {
	if (utility.charCodeAt(0) !== CC_HYPHEN || utility.length < 2) return false;
	const next = utility.charCodeAt(1);
	return isLowerCode(next) && !utility.startsWith("-physical-");
}

/**
 * A CSS property name an arbitrary property may set: standard (`color`),
 * vendor-prefixed (`-webkit-mask-size`), or custom (`--my-var`).
 */
const ARBITRARY_PROPERTY_RE = new RegExp(`^(?:${CSS_VAR_NAME_SRC}|-?[a-z][a-z0-9-]*)$`, "u");

/**
 * A utility read as an arbitrary property — `[color:red]` is the property
 * `color` and the value `red`, as written — or null when it is not one: the
 * bracket has to close at the end of the utility and hold a property name, a
 * colon outside every nested group and escape, and a value. Whether the value
 * is one CSS can hold is the parser's question, asked of what this returns.
 */
export function arbitraryProperty(utility: string): { property: string; value: string } | null {
	if (
		utility.charCodeAt(0) !== CC_BRACKET_OPEN ||
		utility.charCodeAt(utility.length - 1) !== CC_BRACKET_CLOSE
	) {
		return null;
	}
	const inner = utility.slice(1, -1);
	const colon = classTopLevelIndexOf(inner, CC_COLON);
	if (colon === -1) return null;
	const property = inner.slice(0, colon);
	const value = inner.slice(colon + 1);
	return value !== "" && ARBITRARY_PROPERTY_RE.test(property) ? { property, value } : null;
}

const PHYSICAL_RE = /^(.+)-physical-(.+)$/;
const PHYSICAL_INFIX = "-physical-";

/**
 * The name with its `-physical-` infix taken out — `pl-physical-4` is `pl-4`
 * written in physical properties — or null when it has none. A bracket value
 * may contain the word (a URL), so a name with a bracket is cut only where the
 * infix is written straight before the value: `p-physical-[2rem]`,
 * `bg-physical-(--x)/[50%]`.
 */
function withoutPhysicalInfix(name: string): string | null {
	const bracket = name.indexOf("[");
	if (bracket === -1) {
		const match = PHYSICAL_RE.exec(name);
		return match === null ? null : `${match[1]}-${match[2]}`;
	}
	const at = name.indexOf(PHYSICAL_INFIX);
	if (at <= 0 || at > bracket) return null;
	const opener = name.charCodeAt(at + PHYSICAL_INFIX.length);
	return opener === CC_BRACKET_OPEN || opener === CC_PAREN_OPEN
		? name.slice(0, at) + name.slice(at + PHYSICAL_INFIX.length - 1)
		: null;
}

/** A utility cut at its arbitrary property, or at its sign and `-physical-` infix. */
export type UtilityCut =
	| { readonly kind: "property"; readonly property: string; readonly value: string }
	| {
			readonly kind: "name";
			/** The utility past its sign and infix: `pl-4` in `-pl-physical-4`. */
			readonly name: string;
			readonly negative: boolean;
			readonly physical: boolean;
	  };

/**
 * A utility (a class past its variants and `!`) cut into what the parser and
 * `ri()` both read: the arbitrary property it states, or its name, sign and
 * infix, the sign read first.
 */
export function cutUtility(written: string): UtilityCut {
	const property = arbitraryProperty(written);
	if (property !== null) return { kind: "property", ...property };
	const negative = isNegativeUtility(written);
	const unsigned = negative ? written.slice(1) : written;
	const logical = withoutPhysicalInfix(unsigned);
	return { kind: "name", name: logical ?? unsigned, negative, physical: logical !== null };
}
