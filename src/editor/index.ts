/**
 * `rainbowindex/editor` — the IO-free toolkit editor integrations build on.
 * The surface itself; `src/entries/editor.ts` only re-exports it.
 *
 * Everything exported here is pure computation: strings in, structures out.
 * No filesystem, no network, and no module state a caller can observe — the
 * entry behaves in browser-based editor hosts (vscode.dev) exactly as it does in
 * Node. The one kind of module state in its graph is a memo keyed weakly on a
 * theme object (the compile's per-class memo, the variant map, what a session
 * derives from a theme): bounded by the themes a caller still holds, collected
 * with them, and a pure function of its key, so no call can tell another went
 * first. What the entry lookup found is handed back as data for the host to
 * show. File access stays with the editor host; this
 * module supplies the semantics: what the scanner extracts (and where), what
 * activates Rainbow Index, and which of a project's stylesheets is its entry.
 *
 * A host works through `createEditorSession`: one session per workspace holds
 * the analysis, the inspector, the enumeration, the merge analysis, the
 * swatches, the sort and the render, and invalidates them together. What is
 * exported beside it is what a host asks of text no session holds, or of a theme
 * it read itself: the scanner, the entry lookup, the Tailwind translation, the
 * preset codec, the diagnostic helpers, and the types every answer is written in.
 *
 * Editor integrations load whatever version the workspace has installed, so
 * the surface is feature-detectable: gate on `editorCapabilities` entries,
 * not on `version`, when deciding what the installed copy supports. What each
 * names is docs/editor-api.md's; a test holds the two to each other.
 */

import type { Report } from "../report.js";
import { VERSION } from "../runtime.js";
import { expandGroups } from "../vocabulary/groups.js";

/** Package version — build-time injected; "0.0.0-dev" when run from source (runtime.ts). */
export const version: string = VERSION;

export type { EditorCapability } from "./capabilities.js";
/** The feature-detection roster, typed. What each entry names is docs/editor-api.md's table. */
export { editorCapabilities } from "./capabilities.js";

// ---------------------------------------------------------------------------
// Presets — a theme, packed small enough to paste
// ---------------------------------------------------------------------------

/**
 * The codec behind `rainbowindex init --preset`.
 *
 * Web APIs only — `CompressionStream`, `btoa` — so the page that builds a theme
 * and the command that installs it run the same encoder. Nothing is uploaded:
 * the token *is* the theme, which is what lets a playground with no server hand
 * someone a running project.
 */
export { decodePreset, encodePreset } from "../project/preset.js";

// ---------------------------------------------------------------------------
// Migration — a Tailwind v4 entry, translated
// ---------------------------------------------------------------------------

export type { ManualStep } from "../migrate/steps.js";
export type { ManualStepKind } from "../migrate/steps.js";
export type { MigrationResult } from "../migrate/tailwind.js";
/**
 * The same translation `rainbowindex migrate tailwind` runs, minus the part
 * that reads and writes files.
 *
 * `src/migrate/tailwind.ts` has no `node:` import in its graph — it takes CSS
 * text and returns CSS text plus a report — so it runs in a browser as is. A
 * playground can offer it, an editor can preview it, and none of them can drift
 * from the CLI, because there is one translator.
 */
export { migrateTailwindCSS } from "../migrate/tailwind.js";

// ---------------------------------------------------------------------------
// Scanner — position-aware class extraction
// ---------------------------------------------------------------------------

export type { AppliedClass, ApplyStatement } from "./apply-statements.js";
/**
 * A stylesheet's `@apply` statements: where each stands, its class list, and
 * every class it applies with the span it is written at — the build's own
 * reading of the statement and of its groups, so a class it lists is a class
 * the build applies, and the removed brace form lists nothing.
 */
export { extractApplyStatements } from "./apply-statements.js";
/**
 * The classes a person wrote, one candidate per place: the scanner's
 * candidates with every one whose span lies inside another's dropped, then
 * only the `attribute`, `helper` and `safelist` origins kept. What the class
 * checks read, and what a host that edits a class — a rename, a removal, a
 * fix — should gate on, so it never acts on a bare identifier or on prose.
 */
