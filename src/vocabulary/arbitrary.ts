/**
 * Where an arbitrary value's parts are — `[3px]`, `(color:--x)`,
 * `[length:1rem]/7`: its type hint, its `/modifier`, and whether it names a value
 * at all.
 *
 * Both layers read it here: `ri()` asks what a value is from the spelling the
 * author wrote, and the parser takes the hint off a value through the same
 * split, so the two cut a value in one place. What a declaration takes is not in
 * the split: {@link ArbitraryParts.written} is as written, and a family writes
 * the text vocabulary/rule-text.ts reads from it (`UtilityContext.css`).
 *
 * Value grammar with no theme in it, so it sits in the vocabulary below the
 * parser and the families. Browser-safe, importing the class grammar and the
 * leaves only: `ri()` ships to the browser and runs every reader here.
 */

import { CSS_NAME_CLASS } from "../css/names.js";
import { wordList } from "../text.js";
import { modifierIndex } from "./grammar.js";

// ---------------------------------------------------------------------------
// The split: hint, value, modifier
// ---------------------------------------------------------------------------

/**
 * A leading `<name>:` inside the brackets or parens. No CSS value these families
 * take starts that way, so whatever stands there reads as a hint, whether or not
 * it names a type (see ARBITRARY_TYPE_HINTS).
 *
 * The name is CSS name characters (css/names.ts) rather than `a-z`, and may be
 * empty, because the point of reading it is to refuse it: `[FOO:bar]`,
 * `[foo2:bar]`, `[café:bar]`, `[--x:1px]`, `[1:2]` and `[:bar]` name no type.
 *
 * Refusing them is a deliberate divergence, not parity: measured against
 * Tailwind 4.3.3, only `bg-[:bar]` compiles to nothing there. It emits
 * `border-color: FOO:bar`, `border-color: foo2:bar`, `padding: 1:2` and
 * `background-color: 1px` for the other four — a prefix it does not recognise as
 * a hint is passed through as part of the value, where a prefix it does
 * recognise is dropped (`border-[foo:bar]` is `border-color: bar`). Both of its
 * answers are a declaration; ours is no rule and an `[RI-1002]`.
 */
const RE_TYPE_HINT = new RegExp(`^(${CSS_NAME_CLASS}*):`, "u");

