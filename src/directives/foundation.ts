/**
 * The directive layer's shared shapes: a directive as the tokenizer reads it,
 * a directive's body as its row reads it, and a registry row as every reader
 * of one sees it.
 *
 * Shapes, and the one guard on them ({@link isEntriesBody}), so a row module
 * need not import the registry that imports it. The draft theme
 * ({@link ThemeDraft}) is the one shape a feature shapes: a `@color` value is
 * read in two phases, so the theme holds a value still to be written while the
 * directives merge.
 */

import type { Place } from "../css/comments.js";
import type { Diagnostic, Span } from "../diagnostics.js";
import type { Report } from "../report.js";
import type { ResolvedTheme, WritableTheme } from "../theme/resolved-theme.js";
import type { FLAT_SCALES, FlatScaleDirective } from "../theme/scales.js";
import type { DraftColor } from "./color-entry-value.js";
import type { BodyEntry, EntryGrammar } from "./entries/scan.js";
import type { DirectiveType } from "./names.js";
import type { BodyKeys, BodyReport } from "./report.js";

export interface ParsedDirective {
	type: DirectiveType;
	body: string;
	modifier?: string;
	/**
	 * `[start, end)` of the at-rule in the text it was extracted from. A
	 * directive built by hand carries none, and a warning filed under one then
	 * points nowhere.
	 */
	span?: Span;
	/** Where {@link body} starts in that text. A directive built by hand: 0, its own text. */
	bodyStart?: number;
}

/** A directive `extractDirectives` found: from its `@` to just past its `;` or closing `}`. */
export interface ExtractedDirective extends ParsedDirective {
	span: Span;
	bodyStart: number;
}

/** A name a directive declared: the directive, and the entry that declared it. */
export interface DeclaredName {
	readonly directive: ParsedDirective;
	/** Null for a name no entry of the body states: a `@utility` at-rule's. */
	readonly at: Span | null;
}

/**
 * How a check that runs after every directive has merged reports: the warning,
 * and the name it is about in the directive type that declares that name. The
 * resolver files it under the directive that declared the name last — the one
 * whose definition the merge kept — so a `ri-disable-next-line` above that
 * directive, or inside its body, reaches it like any other of its warnings.
 */
export type ReportAbout = (type: DirectiveType, name: string, found: Diagnostic) => void;

/**
 * The theme while the directives merge into it: the finished theme's shape,
 * but for a `@color` value that may still be read and not yet written
 * (color-entry-value.ts' `PendingColor`) until `@color`'s finish writes it.
 */
export type ThemeDraft = Omit<WritableTheme, "colors"> & { colors: Record<string, DraftColor> };

/**
 * A theme record a directive's names merge into — `ThemeDraft[F]` is a
 * `Record<string, …>` — which is also the record RI-1124 asks about a name.
 */
export type NamedRecord =
	| "colors"
	| "text"
	| "radii"
	| "weights"
	| "animations"
	| (typeof FLAT_SCALES)[FlatScaleDirective]["field"];

/**
 * A directive's body as its row reads it: the prelude the reading settled, and
 * the body read once by the row's own grammar (reading.ts). A row reads
 * nothing of the directive besides, so every row's body is read the one way.
 */
export interface DirectiveBody {
	/**
	 * The prelude the row or variant reads (`@rounded squircle`, a `@utility`
	 * name), or undefined where none is written or the reading refused it as
	 * no prelude of the directive's.
	 */
	readonly prelude: string | undefined;
	/** Whether the directive states a body: one with more than comments and whitespace in it. */
	readonly stated: boolean;
	/**
	 * The body's entries in source order, comments stripped, utility blocks
	 * lifted out and removals taken out. Empty for a body that is not entries
	 * (a named `@utility`, `@custom`), which is read as {@link raw}.
	 */
	readonly entries: readonly BodyEntry[];
	/**
	 * The body of a row that reads it as text ({@link RawBody}): its comments
	 * stripped, and where each offset of it stands in the stylesheet. Null for
	 * every other row.
	 */
	readonly raw: { readonly text: string; readonly place: Place } | null;
	/**
	 * The names the body removes (`name: initial`), in order. Empty for a body
	 * that takes none: the reading has already reported each one there.
	 */
	readonly removals: readonly Removal[];
	/** Where the row reports, naming the body; its warnings are the theme's. */
	readonly report: BodyReport;
}

