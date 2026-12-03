/**
 * One order, for everything that orders class names.
 *
 * A "sort classes" command in an editor, a formatter plugin, and a CLI
 * codemod all have to agree, and the only way to guarantee that is for all
 * three to call the same comparator. The order is the one the emitted CSS uses:
 * the cascade order (`compareRules`, cascade/ordering.ts), then the same
 * codepoint tie-break `compile()` applies to rules, so reading a sorted class
 * attribute tells you what the cascade will do — including which of two
 * conflicting classes actually wins. The order is published as a comparison
 * only: the key behind it is the engine's, and moves whenever a variant does.
 *
 * **A class list that reaches `ri()` must not be sorted.** `ri()` is
 * right-most-wins over its arguments, so reordering changes the result. This
 * is for a static class attribute, where the CSS decides and the attribute's
 * order carries no meaning at all.
 */

import { compareRules } from "../cascade/ordering.js";
import { type ClassCompileEntry, compileClassMemo } from "../engine/class-entry.js";
import { markerSelector } from "../engine/inspector.js";
import { weakMemo } from "../memo.js";
import { compareCodeUnits } from "../text.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";

/**
 * Where an entry goes before anything else is compared: a class the compiler
 * will not emit a rule for first — a custom class, a CSS-module name, or a typo
 * has no place in the cascade, and moving it would lose the only ordering it
 * has — then a marker (`group`), which is valid and emits nothing, then a rule.
 */
function placeOf(entry: ClassCompileEntry): number {
	return entry.kind === "rule" ? 2 : entry.kind === "marker" ? 1 : 0;
}

/**
 * The emission order of two classes, read off the engine's per-theme memo
 * entries (engine/class-entry.ts) — the same ones the compile loop sorts. Two
 * classes with no rule compare equal, and so does a class with itself; two
 * markers compare by the anchor they put on their element.
 */
function compareEntries(a: ClassCompileEntry, b: ClassCompileEntry): number {
	if (a.kind === "rule" && b.kind === "rule") return compareRules(a, b);
	if (a.kind === "marker" && b.kind === "marker") {
		return compareCodeUnits(markerSelector(a.parsed), markerSelector(b.parsed));
	}
	return placeOf(a) - placeOf(b);
}

/**
 * The comparator of a theme: negative when `a`'s rule emits before `b`'s,
 * positive after, 0 when nothing orders them. One per theme object, shared, so
 * a host can hand it to `Array#sort` as it is, which is how the session orders a
 * list. Unresolvable classes come first, in their original order; everything else
 * follows in emission order. `Array#sort` has been specified stable since ES2019,
 * so what the order leaves equal — two classes with no rule, or one class written
 * twice — keeps the order it came in.
 *
 * A brace group is not a class. Each string here is one class: a group split on
 * its spaces — `hover:{underline` and `font-bold}` out of a class attribute —
 * sorts as two unknown strings. Expand groups with `expandVariantGroups` first.
 */
export const compareClassesUnder: (theme: ResolvedTheme) => (a: string, b: string) => number =
	weakMemo(
		(theme) =>
			(a: string, b: string): number =>
				compareEntries(compileClassMemo(a, theme), compileClassMemo(b, theme)),
	);
