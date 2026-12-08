/**
 * A directive, read: its prelude settled against its registry row, and its
 * body read once by what the prelude settles on — as entries (body.ts), as
 * text, or refused. A reading is pure but for what it reports, so the resolver
 * merges one and a host reads one in silence and meets the names the theme
 * holds.
 *
 * What a reading says comes in source order: the body's warnings, then the
 * prelude's refusal.
 */

import { asciiLowercase } from "../chars.js";
import { trimCSSWhitespace } from "../css/whitespace.js";
import { type Place, readDirectiveText } from "../css/comments.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import { proseList } from "../text.js";
import { readDirectiveBody } from "./body.js";
import type {
	DirectiveBody,
	DirectiveBodyRead,
	DirectiveSpec,
	DirectiveVariant,
	ParsedDirective,
	PreludeSpec,
} from "./foundation.js";
import type { DirectiveType } from "./names.js";
import { DIRECTIVES } from "./registry.js";
import type { BodyReport } from "./report.js";
import type { LiftedUtility } from "./utility.js";

/** A directive, read: what reads its body, and the body as that reader takes it. */
export interface DirectiveReading extends DirectiveBody {
	/** What reads the body: the directive's row, or the variant its prelude names. */
	readonly spec: DirectiveSpec | DirectiveVariant;
	/** The utilities its colon-less blocks define, each with the block it was lifted from. */
	readonly utilities: readonly LiftedUtility[];
}

/**
 * RI-1034, for a modifier the row neither reads nor names: `@shadow card { … }`
 * silently merges into the global shadow scale, which is never what the author
 * meant. The body is still applied (warn, don't drop).
 */
function modifierRefused(
	type: DirectiveType,
	written: string,
	keywords: readonly string[],
): Diagnostic {
	const only = proseList(
		keywords.map((word) => `"${word}"`),
		"and",
	);
	return diagnostic(
		"RI-1034",
		keywords.length > 0
			? `Unknown @${type} modifier "${written}". Only ${only} ${keywords.length === 1 ? "is" : "are"} supported. The modifier was ignored and the body was applied as a regular @${type} block.`
			: `@${type} doesn't take a modifier. "${written}" was ignored and the body was applied globally. Remove the modifier.`,
	);
}

/** The body a prelude keyword names, read as CSS reads a keyword, in any case: `@color DARK` is `@color dark`. */
function variantOf(prelude: PreludeSpec, written: string): DirectiveVariant | undefined {
	const { keywords } = prelude;
	const word = asciiLowercase(written);
	return keywords !== undefined && Object.hasOwn(keywords, word) ? keywords[word] : undefined;
}

/** What a directive's prelude settles, before its body is read. */
interface SettledPrelude {
	/** What the body is read by: the row, or the variant a keyword names. */
	readonly spec: DirectiveSpec | DirectiveVariant;
	/** What a warning about the body names it by: `color dark`, or the directive. */
	readonly about: string;
	/** The prelude the row reads: undefined where it takes none such. */
	readonly prelude: string | undefined;
	/** What is said of a prelude the row takes no such prelude as. */
	readonly refused: Diagnostic | null;
}

/**
 * Settle a directive's prelude against its row: a keyword names a variant, and
 * any other prelude is what the row's `otherwise` makes of it — its own, the
 * name the variant that reads it takes (`@utility card`), or refused, with the
 * row's own sentence or RI-1034 naming the keywords there are, and the body
 * applies without it.
 */
function settlePrelude(
	type: DirectiveType,
	row: DirectiveSpec,
	written: string | undefined,
): SettledPrelude {
	const variant = written === undefined ? undefined : variantOf(row.prelude, written);
	if (variant !== undefined) {
		return { spec: variant, about: variant.about, prelude: written, refused: null };
	}
	const { otherwise, keywords = {} } = row.prelude;
	if (written === undefined) return { spec: row, about: type, prelude: written, refused: null };
	switch (otherwise.kind) {
		case "read":
			return { spec: row, about: type, prelude: written, refused: null };
		case "variant":
			return {
				spec: otherwise.variant,
				about: otherwise.variant.about,
				prelude: written,
				refused: null,
			};
		case "refuse":
			return {
				spec: row,
				about: type,
				prelude: undefined,
				refused: otherwise.say?.(written) ?? modifierRefused(type, written, Object.keys(keywords)),
			};
	}
}

/** A body's text, its comments gone, and where each offset of it stands in the stylesheet. */
type BodyText = { readonly text: string; readonly place: Place };

/** A body, read: the parts of a {@link DirectiveReading} the body settles. */
type ReadBody = Pick<DirectiveReading, "stated" | "entries" | "removals" | "utilities" | "raw">;

/** The body of a directive that states none, or one whose body was dropped. */
const NO_BODY: ReadBody = { stated: false, entries: [], removals: [], utilities: [], raw: null };

/**
 * Read a body by what its reader takes: entries by their grammar, text as it
 * stands, or nothing — a body the reader refuses is said of, and dropped, or
 * drops its directive (null).
 */
function readBody(read: DirectiveBodyRead, body: BodyText, report: BodyReport): ReadBody | null {
	const stated = trimCSSWhitespace(body.text);
	switch (read.kind) {
		case "refused":
			if (stated === "") return NO_BODY;
			report.report(read.say(stated));
			return read.drops === "directive" ? null : NO_BODY;
		case "raw":
			return { ...NO_BODY, stated: stated !== "", raw: body };
		case "entries":
			return { ...readDirectiveBody(read, body, report), stated: stated !== "", raw: null };
	}
}

/**
 * Read `directive`: settle its prelude, then read its body by the grammar that
 * settles on, reporting what either finds to `report`. Null for a directive
 * whose body drops it (`@source "…" { … }`), having said so.
 *
 * An empty prelude is none, as the extractor reads one; a directive built by
 * hand may still carry `""`.
 */
export function readDirective(directive: ParsedDirective, report: Report): DirectiveReading | null {
	const { spec, about, prelude, refused } = settlePrelude(
		directive.type,
		DIRECTIVES[directive.type],
		directive.modifier || undefined,
	);
	const body: BodyReport = {
		directive: about,
		keys: spec.keys,
		report: (found) => report.report(found),
	};
	const read = readBody(
		spec.body,
		readDirectiveText(directive.body, directive.bodyStart ?? 0),
		body,
	);
	if (read === null) return null;
	if (refused !== null) body.report(refused);
	return { spec, prelude, report: body, ...read };
}
