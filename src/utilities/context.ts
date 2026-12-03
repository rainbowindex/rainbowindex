/** What a utility resolver is handed: the class, cut once at the root it was registered for. */

import { CC_SLASH } from "../chars.js";
import type { Report } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { type ArbitraryParts, arbitraryParts } from "../vocabulary/arbitrary.js";
import { arbitraryRole, type OwnValueName } from "../vocabulary/own-value.js";
import { splitModifier } from "../vocabulary/grammar.js";
import { valueAfter } from "../vocabulary/roots.js";
import { bracketText } from "../vocabulary/rule-text.js";
import type { UtilityResult } from "./result.js";

/**
 * What a resolver is handed: the class, already cut at the root it was
 * registered for.
 *
 * The dispatch (utilities/index.ts) finds the root once, from the class name
 * alone, and cuts the value once per root ({@link contextAt}). A resolver reads
 * `value`, `base`, `modifier` and `bare` rather than slicing `full` at a length
 * it knows by heart, and is not told which root it was called for: a reading
 * that differs by root — the side a border colour lands on, the layers a mask
 * stop draws — is bound to its root where its row is built
 * (utilities/roots/types.ts, `resolverRows`), and a reading two roots share
 * reads the same of both. So no resolver can read a root differently from the
 * dispatch that chose it.
 */
export interface UtilityContext {
	/**
	 * What follows the root: `2` in `border-t-2`, `""` for the bare root, and the
	 * whole `/…` tail for a modifier with no value in front of it (`/20` in
	 * `shadow/20`).
	 */
	readonly value: string;
	/**
	 * The value cut at its `/modifier`, the way `splitModifier`
	 * (vocabulary/grammar.ts) cuts a class value for every family and for `ri()`:
	 * `md` and `20` in `shadow-md/20`, `lg` and `7` in `text-lg/7`. A bare root
	 * that takes a modifier has `""` and the modifier (`shadow/20`,
	 * `@container/main`). `modifier` is null when the value carries none, and
	 * `base` is then the value. A family whose own value holds the `/` — a
	 * fraction, a ratio — reads `value` whole.
	 */
	readonly base: string;
	readonly modifier: string | null;
	/**
	 * The class names its root and no value: `ring`, `rounded-t`, and on a root
	 * that takes a modifier with no value, `shadow/20`. The one test for "the
	 * bare root" — a theme scale reads its `DEFAULT` entry for it (`readScale`,
	 * utilities/ladder.ts).
	 */
	readonly bare: boolean;
	/** The whole class, without variants, `!` or the sign. */
	readonly full: string;
	readonly negative: boolean;
	readonly theme: ResolvedTheme;
	/** Where a resolver reports what it finds about the class (RI-1501…1504). */
	readonly report: Report;
	/**
	 * `value`'s arbitrary split — its type hint (`length` in
	 * `border-[length:1px]`), the value as written, and the `/modifier` — or null
	 * for a named value. What the value predicates read (vocabulary/); nothing in
	 * it goes into a declaration.
	 */
	readonly parts: ArbitraryParts | null;
	/**
	 * `base`'s bracket as a declaration writes it: decoded, closed and past the
	 * refusal (vocabulary/rule-text.ts), with no hint and no `/modifier`. Null for
	 * a named value and for one refused. A family writes a class's arbitrary text
	 * from here; one whose value takes no `/modifier` reads {@link wholeCSS}.
	 */
	readonly css: string | null;
}

/** {@link UtilityContext.css} on a family whose value takes no `/modifier`, where a class writing one is no class of it. */
export function wholeCSS({ css, modifier }: UtilityContext): string | null {
	return modifier === null ? css : null;
}

/**
 * {@link UtilityContext.css} where the bracket is the value `own` names beside a
 * colour (vocabulary/own-value.ts), and null where it is the colour's or names
 * nothing: the one test every reading of a contested root's own value asks — a
 * ladder's arbitrary step, a text size, a whole shadow — and the colour asks the
 * other way round (utilities/color.ts), so the two cannot both take a value.
 */
export function ownCSS({ css, parts }: UtilityContext, own: OwnValueName): string | null {
	return css !== null && parts !== null && arbitraryRole(parts, own) === "own" ? css : null;
}

/** What every context of one class shares: everything but where it is cut. */
export interface ClassReading
	extends Pick<UtilityContext, "full" | "negative" | "theme" | "report"> {
	/** The value the request split off, and its split (`ParsedUtility.parts`). */
	readonly split: {
		readonly value: string | null;
		readonly parts: ArbitraryParts | null;
	};
}

/**
 * The context a class is handed at `root`: its value, cut once for every
 * resolver of that root. `""` is no root at all — a name the static lookup
 * reads whole.
 *
 * A context that cuts the request's own value carries the request's split. One
 * the dispatch cuts elsewhere — at a shorter root, whose value begins with the
 * rest of the longer root's name — is split as written: the hint the parser
 * took off belongs to the request's value.
 */
export function contextAt(root: string, reading: ClassReading): UtilityContext {
	const { full, negative, theme, report, split } = reading;
	const value = root === "" ? full : valueAfter(full, root);
	// `<root>/<modifier>`: a modifier with no value before it. A lone `/` is
	// neither — `shadow/` names no modifier, as `red-500/` names none.
	const slashed = value.charCodeAt(0) === CC_SLASH && value.length > 1;
	const { base, modifier } = slashed
		? { base: "", modifier: value.slice(1) }
		: splitModifier(value);
	const parts = value === split.value ? split.parts : arbitraryParts(value);
	const bare = value === "" || slashed;
	return {
		value,
		base,
		modifier,
		bare,
		full,
		negative,
		theme,
		report,
		parts,
		css: bracketText(base),
	};
}

export type UtilityResolver = (ctx: UtilityContext) => UtilityResult | null;