export { authoredCandidates } from "../scanner/candidates.js";
export type { SourceExtractionInput, SourceRegion } from "../scanner/class-extraction.js";
export { extractClassCandidates } from "../scanner/class-extraction.js";
/**
 * What the character at an offset of a source file stands in — code, a tag, a
 * literal's text, a comment, or markup and JSX text — as the class scan reads
 * the file: for a host that asks whether the cursor is in a string or in JSX
 * text, without a lexer of its own.
 */
export { sourceRegionAt } from "../scanner/class-extraction.js";

/**
 * `input` with every brace group written out — `hover:{a b}` is `hover:a
 * hover:b` — and each problem the expander finds (RI-1407, RI-1408, RI-1409)
 * reported to `report`, `path` named in it. A class list has no groups, so this
 * is how a host rewrites what RI-1413 reports. The editor entry's form, which a
 * host calls with no Report: an absent one hears nothing.
 */
export function expandVariantGroups(input: string, report?: Report, path?: string): string {
	return expandGroups(input, report, { file: path });
}
export {
	CLASS_HELPER_NAMES,
	CLASS_MAP_HELPER_NAMES,
	VARIANT_HELPER_NAMES,
} from "../scanner/helper-names.js";
export type { CandidateOrigin, ClassCandidate } from "../scanner/sinks.js";
export type { CandidateGroup } from "../scanner/source-span.js";

// ---------------------------------------------------------------------------
// CSS text — where a stylesheet's comments, strings and blocks are
// ---------------------------------------------------------------------------

export type { BlankTriviaOptions, CssTrivia } from "./css-text.js";
export { blankTrivia, closingBrace, cssTrivia } from "./css-text.js";

// ---------------------------------------------------------------------------
// Class-list text — where a class list's groups, brackets and members are
// ---------------------------------------------------------------------------

export type { ClassListSpan } from "./class-text.js";
/**
 * The members of the class list `text[from, to)`: what runs of whitespace
 * outside every group, paren and bracket separate, in order, a group or a
 * bracket whole.
 */
export { classListSpans } from "./class-text.js";
/**
 * The `]` that closes the `[` at `open`, or -1 when none does: an escape and a
 * closed quoted span are skipped whole, so `content-['\]']` closes after its
 * quote, and `has-[[data-x]]` after its second `]`.
 */
export { bracketClose } from "../vocabulary/grammar.js";
/** Whether the delimiter at `at` — a group's `{`, or the `(` of `@apply`'s paren group — opens a variant group. */
export { opensGroup } from "../vocabulary/groups.js";
/** The delimiter that closes the `{` or `(` at `open`, or -1 when nothing does, read as the expander reads a group. */
export { groupClose } from "../vocabulary/groups.js";

// ---------------------------------------------------------------------------
// Declarations — where a stylesheet declares each name
// ---------------------------------------------------------------------------

export type { DeclarationSite } from "./declarations.js";
/**
 * Where a stylesheet declares each custom utility, custom variant and token —
 * a block a scale lifts into a utility included — read as the directive parser
 * reads it: what Go to Definition and Rename land on.
 */
export { declarationSites } from "./declarations.js";

// ---------------------------------------------------------------------------
// Project CSS entry detection (host reads the files, these decide)
// ---------------------------------------------------------------------------

/** "Is this file ours" — not "is it the project's entry", which is the
 *  lookup's question. A stylesheet that only applies classes answers yes here,
 *  and only the entry's text is a theme. */
export { hasRIActivation } from "../directives/activation.js";
/** The file a project names its entry in, which `lookUpEntry` reads itself. */
export { CONFIG_FILE } from "../project/config.js";
export { CSS_ENTRY_CANDIDATES } from "../project/css-entry.js";
export type { FolderEntry, FolderLister } from "../project/folders.js";
export type { LookupFinding, PassedOverCandidate } from "../project/entry-findings.js";
/**
 * What a lookup found, as the diagnostics a surface says (RI-1620, RI-1404,
 * RI-1619): every one, or with `file` those about it — RI-1620 on the
 * candidate the walk passed over, the rest on the entry.
 */