/** What a row's `resolve` is handed: the theme it merges into, and the directive's body. */
export interface ResolveContext extends DirectiveBody {
	readonly theme: ThemeDraft;
}

/**
 * What a scale's names are. Tokens of a class family: a colon-less `name { … }`
 * in the body defines a utility in the family, and RI-1124 asks it whether an
 * entry takes over a built-in class. Or variants (`@breakpoint`), which belong
 * to no family.
 */
export type ScaleNames =
	| { readonly keys: "tokens"; readonly family: string }
	| { readonly keys: "variants"; readonly family: null };

/** One scale, as its row reads it: a flat body of names, merged into one theme record. */
export type ScaleRow<F extends NamedRecord> = ScaleNames & {
	/** The theme record the body's entries merge into. */
	readonly field: F;
	/** The overrides the body declares. */
	readonly read: (context: ResolveContext) => ResolvedTheme[F];
};

/** One `name: initial` removal: the key as the theme holds it, and as the body wrote it. */
export interface Removal {
	readonly key: string;
	readonly written: string;
}

/** Read a directive into the theme. Returns the names it declared. */
export type Resolve = (context: ResolveContext) => readonly string[];

/**
 * What runs once every directive has merged, in the order the directive names
 * are listed (names.ts): the checks and rewrites that read a name any number
 * of directives may have declared — an alias whose source is defined in a
 * later block, a slot redefined in an imported file.
 */
export type Finish = (theme: ThemeDraft, about: ReportAbout) => void;

/**
 * What runs on the finished theme, once every row has finished and the
 * built-ins have been probed: a check that asks the whole theme, as a `@custom`
 * name a built-in variant already answers.
 */
export type Settled = (theme: WritableTheme, about: ReportAbout) => void;

/**
 * Whether a colon-less `name { … }` block in a directive body is the
 * directive's own entry rather than a utility block — `@animate`'s keyframed
 * animations, which share the shape. Reports any near miss itself.
 */
export type ClaimsBlock = (name: string, block: string, report: Report) => boolean;

/**
 * The utility blocks a body holds: the class family they define utilities in,
 * which is null for `@utility`'s own group, where each name stands as written,
 * and the claim that keeps the blocks that are the directive's own entries.
 */
export interface UtilityBlocks {
	readonly prefix: string | null;
	readonly claims: ClaimsBlock | null;
}

/** How a body is read as entries. */
export interface BodySpec {
	readonly kind: "entries";
	/** How the body's entries end — whether a line break ends one. */
	readonly grammar: EntryGrammar;
	/**
	 * Whether the body takes `name: initial` removals. A removal in a body that
	 * takes none is reported by the reading, once, before the row reads the rest.
	 */
	readonly removals: boolean;
	/** The colon-less blocks it lifts out as utilities, or null for a body that holds none. */
	readonly utilityBlocks: UtilityBlocks | null;
	/**
	 * The most entries the body holds, bounding what an adversarial one costs,
	 * and what is said of one past them: the reading keeps that many, in order,
	 * and drops the rest. Left out where nothing bounds the body.
	 */
	readonly cap?: BodyCap;
}

/** The most entries a body holds, and what is said of one past them. */
export interface BodyCap {
	readonly entries: number;
	readonly refused: () => Diagnostic;
}

/**
 * The classes a body's names make: the theme record the names land in, and
 * the class prefix the RI-1124 check probes them through.
 */
export interface DirectiveClasses {
	readonly field: NamedRecord;
	readonly prefix: string;
	/**
	 * Whether the built-in class of `name` reads the variable the entry declares,
	 * so the entry's value flows through it: `bg-paper` is `var(--color-paper)`
	 * whatever `@color { paper: … }` says, and redeclaring a token is how a theme
	 * changes one. Left out where no built-in does.
	 */
	readonly ownToken?: (name: string) => boolean;
}

/** A body the row reads as text itself: a `@utility`'s CSS, a `@custom`'s block. */
export interface RawBody {
	readonly kind: "raw";
}

/**
 * A body the directive does not take, and what the reading makes of a
 * directive that states one: `@source "…" { … }`, `@preflight off { … }`.
 * `body`: the body is dropped and the directive applies without it.
 * `directive`: nothing of it applies.
 */
