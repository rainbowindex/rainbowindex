/**
 * The classes an entry's own `@apply` names, as the compile reads them: each
 * statement checked as cascade/apply.ts checks one, and the classes it reads
 * compiled with the rest. Beside the PostCSS pass's `@apply` expansion
 * (integrations/postcss/apply.ts) and a custom utility's body
 * (cascade/custom-body.ts), the third reader of a stylesheet's `@apply`.
 */

import { resolveAppliedClasses } from "../cascade/apply.js";
import { applyClassLists } from "../directives/apply-statement.js";
import type { Report } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { appliedUtilities } from "../utilities/applied.js";
import { resolveUtility } from "../utilities/index.js";
import { parseUtility } from "../utilities/parser.js";

/**
 * The classes a stylesheet's own `@apply` names that the compile reads.
 *
 * The PostCSS plugin expands `@apply` after the generated CSS is assembled, so
 * every token those classes read must already be in the token layer: they are
 * compiled with the rest. Read from the user's CSS with the RI directives
 * stripped, not from the entry as authored: an `@apply` inside a directive body
 * — a `@utility`'s — is expanded by that directive (resolveCustomUtility), and
 * is not a class the project uses.
 *
 * A compile that does not go through the PostCSS pass — `compileProject`, an
 * editor render — gets the same answer for one `@apply` here. The analysis's
 * warning sink dedupes the identical text, so one typo stays one warning however
 * many surfaces, or statements, name it.
 *
 * A class whose variant does not resolve emits nothing and reads no token, so it
 * is not compiled: compiling it would report it a second time, in the words of
 * a class in markup. The caller still compiles it when the markup names it too.
 */
export function appliedClassNames(
	css: string,
	theme: ResolvedTheme,
	report: Report,
	label: string | undefined,
): string[] {
	const utilities = appliedUtilities((parsed) => resolveUtility(parsed, theme, report));
	const names: string[] = [];
	for (const statement of applyClassLists(css, report, label)) {
		const classes = statement.map((className) => parseUtility(className));
		const { failed } = resolveAppliedClasses(classes, theme, utilities, null, report);
		const unread = new Set(
			failed.filter(({ why }) => why.reason === "unknown-variant").map(({ parsed }) => parsed),
		);
		for (const parsed of classes) if (!unread.has(parsed)) names.push(parsed.raw);
	}
	return names;
}
