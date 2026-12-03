/**
 * Marker classes — `group`, `peer`, and their named forms.
 *
 * A marker is worn by an element so a relational variant has something to
 * anchor on: `group-hover:underline` compiles to `.group:hover &`, which only
 * matches when an ancestor carries `group`. The marker itself has no
 * declarations — Tailwind emits nothing for it either — which is exactly why it
 * cannot live among the utility resolvers. A resolver returning null means "no
 * such class", and a marker is a class.
 *
 * Class grammar with no theme in it, so it sits in the vocabulary: the class
 * resolver (cascade/resolve-class.ts), the `@apply` lints and the relational
 * variant family all read it, and none of them reads the utility layer.
 */

import { CSS_NAME_CLASS } from "../css/names.js";

/**
 * A named anchor is one CSS name — a run of the name characters every textual
 * reader shares (css/names.ts), so `group/café` is a marker and `café` an
 * anchor wherever a class can be named that. The pattern's source, for a
 * reader that splices it into a longer one; compile it with the `u` flag.
 */
export const RELATIONAL_NAME_SRC = `${CSS_NAME_CLASS}+`;

/**
 * {@link RELATIONAL_NAME_SRC}, whole. Shared with `splitRelationalName` in the
 * relational variant family (cascade/variants/families.ts), and the named-group
 * suffix of a variant (vocabulary/grammar.ts) is built from the same source, so
 * the three can never disagree: a name that `group-hover/item:` accepts as an
 * anchor is exactly a name that `group/item` validates as a marker.
 */
export const RELATIONAL_NAME_RE = new RegExp(`^${RELATIONAL_NAME_SRC}$`, "u");

/** The two relational roots. */
const MARKER_ROOTS: ReadonlySet<string> = new Set(["group", "peer"]);

/**
 * Is this parsed class a marker — a class that emits nothing *by design*, so
 * that no resolver answering it means the class is fine and its CSS is empty,
 * not that the class is unknown?
 *
 * Asked *after* the resolvers, never before, so a project's own
 * `@utility group { … }` still wins. Only the bare spelling counts: `.sm\:group`
 * in the DOM is not `.group`, so a marker under a variant — or carrying `!`, or
 * negated, or given a value — can never do its job, and comparing `raw` to
 * `utility` rules all of those out at once with no flag left to forget.
 *
 * The class resolver asks it (cascade/resolve-class.ts), which every surface
 * reaches a class through.
 */
export function isMarkerClass(parsed: { raw: string; utility: string }): boolean {
	return parsed.raw === parsed.utility && isMarkerUtility(parsed.utility);
}

/** True for `group`, `peer`, `group/item`, `peer/sidebar`. */
function isMarkerUtility(utility: string): boolean {
	const slash = utility.indexOf("/");
	if (slash === -1) return MARKER_ROOTS.has(utility);
	// The name pattern forbids a second slash, so `group/a/b` and a bare
	// `group/` are both rejected here rather than resolving to a broken anchor.
	return (
		MARKER_ROOTS.has(utility.slice(0, slash)) && RELATIONAL_NAME_RE.test(utility.slice(slash + 1))
	);
}