export { findingsAbout } from "../project/entry-findings.js";
/** RI-1620 for the candidate the walk passed over, `lookup.passedOver`, worded as `build` prints it. */
export { passedOverDiagnostic } from "../project/entry-findings.js";
export type {
	AnsweredLookup,
	EntryLookup,
	EntryLookupOptions,
	LookedUpEntry,
	StoppedLookup,
} from "../project/entry-lookup.js";
export type { EntryLookupFiles, FolderReadingFiles } from "../project/host-files.js";
/**
 * The entry lookup, whole: `lookUpEntry({ root, files, resolve })` answers which
 * of a project's stylesheets is its entry — the file a caller names, else `css`
 * in `rainbowindex.json`, else the candidate paths, else the walk behind them —
 * by the rule every command, lint rule and compile answers by, with the host's
 * own file access (`files`: `readText`, `list`, and optionally `isFile` and
 * `identity` — or `listFolder`, one folder at a time, in place of `list`, as
 * the Node surfaces read the disk). The answer is data, read whole before it
 * returns: `{ kind: "stopped", problem }`, the RI-1613 or RI-1605 a command
 * stops with, or `{ kind: "answered", entry, passedOver, unreadable,
 * secondEntries, found }` — the entry as read or with why it could not be, and
 * what else the lookup met, as the diagnostics every command says in `found`.
 */
export { lookUpEntry } from "../project/compiler-entry.js";
export type { AcceptedAnswer, AcceptedLookupOptions } from "../project/accepted-entry.js";
/**
 * The stylesheet to rewrite rather than compile — a Tailwind entry to migrate:
 * `lookUpAccepted({ root, files, accepts })` asks the entry lookup's order with
 * the caller's own test of a stylesheet's text, reading nothing but the text.
 */
export { lookUpAccepted } from "../project/accepted-entry.js";
export type { SheetText } from "../project/host-files.js";
export type { UnreadableCandidate } from "../project/entry-sheets.js";
/** Why a path had no stylesheet to read: what a host's `readText` may answer, and an unread entry carries. */
export type { FileMiss as SheetMiss } from "../project/file-miss.js";
export type {
	AliasFileReads,
	AliasLookup,
	AliasMatch,
	AliasScope,
	PathAliases,
} from "../project/path-aliases.js";
/**
 * An `@import` alias, read where the project declares it. `lookup(specifier,
 * fromDir, { root })` answers a bare specifier with the files it maps to, in the
 * order they are tried, and what to look up as a package when none of them is
 * there. The host reads the files — `readFile`, and `stamp` so what was read
 * is kept until a file it rests on changes — and keeps one instance for as long
 * as it wants that kept. What a host builds the resolver `lookUpEntry` and a
 * session read `@import` through out of.
 */
export { createPathAliases } from "../project/path-aliases.js";
export type { EntryRelation, EntrySheet } from "../project/stylesheet.js";

// ---------------------------------------------------------------------------
// Theme analysis — CSS input string → ResolvedTheme, no IO, no fonts
// ---------------------------------------------------------------------------

export type { ProjectAnalysis } from "../compile/analyze.js";
export { analyzeProjectCSS } from "../compile/analyze.js";
export type { Diagnostic, DiagnosticPlace, DiagnosticSeverity } from "../diagnostics.js";
export { diagnosticUrl, placeKey } from "../diagnostics.js";
/** The RI-NNNN code a `[RI-NNNN] …` message carries: a compatibility export, for an older engine's strings. */
export { warningCode } from "./compat.js";
export type { ParsedDirective } from "../directives/foundation.js";
export type { SuppressionScope } from "../directives/suppress.js";
/** Whether a `ri-disable` comment may name this code. RI-00xx and RI-20xx
 *  report a broken build or a broken call, so they cannot be silenced. */
