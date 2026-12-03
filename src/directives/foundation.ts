/**
 * The directive layer's shared shapes: a directive as the tokenizer reads it,
 * and a registry row as every reader of one sees it.
 *
 * Types only, so importing them costs nothing and a row module need not import
 * the registry that imports it. The names are names.ts's, the reporting and the
 * name check report.ts's, the entry grammar entries/scan.ts's, and the resolved
 * theme's shapes theme/resolved-theme.ts's.
 */

import type { Place } from "../css/comments.js";
import type { Span } from "../css/top-level.js";
import type { Diagnostic } from "../diagnostics.js";
import type { Report } from "../report.js";
import type { WritableTheme } from "../theme/resolved-theme.js";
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
 * What a row's `resolve` is handed: the theme it writes, and the directive as
 * the resolver settled it — its prelude, whether it states a body, and that
 * body read once by the row's own grammar. A row reads nothing of the
 * directive besides, so every row's body is read the one way.
 */
export interface ResolveContext {
	readonly theme: ThemeDraft;
	/**
	 * The prelude the row or variant reads (`@rounded squircle`, a `@utility`
	 * name), or undefined where none is written or the resolver refused it as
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
	 * The body of a row that reads it as text ({@link DirectiveSpec.body}
	 * `"raw"`): its comments stripped, and where each offset of it stands in the
	 * stylesheet. Null for every other row.
	 */
	readonly raw: { readonly text: string; readonly place: Place } | null;
	/**
	 * The names the body removes (`name: initial`), in order. Empty for a body
	 * that takes none: the resolver has already reported each one there.
	 */
	readonly removals: readonly Removal[];
	/** Where the row reports, naming the directive; its warnings are the theme's. */
	readonly report: BodyReport;
}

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

/** How the resolver reads a body as entries. */
export interface BodySpec {
	/** How the body's entries end — whether a line break ends one. */
	readonly grammar: EntryGrammar;
	/**
	 * Whether the body takes `name: initial` removals. A removal in a body that
	 * takes none is reported by the resolver, once, before the row reads the rest.
	 */
	readonly removals: boolean;
	/** The colon-less blocks it lifts out as utilities, or null for a body that holds none. */
	readonly utilityBlocks: UtilityBlocks | null;
	/**
	 * The most entries the body holds, bounding what an adversarial one costs,
	 * and what is said of one past them: the resolver reads that many, in order,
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

/**
 * A body the directive does not take, and what the resolver makes of a
 * directive that states one: `@source "…" { … }`, `@preflight off { … }`.
 * `body`: the body is dropped and the directive applies without it.
 * `directive`: nothing of it applies.
 */
export interface BodyRefused {
	readonly refused: true;
	readonly drops: "body" | "directive";
	/** What is said, of the body as written, its comments gone. */
	readonly say: (body: string) => Diagnostic;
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
	/** How the resolver reads the body ({@link DirectiveBodyRead}). */
	readonly body: DirectiveBodyRead;
	readonly keys: BodyKeys;
	readonly resolve: Resolve;
}

/**
 * How the resolver reads a directive's body: as entries, by a grammar
 * ({@link BodySpec}); as text the row reads itself (`"raw"`: a `@utility`'s
 * CSS, a `@custom`'s block), handed over as {@link ResolveContext.raw}; or
 * not at all, the directive taking none ({@link BodyRefused}).
 */
export type DirectiveBodyRead = BodySpec | "raw" | BodyRefused;

/** Whether `body` is read as entries. */
export function isEntriesBody(body: DirectiveBodyRead): body is BodySpec {
	return typeof body === "object" && !("refused" in body);
}

/**
 * What the at-rule's prelude is to the directive: the keywords that name a
 * body of another grammar, and what any other prelude is.
 */
export interface PreludeSpec {
	/**
	 * The keywords that name a {@link DirectiveVariant}, written in lower case
	 * and matched as CSS matches a keyword, in any case (`keyword()`):
	 * `@color DARK` is `@color dark`. Looked up among its own keys only, so
	 * `@color constructor` names none.
	 */
	readonly keywords?: Readonly<Record<string, DirectiveVariant>>;
	/**
	 * Any other prelude. `read`: the directive's own, which `resolve` reads —
	 * `@rounded squircle`, a `@custom` name. A {@link DirectiveVariant}: the
	 * name of what that body defines, which the variant reads as its prelude —
	 * `@utility card { … }` is one utility's CSS where `@utility { … }` is a
	 * group of blocks, and `@fluid compact { … }` a range of its own where
	 * `@fluid { … }` is the global one. `refuse`: nothing, so one that is
	 * written is reported (RI-1034, naming the keywords there are) and the body
	 * applies. A function: refused as `refuse` refuses, with the directive's
	 * own sentence (`@preflight`'s RI-1054).
	 */
	readonly otherwise: "read" | DirectiveVariant | "refuse" | ((written: string) => Diagnostic);
}

/** What a directive is, to every reader of it. */
export interface DirectiveSpec {
	/** How the resolver reads the body ({@link DirectiveBodyRead}). */
	readonly body: DirectiveBodyRead;
	/** What the body's keys name, which the name check holds them to. */
	readonly keys: BodyKeys;
	/** What the at-rule's prelude is to the directive; see {@link PreludeSpec}. */
	readonly prelude: PreludeSpec;
	/** The classes its names make, or null for a body whose names make none the check probes. */
	readonly classes: DirectiveClasses | null;
	readonly resolve: Resolve;
	readonly finish?: Finish;
}
