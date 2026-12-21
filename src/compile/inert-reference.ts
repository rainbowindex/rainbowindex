/**
 * RI-1617, the `@reference` diagnostic an entry's analysis raises. The rest of the
 * feature, and its other codes, are compile/reference.ts's; this is apart from it
 * so the analysis (compile/analyze.ts), a leaf an editor reads, imports no more
 * than the rule takes.
 */

import {
	entryActivationSource,
	hasEntryActivation,
	readReferenceTargets,
} from "../directives/activation.js";
import { referenceSettlesKind } from "../project/stylesheet.js";
import { REFERENCE_DIRECTIVE } from "../directives/names.js";
import { diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";

/**
 * RI-1617: a `@reference` in a stylesheet that is an entry.
 *
 * `@reference` names the theme a stylesheet that only *applies* classes expands
 * against (compile/reference.ts). An entry declares its own, so the at-rule is
 * stripped and nothing is read for it — silently, until this. A project moving
 * over from Tailwind, where `@reference` is how a partial reads the theme, would
 * otherwise get no signal at all.
 *
 * Decided from the text rather than from a caller's flag, because that is the
 * same question the compiler asks of the same string: every surface that reads
 * an entry goes through here, and a CSS module's `@reference` — the shape that
 * is *correct* — must never warn.
 *
 * {@link referenceSettlesKind} is that same rule's other half. A file that
 * applies classes, declares a `@utility` of its own and names its theme with
 * `@reference` — Tailwind's component pattern — is compiled as a referencing
 * stylesheet *because* of the at-rule, so nothing about it was ignored and this
 * says nothing. What is left is the shape the code was written for: a stylesheet
 * that owns a theme and reads another one for reference, which the compiler
 * cannot honour. The message names the at-rule that made it an entry, because
 * "declares a theme of its own" is otherwise a claim the author has to go and
 * verify.
 *
 * Each is reported to `report`, one per `@reference`, in the order they are written.
 */
export function reportInertReferences(css: string, report: Report): void {
	if (!css.includes(`@${REFERENCE_DIRECTIVE}`) || !hasEntryActivation(css)) return;
	if (referenceSettlesKind(css)) return;
	const made = entryActivationSource(css);
	const because =
		made === null ? "declares a theme of its own" : `declares a theme of its own (\`${made}\`)`;
	for (const { target, span } of readReferenceTargets(css)) {
		report.report(
			diagnostic(
				"RI-1617",
				`@${REFERENCE_DIRECTIVE} "${target}" was ignored: this stylesheet ${because}, so it's compiled as an entry and reads no other stylesheet for reference. Delete it. If the directives in "${target}" belong to this theme, @import it instead.`,
				{ span },
			),
		);
	}
}
