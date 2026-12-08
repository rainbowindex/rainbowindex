/**
 * Which color a name or a token ultimately paints: its entry followed through
 * every alias and every `var(--color-…)` reference to the definition at the
 * end. Every measurement of a color — a contrast warning, a swatch, a
 * tokens.json value — starts here, from one of two inputs: a `--color-*`
 * variable ({@link resolveColorToken}) or a palette name
 * ({@link resolveColorName}).
 */

import { trimCSSWhitespace } from "../../css/whitespace.js";
import {
	type ColorDefinition,
	colorNamed,
	colorToken,
	colorVariableName,
	type GenerativeColor,
	resolveAliasTarget,
} from "./colors.js";

/** A color a token ultimately holds, once every reference in front of it has
 *  been followed. */
export type ResolvedColor =
	/** A stop a reference or a token named (`grey-450`), and the name of the ramp it named it on. */
	| { readonly def: GenerativeColor; readonly stop: number; readonly ramp: string }
	/** The whole entry: a ramp, a value, a pair, a keyword. */
	| { readonly def: ColorDefinition; readonly stop: null };

/**
 * What `--color-<token>` holds, before anything in it is followed: the entry,
 * stop or pole {@link colorToken} says writes that variable. When none does, a
 * palette entry of the whole name that writes no variable of it — a whole ramp,
 * a keyword — is still what the name means. Null for a name nothing answers.
 */
function tokenHolds(colors: Record<string, ColorDefinition>, token: string): ResolvedColor | null {
	const written = colorToken(colors, token);
	if (written?.kind === "stop") return { def: written.def, stop: written.stop, ramp: written.ramp };
	if (written !== null) return { def: written.def, stop: null };
	return Object.hasOwn(colors, token) ? { def: colors[token], stop: null } : null;
}

/**
 * Follow every indirection a project can write between a value and the color
 * its page paints through it, to the color at the end:
 *
 * - an alias (`body: bad`, `paper: mid`), followed by {@link resolveAliasTarget};
 * - a reference to another token's variable, which is what a stop reference
 *   parses to (`paper: grey-450` → `var(--color-grey-450)`) and what a
 *   hand-written `var(--color-accent)` is.
 *
 * `resolveAliasTarget` answers the question EMISSION asks (which variable shape
 * to write, so the emitted CSS mirrors the chain the author wrote); this
 * answers the question a MEASUREMENT asks: which color is at the end of it,
 * references included. Null when the chain ends nowhere readable: a name the
 * theme does not define (RI-1105 has warned), or a cycle (RI-1107), whether of
 * aliases or of references: `a: var(--color-b); b: var(--color-a)` returns to a
 * name it already passed, and the walk stops there rather than looping.
 */
function follow(
	colors: Record<string, ColorDefinition>,
	start: ResolvedColor,
	visited: Set<string>,
): ResolvedColor | null {
	let at = start;
	for (;;) {
		if (at.def.type === "alias") {
			const target = resolveAliasTarget(colors, at.def.source);
			if (target.kind !== "color") return null;
			at = { def: target.def, stop: null };
		}
		if (at.def.type !== "explicit") return at;
		const token = colorVariableName(trimCSSWhitespace(at.def.value));
		if (token === null) return at;
		if (visited.has(token)) return null;
		visited.add(token);
		const held = tokenHolds(colors, token);
		if (held === null) return null;
		at = held;
	}
}

/** The color an entry ultimately holds ({@link follow}). */
function resolveColorValue(
	colors: Record<string, ColorDefinition>,
	entry: ColorDefinition,
): ResolvedColor | null {
	return follow(colors, { def: entry, stop: null }, new Set());
}

/**
 * The color `--color-<token>` ultimately holds: its entry, a pole or a stop
 * ({@link follow}). What a reader of the variable measures: the contrast check,
 * and the value tokens.json writes for it.
 */
export function resolveColorToken(
	colors: Record<string, ColorDefinition>,
	token: string,
): ResolvedColor | null {
	const held = tokenHolds(colors, token);
	return held === null ? null : follow(colors, held, new Set([token]));
}

/**
 * The color a palette name ultimately holds, for a reader that asks by a
 * palette name and a stop — the editor's swatch. The palette comes first: its
 * own entry of that name, whatever it is, and only then what
 * {@link colorNamed} says the name means — a special color, a pole, a CSS
 * color. A palette entry that shadows a special color (`@color { white: … }`)
 * writes the `--color-white-<stop>` variables a stop class reads, so asked for
 * a stop it is the entry that answers, though the bare class `bg-white` stays
 * the special color.
 */
export function resolveColorName(
	colors: Record<string, ColorDefinition>,
	name: string,
): ResolvedColor | null {
	const entry = Object.hasOwn(colors, name) ? colors[name] : colorNamed(colors, name)?.def;
	return entry === undefined ? null : resolveColorValue(colors, entry);
}
