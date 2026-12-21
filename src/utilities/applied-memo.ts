/**
 * A stylesheet's `@apply` classes resolved once per theme: what each class's
 * utility resolved to, and what resolving it reported, kept per theme object
 * and replayed into the caller's report on every hit. A class that recurs
 * across `@apply` rules (flex, px-4, …) then resolves once, and every
 * occurrence still says what it raised; the report it is said into dedupes.
 *
 * Everything a resolution reads is constant per theme (the theme-keyed memo
 * contract, memo.ts), so the resolutions die with the theme object, and a
 * rebuild that keeps the theme keeps them. Bounded, because an
 * applied class is one class: its key space is unbounded, its steady state the
 * classes the project's stylesheets apply.
 */

import type { AppliedUtilities } from "../cascade/apply.js";
import type { Diagnostic } from "../diagnostics.js";
import { perThemeCache } from "../memo.js";
import { collect, type Report, replay } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { appliedUtilities } from "./applied.js";
import { resolveUtility } from "./index.js";
import type { UtilityResult } from "./result.js";

/** One class's utility as resolved, and what resolving it reported. */
interface Resolution {
	readonly result: UtilityResult | null;
	readonly diagnostics: readonly Diagnostic[];
}

/**
 * How many applied classes are kept resolved per theme: well above the classes
 * a project's stylesheets apply, so only pathological input reaches it.
 */
const APPLIED_MEMO_CAP = 50_000;

/** Each theme's `@apply` resolutions, each class's kept once per theme. */
const resolutionsOf = perThemeCache<ResolvedTheme, string, Resolution>(APPLIED_MEMO_CAP);

/**
 * The utility layer as an applied class list reads it ({@link appliedUtilities})
 * for a theme and a report: each class resolved against that theme once, and
 * what that reported replayed into the report on every call. A custom utility's
 * `@apply` body is expanded — and its cycles reported — inside the resolution.
 *
 * One memo serves every reader. The compile reads an entry's `@apply` classes
 * (compile/stylesheet-apply.ts) and the PostCSS pass then expands them
 * (integrations/postcss/apply.ts): both ask here, so a class is resolved once
 * per theme however many passes read it.
 */
export function appliedUtilitiesFor(theme: ResolvedTheme, report: Report): AppliedUtilities {
	const resolutions = resolutionsOf(theme);
	return appliedUtilities((parsed) => {
		const { result, diagnostics } = resolutions.getOrCreate(parsed.raw, () => {
			const heard = collect();
			return { result: resolveUtility(parsed, theme, heard), diagnostics: heard.found };
		});
		replay(diagnostics, report);
		return result;
	});
}
