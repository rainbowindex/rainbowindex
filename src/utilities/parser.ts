/**
 * Parses utility class strings into structured tokens.
 *
 * "hover:bg-red-500"  → { variants: ["hover"], utility: "bg", value: "red-500" }
 * "sm:p-4"            → { variants: ["sm"], utility: "p", value: "4" }
 * "text-center!"      → { variants: [], utility: "text-center", value: null, important: true }
 * "p-[13px]"          → { variants: [], utility: "p", value: "[13px]" }
 * "@md:flex"           → { variants: ["@md"], utility: "flex", value: null }
 * "pl-physical-4"     → { variants: [], utility: "pl", value: "4", physical: true }
 */

import { CSS_VAR_NAME_SRC, endOfBracket } from "../vocabulary/grammar.js";
import { classParts, cutUtility } from "../vocabulary/class-parts.js";
import { longestRoot } from "../vocabulary/roots.js";
import { arbitraryParts, classArbitraryValue, withoutHint } from "../vocabulary/arbitrary.js";
import { declarationText } from "../vocabulary/rule-text.js";
import { WHOLE_NAMES } from "../vocabulary/whole-names.js";
import type { ParsedUtility } from "./result.js";

/**
 * What one resolution asks of `resolveUtility` (utilities/index.ts): the class's
 * value, name and sign as the parser cuts them, and the value's split. A
 * ParsedUtility is one, and the parser is what makes one. Defined beside the
 * parse it is a view of, so the leaf helpers never read the parser.
 */
export type UtilityRequest = Pick<ParsedUtility, "value" | "name" | "negative" | "parts">;

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/** What a name's value parses to. */
type ReadName = Pick<ParsedUtility, "utility" | "value" | "parts">;

/**
 * An arbitrary value as the parse keeps it, or null when it is not one the parser
 * reads whole: a bracket that closes at its own end, or a shorthand holding a
 * custom property, with a `/modifier` that names something. The hint comes off,
 * so the value is what a family reads and `bg-(--x)` is `bg-[var(--x)]`. Nothing
 * is refused here: the text a declaration takes is read from it per context
 * (`UtilityContext.css`).
 */
function readArbitraryValue(written: string): Pick<ReadName, "value" | "parts"> | null {
	const parts = arbitraryParts(written);
	if (parts === null) return null;
	if (written[0] === "[") {
		const whole = parts.modifier === null && endOfBracket(written, 0) === written.length - 1;
		return whole ? { value: `[${parts.written}]`, parts } : null;
	}
	if (parts.modifier === "" || !SHORTHAND_VAR_RE.test(parts.written)) return null;
	const modifier = parts.modifier === null ? "" : `/${parts.modifier}`;
	return { value: `[${parts.written}]${modifier}`, parts };
}

/**
 * A name past its sign and infix, cut into its utility and value: at its `-[` or
 * `-(` when that opens a value the parser reads whole, else at its root. A whole
 * static name is its own utility: "flex" is not "fle" + "x", and `flex-row` is
 * not the `flex` root with the value `row`. A bracket with no name in front of it
 * (`[13px]`, `-[13px]`) is no utility and a value, so it stays whole.
 */
function readName(name: string): ReadName {
	if (WHOLE_NAMES.has(name) || name[0] === "[") return { utility: name, value: null, parts: null };
	const written = classArbitraryValue(name);
	if (written !== null) {
		const utility = name.slice(0, name.length - written.length - 1);
		const read = utility === "" ? null : readArbitraryValue(written);
		if (read !== null) return { utility, ...read };
		if (utility === "") return { utility: name, value: null, parts: null };
	}
	// A value that is arbitrary here carries a `/modifier`, or does not close where
	// it should; its hint comes off as it comes off a bracket, and the split keeps it.
	const { utility, value } = splitUtilityValue(name);
	if (value === null) return { utility, value: null, parts: null };
	const parts = arbitraryParts(value);
	return { utility, value: withoutHint(value, parts), parts };
}

/**
 * Parse a single utility class string into its structural components.
 */
export function parseUtility(raw: string): ParsedUtility {
	// Variants, `!`, sign and infix are cut where every reader of a class cuts them
	// (vocabulary/class-parts.ts), so `ri()` claims for the utility this compiles.
	const { variants, prefixEnd, utility: base, important } = classParts(raw);
	const variantPrefix = raw.slice(0, prefixEnd + 1);
	const cut = cutUtility(base);
	if (cut.kind === "property") {
		// A value the bracket reading refuses rejects the class outright, and the
		// class stays whole as its utility.
		const value = declarationText(cut.value);
		const utility = value === null ? base : `[${cut.property}]`;
		return {
			raw,
			variants,
			variantPrefix,
			base,
			utility,
			value: null,
			name: utility,
			important,
			physical: false,
			negative: false,
			arbitraryProperty: value === null ? null : { property: cut.property, value },
			parts: null,
		};
	}
	const { utility, value, parts } = readName(cut.name);
	return {
		raw,
		variants,
		variantPrefix,
		base,
		utility,
		value,
		name: value === null ? utility : `${utility}-${value}`,
		important,
		physical: cut.physical,
		negative: cut.negative,
		arbitraryProperty: null,
		parts,
	};
}

/** What the `-(--var)` shorthand reads as: a custom property name, and an
 *  optional `,fallback`, whose delimiters the declaration text's own reading holds
 *  to closing. */
const SHORTHAND_VAR_RE = new RegExp(String.raw`^var\(${CSS_VAR_NAME_SRC}(?:,.*)?\)$`, "su");

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

/**
 * Split a utility string into its root and value: at the longest root a `-`
 * follows (vocabulary/roots.ts), else at the first `-`.
 *
 * "bg-red-500"  → { utility: "bg", value: "red-500" }
 * "p-4"         → { utility: "p", value: "4" }
 * "flex"        → { utility: "flex", value: null }
 * "rounded-tl-lg" → { utility: "rounded-tl", value: "lg" }
 */
function splitUtilityValue(input: string): { utility: string; value: string | null } {
	const firstDash = input.indexOf("-");
	if (firstDash === -1) return { utility: input, value: null };
	const cut = longestRoot(input, true)?.length ?? firstDash;
	return { utility: input.slice(0, cut), value: input.slice(cut + 1) || null };
}