export interface BodyRefused {
	readonly kind: "refused";
	readonly drops: "body" | "directive";
	/** What is said, of the body as written, its comments gone. */
	readonly say: (body: string) => Diagnostic;
}

/**
 * The one thing a prelude names, where it names what the body defines: a
 * utility (`@utility card`) or a variant (`@custom hocus (…)`), and the name
 * the theme holds it by — null for a prelude whose name the theme refuses.
 * The row's `resolve` names it by the same rule.
 */
export interface PreludeName {
	readonly kind: "utility" | "variant";
	readonly nameOf: (prelude: string) => string | null;
}

/**
 * A body a prelude reads as another grammar: `@color dark { … }` is options
 * where `@color { … }` names tokens, `@fluid text { … }` the text family's
 * range where `@fluid { … }` is the global one, and `@utility card { … }` one
 * utility's CSS where `@utility { … }` is a group of blocks.
 */
export interface DirectiveVariant {
	/** What a warning names the body by: `color dark`. */
	readonly about: string;
	/** How the body is read ({@link DirectiveBodyRead}). */
	readonly body: DirectiveBodyRead;
	readonly keys: BodyKeys;
	/** What the prelude names, where it names what the body defines. */
	readonly preludeName?: PreludeName;
	readonly resolve: Resolve;
}

/**
 * How a directive's body is read: as entries, by a grammar ({@link BodySpec});
 * as text the row reads itself ({@link RawBody}), handed over as
 * {@link DirectiveBody.raw}; or not at all, the directive taking none
 * ({@link BodyRefused}).
 */
export type DirectiveBodyRead = BodySpec | RawBody | BodyRefused;

/** Whether `body` is read as entries. */
export function isEntriesBody(body: DirectiveBodyRead): body is BodySpec {
	return body.kind === "entries";
}

/**
 * What a prelude that names no {@link DirectiveVariant} is. `read`: the
 * directive's own, which `resolve` reads — `@rounded squircle`, a `@custom`
 * name. `variant`: the name of what that body defines, which the variant reads
 * as its prelude — `@utility card { … }` is one utility's CSS where
 * `@utility { … }` is a group of blocks, and `@fluid compact { … }` a range of
 * its own where `@fluid { … }` is the global one. `refuse`: nothing, so one
 * that is written is reported — with the directive's own sentence (`say`,
 * `@preflight`'s RI-1054), or RI-1034 naming the keywords there are — and the
 * body applies without it.
 */
export type PreludeOtherwise =
	| { readonly kind: "read" }
	| { readonly kind: "variant"; readonly variant: DirectiveVariant }
	| { readonly kind: "refuse"; readonly say?: (written: string) => Diagnostic };

/**
 * What the at-rule's prelude is to the directive: the keywords that name a
 * body of another grammar, and what any other prelude is.
 */
export interface PreludeSpec {
	/**
	 * The keywords that name a {@link DirectiveVariant}, written in lower case
	 * and matched as CSS matches a keyword, in any case (`asciiLowercase()`):
	 * `@color DARK` is `@color dark`. Looked up among its own keys only, so
	 * `@color constructor` names none.
	 */
	readonly keywords?: Readonly<Record<string, DirectiveVariant>>;
	/** Any other prelude ({@link PreludeOtherwise}). */
	readonly otherwise: PreludeOtherwise;
}

/** What a directive is, to every reader of it. */
export interface DirectiveSpec {
	/** How the body is read ({@link DirectiveBodyRead}). */
	readonly body: DirectiveBodyRead;
	/** What the body's keys name, which the name check holds them to. */
	readonly keys: BodyKeys;
	/** What the at-rule's prelude is to the directive; see {@link PreludeSpec}. */
	readonly prelude: PreludeSpec;
	/** The classes its names make, or null for a body whose names make none the check probes. */
	readonly classes: DirectiveClasses | null;
	/**
	 * The theme record its names merge into: every scale's, `@animate`'s and
	 * `@color`'s. Absent for a body that appends, settles or is read whole.
	 */
	readonly record?: NamedRecord;
	/** What the prelude names, where it names what the body defines. */
	readonly preludeName?: PreludeName;
	readonly resolve: Resolve;
	readonly finish?: Finish;
	readonly settled?: Settled;
}
