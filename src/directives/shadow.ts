/**
 * `@shadow`'s finish: a value that is only another token's class name,
 * `alias: shadow-md`, read as the token it names once every `@shadow` has
 * merged, so a token defined in a later block still resolves.
 */

import { CSS_NAME_CLASS } from "../css/names.js";
import { diagnostic } from "../diagnostics.js";
import { chainEnd } from "../theme/chains.js";
import type { WritableTheme } from "../theme/resolved-theme.js";
import { checkAliases } from "./aliases.js";
import type { ReportAbout } from "./foundation.js";

/**
 * A @shadow value that is only another token's class name, e.g. `alias:
 * shadow-md`. The name is any `@shadow` key ({@link CSS_NAME_CLASS}), so
 * `alias: shadow-café` names the `café` shadow as `shadow-md` names `md`.
 */
const SHADOW_ALIAS_RE = new RegExp(`^shadow-(${CSS_NAME_CLASS}+)$`, "u");

/**
 * Rewrite `alias: shadow-md` into `var(--shadow-md)` once every @shadow
 * directive has merged, so a token defined in a later block still resolves.
 * The token layer walks these var() references and emits the referenced token
 * alongside the alias.
 */
export function finishShadowAliases(
	theme: Pick<WritableTheme, "shadows">,
	report: ReportAbout,
): void {
	// Collected before anything is rewritten: the rewrite below replaces a value
	// with `var(…)`, which no longer matches the alias pattern, so a chain has to
	// be walked over the values as written.
	const aliases = new Map<string, string>();
	for (const [name, value] of Object.entries(theme.shadows)) {
		const match = SHADOW_ALIAS_RE.exec(value);
		if (match) aliases.set(name, match[1]);
	}
	const resolved = checkAliases(
		aliases,
		{
			defined: (target) => Object.hasOwn(theme.shadows, target),
			// A cycle emits var() references that point at each other, which CSS
			// calls guaranteed-invalid: the shadow would resolve to nothing at all,
			// with no hint as to why.
			circular: (name) => chainEnd(name, (at) => aliases.get(at)) === null,
			missing: (name, target) =>
				diagnostic(
					"RI-1123",
					`@shadow alias "${name}: shadow-${target}" names "${target}", which isn't defined. Define the token, or write the value out.`,
				),
			cycle: (name, target) =>
				diagnostic(
					"RI-1125",
					`@shadow alias "${name}: shadow-${target}" is part of a circular alias chain. Break the cycle.`,
				),
		},
		(name, found) => report("shadow", name, found),
	);
	theme.shadows = {
		...theme.shadows,
		...Object.fromEntries([...resolved].map(([name, target]) => [name, `var(--shadow-${target})`])),
	};
}