export { isSuppressible } from "../directives/suppress.js";
/** Where a `ri-disable` comment reaches a code: the next line, the whole file, both, or neither. */
export { suppressionScopes } from "../directives/suppress.js";
/** The RI-1504 weight check, for a "which fonts carry this weight?" answer.
 *  `weightIsLoaded` fails open exactly as the compiler's own warning does. */
export {
	describeLoadedWeights,
	weightIsLoaded,
} from "../fonts/weights.js";
/** What reading a stylesheet's `@import`s found, as `EntrySheet.inlined` and
 *  `EntryRelation.unreadImports` hand it back. The host supplies the resolver;
 *  nothing here reads a file, so this stays usable in vscode.dev exactly as it
 *  is in Node. */
export type { InlineImportsResult, UnreadImport } from "../project/imports.js";
/** The resolver a host hands over, and what it answers with: the file, why there is none, or `null`. */
export type { ImportMiss, ImportResolution, ImportResolver } from "../project/resolver.js";
/** Where a diagnostic is reported: what the extractors and `expandVariantGroups` take. */
export type { Report } from "../report.js";
export type { ResolvedTheme } from "../theme/resolved-theme.js";

// ---------------------------------------------------------------------------
// Class inspection — what `EditorSession.inspector` answers with
// ---------------------------------------------------------------------------

export type { VariantInfo, VariantKind } from "../cascade/variants/listing.js";
export type {
	ClassExplanation,
	ClassInspector,
	ClassValidation,
} from "../engine/inspector.js";
export type { ParsedUtility } from "../utilities/result.js";
export { parseUtility } from "../utilities/parser.js";

// ---------------------------------------------------------------------------
// Class enumeration — the finite completion universe for a theme
// ---------------------------------------------------------------------------

export type {
	ClassEnumeration,
	ClassTemplate,
	EnumeratedClass,
} from "../utilities/enumerate.js";
export { UTILITY_VALUE_SPACES } from "../utilities/enumerate.js";
export type { ValueSpaceKind, ValueSpaceSpec } from "../utilities/value-space.js";

// ---------------------------------------------------------------------------
// Merge analysis — what `EditorSession.analyzeMerge` and `snapshot` answer with
// ---------------------------------------------------------------------------

export type { MergeAnalysis, MergeDrop } from "../merge/analyze.js";
export type { CompilationSnapshot } from "../merge/snapshot.js";

// ---------------------------------------------------------------------------
// Color swatches + theme token introspection
// ---------------------------------------------------------------------------

export { cssColorToHex } from "../theme/color/color-text.js";
export type { ColorDefinition } from "../theme/color/colors.js";
/** The key a scale's bare class reads (`DEFAULT`). */
export { BARE_SCALE_KEY } from "../theme/scales.js";
export type { ColorSwatch, SwatchColor } from "../theme/color/swatch.js";
export type { ThemeTokens } from "./tokens.js";
export { resolveColorSwatch } from "../theme/color/swatch.js";
export type { ThemeScale } from "./scales.js";
/**
 * The named scales: which directive fills which of `tokens()`' records, the
 * class family its names make, and whether a block in it is lifted into a
 * custom utility.
 */
export { THEME_SCALES } from "./scales.js";

// ---------------------------------------------------------------------------
// Stylesheet rendering — what `EditorSession.render` takes and answers with
// ---------------------------------------------------------------------------

export type { RenderedStylesheet, RenderStylesheetOptions } from "../compile/render.js";

// ---------------------------------------------------------------------------
// Session façade — one object per workspace, caches invalidate on setCss()
// ---------------------------------------------------------------------------

/** What `EditorSession.classProblems` and `classConflicts` answer with. */
export type {
	ClassCheckOptions,
	ClassConflict,
	ClassConflictOptions,
	ClassFix,
	ClassProblem,
	ClassProblemReason,
} from "./class-checks.js";
export type { EditorSession, EditorSessionOptions, SetCssOptions } from "./session.js";
export { createEditorSession } from "./session.js";
