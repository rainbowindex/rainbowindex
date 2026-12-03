/**
 * A directive's body, read once by its row's grammar before the row sees it:
 * the one place a body is scanned, its utility blocks lifted out, its removals
 * taken out and its keys normalized, so every row reads entries in the one
 * shape. The resolver reads every entries body through it (resolver.ts).
 */

import type { Place } from "../css/comments.js";
import type { CustomUtility } from "../theme/resolved-theme.js";
import { scaleKeyOf } from "../theme/scales.js";
import { removalRefused } from "./entries/policy.js";
import { type BodyEntry, scanEntries } from "./entries/scan.js";
import type { BodySpec, Removal } from "./foundation.js";
import type { BodyReport } from "./report.js";
import { extractUtilityBlocks } from "./utility.js";

/** A directive's body as its row reads it. */
export interface DirectiveBody {
	/** The entries the row reads, in source order: no utility block, no removal. */
	readonly entries: BodyEntry[];
	/** The names the body removes (`name: initial`), in order, where the row takes removals. */
	readonly removals: Removal[];
	/** The utilities its colon-less blocks define, where the row's names feed one class family. */
	readonly utilities: CustomUtility[];
}

/**
 * Read a directive's body by `spec`'s grammar: its comments stripped (`read`,
 * the body's text and where each offset of it stands), its entries scanned,
 * its utility blocks lifted out, and its removals taken out, each one reported
 * where the body takes none — then held to the body's `cap`. A body that is
 * not entries is handed to its row as text, read by nothing here.
 */
export function readDirectiveBody(
	spec: BodySpec,
	{ text, place }: { readonly text: string; readonly place: Place },
	report: BodyReport,
): DirectiveBody {
	if (text === "") return { entries: [], removals: [], utilities: [] };
	const scanned = scanEntries(text, spec.grammar, place);
	// Utility blocks come out before the directive's own reader runs, so each
	// grammar still sees only the entries it understands.
	const { kept: entries, utilities } =
		spec.utilityBlocks === null
			? { kept: [...scanned], utilities: [] }
			: extractUtilityBlocks(scanned, spec.utilityBlocks, report);
	// A removal is the resolver's to take out: a row that takes them merges them,
	// and one that takes none never sees one.
	const removals: Removal[] = [];
	const kept: BodyEntry[] = [];
	for (const entry of entries) {
		if (entry.kind !== "removal") kept.push(withThemeKey(entry));
		else if (spec.removals) removals.push({ key: scaleKeyOf(entry.key), written: entry.key });
		else report.report(removalRefused(report.directive, entry.key));
	}
	const { cap } = spec;
	if (cap !== undefined && kept.length > cap.entries) {
		report.report(cap.refused());
		kept.length = cap.entries;
	}
	return { entries: kept, removals, utilities };
}

/**
 * `entry` with its key as the theme holds it: `--DEFAULT`, the spelling every
 * formatter keeps, is the bare key `DEFAULT` (theme/scales.ts). The one place a
 * body's keys are normalized, before any row reads them, so the key rules
 * (RI-1038), `@rounded`'s `--` options, the merge and its removals all meet
 * the bare key in one spelling.
 */
function withThemeKey(entry: BodyEntry): BodyEntry {
	switch (entry.kind) {
		case "block": {
			const name = scaleKeyOf(entry.name);
			return name === entry.name ? entry : { ...entry, name };
		}
		case "declaration":
		case "blocked":
		case "unclosed": {
			const key = scaleKeyOf(entry.key);
			return key === entry.key ? entry : { ...entry, key };
		}
		default:
			return entry;
	}
}
