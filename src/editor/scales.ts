/**
 * The named scales, as a host lists them: which directive fills which of a
 * session's token records (`EditorSession.tokens()`), the class family its names
 * make, and whether a colon-less block in its body is lifted into a custom
 * utility of that family. Read off the directives' rows — the theme record each
 * one's names merge into, its classes and its body — so a scale the engine adds
 * is a row here without a host spelling it again.
 *
 * `@color`, `@spacing` and `@fluid` are not among them: a palette, a base and
 * ranges, whose tokens are not one record of names.
 */

import { isEntriesBody, type NamedRecord } from "../directives/foundation.js";
import { DIRECTIVE_TYPE_NAMES, type DirectiveType } from "../directives/names.js";
import { DIRECTIVES, themeFieldOf } from "../directives/registry.js";
import type { ThemeTokens } from "./tokens.js";

/** One named scale. */
export interface ThemeScale {
	/** The directive that declares it, without its `@`: `weight`. */
	readonly directive: DirectiveType;
	/** Where `EditorSession.tokens()` keeps its names. */
	readonly field: keyof ThemeTokens;
	/** The class family its names make — `font` for `@weight`, so `font-bold` — or `""` for one whose names are variants (`@breakpoint`). */
	readonly prefix: string;
	/**
	 * Whether a colon-less `name { … }` or `name-* { … }` block nested in its
	 * body is lifted into a custom utility under {@link prefix}: `roof-*` inside
	 * `@rounded` defines `rounded-roof-*`.
	 */
	readonly liftsBlocks: boolean;
}

/** The theme record a scale's names fill: one its names merge into, or `@font`'s slots. */
type ScaleField = Exclude<NamedRecord, "colors"> | "fonts";

/**
 * A scale's theme record and class family, or undefined for a directive that
 * is no scale here. `@font` merges into no record — its slots are `fonts`, and
 * make the `font-<slot>` classes — so it is stated here.
 */
function scaleOf(
	directive: DirectiveType,
): { readonly field: ScaleField; readonly family: string } | undefined {
	if (directive === "font") return { field: "fonts", family: "font" };
	const field = themeFieldOf(directive);
	if (field === null || field === "colors") return undefined;
	return { field, family: DIRECTIVES[directive].classes?.prefix ?? "" };
}

/**
 * Where `tokens()` keeps a scale's theme record: under the record's own name,
 * but for `text`, which it lists as `textSizes`. Checked, not asserted: a
 * record `tokens()` does not keep is a type error here.
 */
const tokensField = (field: ScaleField): keyof ThemeTokens =>
	field === "text" ? "textSizes" : field;

/** The named scales, in the registry's order. */
export const THEME_SCALES: readonly ThemeScale[] = Object.freeze(
	DIRECTIVE_TYPE_NAMES.flatMap((directive): ThemeScale[] => {
		const scale = scaleOf(directive);
		if (scale === undefined) return [];
		return [
			Object.freeze({
				directive,
				field: tokensField(scale.field),
				prefix: scale.family,
				liftsBlocks:
					isEntriesBody(DIRECTIVES[directive].body) &&
					DIRECTIVES[directive].body.utilityBlocks !== null,
			}),
		];
	}),
);
