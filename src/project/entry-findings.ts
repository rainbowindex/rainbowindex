/**
 * What the entry lookup found besides the entry, as the diagnostics a surface
 * says, and which of them are about which file: RI-1620, RI-1404, RI-1619.
 * {@link findingsOf} is the one place their order is stated. IO-free.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { UnreadableCandidate } from "./entry-sheets.js";
import type { UnreadImport } from "./imports.js";
import { unreadImportFix } from "./unread-import.js";

/**
 * A guess on a candidate path — its claim an `@import` nothing could open —
 * that the walk overturned with a stylesheet showing a theme. The walk's answer
 * is the better one and is kept, and a pipeline that takes it reports
 * {@link passedOverDiagnostic} among its findings, once
 * (docs/cli.md#css-input-auto-detection).
 */
export interface PassedOverCandidate {
	/** The candidate the lookup would have answered with, had the walk found nothing. */
	readonly candidate: string;
	/** Its `@import`s that could not be opened, as written, each with the aliases that matched it. */
	readonly unreadImports: readonly UnreadImport[];
	/** The stylesheet the walk settled on, which is the entry. */
	readonly entry: string;
}

/** RI-1620 for a {@link PassedOverCandidate}, with RI-1041's fix ({@link unreadImportFix}). */
export function passedOverDiagnostic({
	candidate,
	unreadImports,
	entry,
}: PassedOverCandidate): Diagnostic {
	const imports = unreadImports.map(({ specifier }) => `"${specifier}"`).join(", ");
	const fixes = new Set(
		unreadImports.map(({ specifier, aliases }) => unreadImportFix(specifier, aliases)),
	);
	return diagnostic(
		"RI-1620",
		`"${candidate}" was passed over as the CSS entry: its @import ${imports} couldn't be read, and "${entry}", found by walking the project, is the entry instead. Nothing "${candidate}" holds itself is in what's built from that entry. If "${candidate}" is your entry, ${[...fixes].join("; and ")}.`,
	);
}

/**
 * One thing the lookup found, and what it is about: the passed-over candidate
 * (RI-1620, said on that file), or the project (said on the entry).
 */
export interface LookupFinding {
	readonly about: "candidate" | "project";
	readonly diagnostic: Diagnostic;
}

/** What the findings are read from: the lookup's answer, read whole. */
export interface LookupSubjects {
	/** The entry's path, or `null` with none. */
	readonly entry: string | null;
	readonly passedOver: PassedOverCandidate | null;
	readonly unreadable: readonly UnreadableCandidate[];
	readonly secondEntries: readonly string[];
}

/**
 * Everything the lookup found besides the entry, in the order every surface
 * says it: RI-1620 for the candidate the walk passed over, RI-1404 per
 * candidate it could not read, then RI-1619 for a second entry, which the
 * lookup reads in development only.
 *
 * Each surface says them ahead of what it builds from the entry, on its own
 * channel and not through the entry's sink, since none of them is about the
 * entry's text and no `ri-disable` in it reaches them.
 */
export function findingsOf({
	entry,
	passedOver,
	unreadable,
	secondEntries,
}: LookupSubjects): LookupFinding[] {
	const found: LookupFinding[] = [];
	if (passedOver !== null) {
		found.push({ about: "candidate", diagnostic: passedOverDiagnostic(passedOver) });
	}
	for (const { path, message } of unreadable) {
		found.push({
			about: "project",
			diagnostic: diagnostic("RI-1404", `Couldn't read candidate CSS file "${path}": ${message}`),
		});
	}
	if (entry !== null && secondEntries.length > 0) {
		found.push({ about: "project", diagnostic: secondEntryDiagnostic(entry, secondEntries) });
	}
	return found;
}

/** RI-1619: `entry` is the project's entry, and `others` would be entries too. */
function secondEntryDiagnostic(entry: string, others: readonly string[]): Diagnostic {
	const one = others.length === 1;
	return diagnostic(
		"RI-1619",
		`This project has more than one CSS entry: "${entry}" is the one every command, lint rule and compile uses, and ${others.map((path) => `"${path}"`).join(", ")} ${one ? "is" : "are"} not, so a class only ${one ? "that one" : "one of those"} declares compiles to nothing. A project has one entry: @import the others from it, or delete them.`,
	);
}

/**
 * What the lookup found, as the diagnostics a surface says: every one, or —
 * for a surface that reports file by file, a PostCSS pass — those about `file`:
 * RI-1620 when `file` is the passed-over candidate, the findings about the
 * project when it is the entry.
 */
export function findingsAbout(
	lookup: {
		readonly found: readonly LookupFinding[];
		readonly passedOver: PassedOverCandidate | null;
		readonly entry: { readonly path: string } | null;
	},
	file?: string,
): Diagnostic[] {
	const said = (finding: LookupFinding): boolean =>
		file === undefined ||
		(finding.about === "candidate"
			? file === lookup.passedOver?.candidate
			: file === lookup.entry?.path);
	return lookup.found.filter(said).map((finding) => finding.diagnostic);
}
