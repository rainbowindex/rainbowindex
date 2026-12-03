/**
 * Which color a token ultimately paints: its entry followed through every alias
 * and every `var(--color-…)` reference to the definition at the end. The APCA
 * check (theme/contrast.ts) and the editor's swatches (theme/swatch.ts) both
 * read a token here, so a warning and a swatch are handed one color for it.
 */

import { trimCSSWhitespace } from "../chars.js";
import {
	type ColorDefinition,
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
 * stop or pole {@link colorToken} says writes that variable. An entry that
 * writes no variable of that name, a whole ramp or a keyword, is still what the
 * name means when nothing else answers it. Null for a name nothing answers.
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
export function resolveColorValue(
	colors: Record<string, ColorDefinition>,
	entry: ColorDefinition,
): ResolvedColor | null {
	return follow(colors, { def: entry, stop: null }, new Set());
}

/** The color a whole token name ultimately holds: its entry, a pole or a stop ({@link follow}). */
export function resolveColorToken(
	colors: Record<string, ColorDefinition>,
	token: string,
): ResolvedColor | null {
	const held = tokenHolds(colors, token);
	return held === null ? null : follow(colors, held, new Set([token]));
}
