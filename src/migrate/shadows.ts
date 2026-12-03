/**
 * Tailwind's `--inset-shadow-*`, `--drop-shadow-*` and `--text-shadow-*` →
 * `@utility` blocks.
 *
 * Those three families read no theme namespace here, so no directive entry can
 * name a size of theirs: a size is a utility of its own. Its body is what the
 * engine emits for the same value written as the family's arbitrary utility —
 * `drop-shadow-[0_0_8px_red]` for `--drop-shadow-glow: 0 0 8px red` — so the
 * colour slot and the composed filter or shadow chain are the engine's own and
 * cannot drift from it (oracle.ts). The migrator writes a project's sizes this
 * way, and the preset generator (scripts/generate-preset.mjs) Tailwind's.
 */

import type { Declaration as CSSDeclaration } from "../css/rule-body.js";
import { SHADOW_FAMILIES, type ShadowFamily } from "./model.js";
import { arbitraryUtilityBody } from "./oracle.js";

/** A Tailwind theme key in one of {@link SHADOW_FAMILIES}: the family, and the utility it names. */
export interface ShadowKey {
	readonly family: ShadowFamily;
	/** `drop-shadow-glow` for `--drop-shadow-glow`, and the family's bare form for `--drop-shadow`. */
	readonly utility: string;
}

/** The family and utility a `--<family>-<size>` key names, or null for a key in no shadow family. */
export function shadowKey(key: string): ShadowKey | null {
	for (const family of SHADOW_FAMILIES) {
		if (key === `--${family}`) return { family, utility: family };
		if (key.startsWith(`--${family}-`)) return { family, utility: key.slice(2) };
	}
	return null;
}

/**
 * The body of `family`'s utility for `value`: the engine's declarations for
 * the value as the family's arbitrary twin, in emission order. Null when the
 * value holds a bracket, which would end the class's own early, or the engine
 * emits nothing for it: a value the family does not read as a shadow.
 *
 * `value` is a declaration value as the compiler reads one, its whitespace
 * collapsed to single spaces (css/rule-body.ts), and without `!important`.
 */
export function shadowDeclarations(
	family: ShadowFamily,
	value: string,
): readonly CSSDeclaration[] | null {
	return /[[\]]/.test(value) ? null : arbitraryUtilityBody(family, value);
}
