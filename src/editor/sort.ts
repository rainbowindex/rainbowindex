/**
 * One order, for everything that orders class names.
 *
 * A "sort classes" command in an editor, a formatter plugin, and a CLI
 * codemod all have to agree, and the only way to guarantee that is for all
 * three to call the same comparator. The order is the one the emitted CSS uses,
 * read off the engine's per-theme memo entries (`compareEntries`,
 * engine/class-entry.ts), the comparison `compile()` sorts its rules by, so
 * reading a sorted class attribute tells you what the cascade will do —
 * including which of two conflicting classes actually wins. The order is
 * published as a comparison only: the key behind it is the engine's, and moves
 * whenever a variant does.
 *
 * **A class list that reaches `ri()` must not be sorted.** `ri()` is
 * right-most-wins over its arguments, so reordering changes the result. This
 * is for a static class attribute, where the CSS decides and the attribute's
 * order carries no meaning at all.
 */

import { compareEntries, compileClassMemo } from "../engine/class-entry.js";
import { weakMemo } from "../memo.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";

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