/** Where a class name's arbitrary value opens: the `-[` or `-(` the parser splits the name on. */
const RE_CLASS_ARBITRARY = /-[[(]/;

/**
 * The type names an arbitrary value can be hinted with: `[length:1rem]`,
 * `(color:--x)`. Tailwind 4.3.3's hints, plus `time`, which this engine reads
 * for the transition families.
 *
 * Written as one space-separated string, split once at module init: the same
 * data with a third of the punctuation, and this module ships to the browser.
 */
export const ARBITRARY_TYPE_HINTS: ReadonlySet<string> = new Set(
	wordList([
		"length color url image number percentage angle time position family-name line-width any",
	]),
);

/**
 * The leading type hint of an arbitrary value's inner text, or null when it
 * opens with none at all (`'a:b'`, `url(http://x)`, `calc(1px-(2px))`). `""` is
 * an answer, not a miss: `[:bar]` opens with a colon, which names no type.
 */
function leadingTypeHint(inner: string): string | null {
	const match = RE_TYPE_HINT.exec(inner);
	return match === null ? null : match[1];
}

/** An arbitrary value taken apart: its hint, the value as written, its modifier. */
export interface ArbitraryParts {
	/** The type hint (`length` in `[length:1px]`), or null. */
	readonly hint: string | null;
	/**
	 * The value after the hint, undecoded and unrefused, `var(--x)` for the `(--x)`
	 * shorthand: what the value predicates and `ri()` read. Nothing here is safe to
	 * write into a rule.
	 */
	readonly written: string;
	/** The `/modifier` the value carries (`7` in `[3px]/7`), or null. */
	readonly modifier: string | null;
	/** The brackets close over no value: `[]`, `()`, `(--)`, `[color:]`. */
	readonly empty: boolean;
}

/**
 * An arbitrary class value taken apart, or null for a named value (`red-500`,
 * `2`). The `/modifier` is split off, not lost: what a family reads is the
 * value, and whether it reads the modifier at all is a separate question. In the
 * arbitrary spelling a `/` can be nothing else, where in a named value it may be
 * the value itself (`w-1/2`, `aspect-16/9`).
 */
export function arbitraryParts(classValue: string): ArbitraryParts | null {
	const first = classValue[0];
	// A named value (`red-500`, `2`) opens with neither; most values are named.
	if (first !== "[" && first !== "(") return null;
	const slash = modifierIndex(classValue);
	const end = slash === -1 ? classValue.length : slash;
	const last = classValue[end - 1];
	const shorthand = first === "(" && last === ")";
	if (!shorthand && !(first === "[" && last === "]")) return null;
	const inner = classValue.slice(1, end - 1);
	const hint = leadingTypeHint(inner);
	const value = hint === null ? inner : inner.slice(hint.length + 1);
	return {
		hint,
		written: shorthand ? `var(${value})` : value,
		modifier: slash === -1 ? null : classValue.slice(slash + 1),
		// `(--)` names a custom property with no name, which is as empty as `()`:
		// in the shorthand the `--` is the name's prefix, not the value.
		empty: value === "" || (shorthand && value === "--"),
	};
}

/**
 * `classValue` without the hint its split read (`parts`): `[color:red]/50` is
 * `[red]/50`. What the parse keeps as a class's value, so no reader past the
 * parser can read the hint a second time — what follows it is the value, as
 * written, `[color:foo:bar]` the colour `foo:bar`.
 */
export function withoutHint(classValue: string, parts: ArbitraryParts | null): string {
	if (parts === null || parts.hint === null) return classValue;
	return `${classValue[0]}${classValue.slice(parts.hint.length + 2)}`;
}

// ---------------------------------------------------------------------------
// Values no family reads
// ---------------------------------------------------------------------------

/**
 * The arbitrary value a class name carries, as written — `p-[3px]/7` is `[3px]/7`,
 * `bg-(color:--x)` is `(color:--x)` — or null when the name carries none. The value
 * opens at the first `-[` or `-(`. An arbitrary *property* class (`[color:red]`,
 * `[--my-var:1px]`) has no such split and is not one of these: it names a
 * property, not a type, and every caller answers it before asking here.
 */
export function classArbitraryValue(className: string): string | null {
	const at = className.search(RE_CLASS_ARBITRARY);
	return at === -1 ? null : className.slice(at + 1);
}

/**
 * The arbitrary value a class value writes, as written: the value itself when it
 * opens one, else the one after its first `-[` or `-(`, a value the dispatch cut
 * at a shorter root (`to-r-[foo:bar]/7`). Null when it writes none.
 */
export function arbitrarySpelling(value: string): string | null {
	return value[0] === "[" || value[0] === "(" ? value : classArbitraryValue(value);
}

/** What decides whether any family can read a value. {@link ArbitraryParts} is one. */
export interface ValueHead {
	/** The hint the value asks for: `length` for `[length:1px]`, `""` for `[:bar]`, or null. */
	readonly hint: string | null;
	/** The brackets close over no value. */
	readonly empty: boolean;
}

const NO_HEAD: ValueHead = Object.freeze({ hint: null, empty: false });

/**
 * The head of the arbitrary value `value` writes, for a value with no split of
 * its own: one that opens a bracket and never closes it (`[foo:bar`, which the
 * scanner can still take out of markup) is read for the hint in front of it,
 * and one that writes none has no hint.
 */
export function headOf(value: string): ValueHead {
	const written = arbitrarySpelling(value);
	if (written === null) return NO_HEAD;
	return arbitraryParts(written) ?? { hint: leadingTypeHint(written.slice(1)), empty: false };
}

/** The hint a value asks for that names no type (`foo` in `border-[foo:bar]`), or null. */
export function unknownHintOf({ hint }: ValueHead): string | null {
	return hint !== null && !ARBITRARY_TYPE_HINTS.has(hint) ? hint : null;
}

/**
 * Whether a value is one no family has a reading for, whatever the family. The
 * engine resolves such a class to no rule (utilities/index.ts) and `ri()` claims
 * nothing for it (merge/resolve.ts).
 *
 * A hint naming no type has asked for a reading nothing has. Brackets that close
 * over nothing (`[]`, `()`, `(--)`, `[color:]`) leave nothing to read, which is
 * the shape an interpolated `` ri(`text-[${size}]`) `` makes when `size` is empty.
 * `[--]`, `[_]` and `[ ]` are not these: the bracket spelling passes `--` through
 * as a value, and `_` decodes to a space.
 */
export function isUnreadable(head: ValueHead): boolean {
	return head.empty || unknownHintOf(head) !== null;
}
