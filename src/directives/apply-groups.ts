/**
 * The grammar of an `@apply` body's variant groups.
 *
 * A group is parenthesised — `@apply hover:(px-2 py-1)` — because a brace opens
 * a block to every CSS parser and a parenthesis is an ordinary component value.
 * A class list has no groups (scanner/token-grammar.ts). The expansion is the
 * class grammar's (directives/variant-groups.ts), which this reads groups
 * through.
 */

import { CC_PAREN_OPEN } from "../chars.js";
import type { Report } from "../report.js";
import { walkGroupText } from "../vocabulary/grammar.js";
import type { OutputMap } from "./output-map.js";
import { endsGroupPrefix, expandGroups, matchDelimiter } from "./variant-groups.js";

/**
 * Rewrite `variant:( … )` groups into the `variant:{ … }` the expander reads, in
 * place.
 *
 * Written as two character swaps into a copy cut into UTF-16 code units, the unit
 * every offset here is in, so the expander and the `OutputMap` it builds can run
 * on the result without knowing anything happened.
 *
 * **`@apply` only.** A JS expression like `x ? 1 :(2)` contains `1:(` and would
 * be rewritten by a rule this liberal. Inside an `@apply` body there is no such
 * ambiguity — see `__tests__/directives/syntax-compat.test.ts`.
 */
function normalizeApplyParenGroups(input: string): string {
	if (!input.includes("(")) return input;
	const out = input.split("");
	let rewrote = false;
	// An escaped character is a character; a bracketed value is opaque, so the
	// `(` in `p-[--x:(]` opens no group. Both are read as the brace expander
	// reads them, by the group walk — the two spellings have to agree about
	// where a group ends.
	walkGroupText(input, 0, input.length, (code, i) => {
		// A group opens at a run of segment characters, then a `:`, then the
		// delimiter. `supports-(display:grid)` has no colon before its paren and
		// is left alone.
		if (code !== CC_PAREN_OPEN || !endsGroupPrefix(input, i)) return undefined;
		const close = matchDelimiter(input, i);
		if (close < 0) return undefined;
		out[i] = "{";
		out[close] = "}";
		rewrote = true;
		// A nested group is left to its own turn of the walk: it runs through
		// the body it just opened rather than over it.
		return undefined;
	});
	return rewrote ? out.join("") : input;
}

/**
 * Variant-group expansion for an `@apply` body: parentheses first, then the
 * shared expander. `report` hears what the expander finds. `map`, when given, is
 * the expander's: from the expansion back to `input`, whose offsets the rewrite
 * keeps.
 */
export function expandApplyBodyGroups(
	input: string,
	report: Report,
	path?: string,
	map: OutputMap | null = null,
): string {
	return expandGroups(normalizeApplyParenGroups(input), report, { file: path }, map);
}
