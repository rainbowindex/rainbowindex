/**
 * The editor entry's capability roster.
 *
 * An editor integration loads whatever copy of `rainbowindex/editor` the
 * workspace installed, so it asks the copy what it has rather than which
 * version it is: `0.7.0` has named two different editor surfaces. Each entry
 * names one thing a copy has: a feature — an export, a session member, a field —
 * or a changed shape. docs/editor-api.md lists every entry, what a copy without
 * it had instead and what supersedes it, in a table that a test holds to this
 * roster, name for name.
 */

/** The roster, in the order the entries shipped. */
const EDITOR_CAPABILITIES = [
	"class-candidates",
	"candidate-call-ids",
	"candidate-origin-provenance",
	"css-entry-detection",
	"theme-analysis",
	"class-inspection",
	"variant-list",
	"class-enumeration",
	"merge-analysis",
	"structured-diagnostics",
	"color-swatches",
	"editor-session",
	"diagnostic-suppression",
	"named-radii-and-fluid-ranges",
	"font-weight-coverage",
	"import-inlining",
	"stylesheet-rendering",
	"class-sorting",
	"class-comparison",
	"tailwind-migration",
	"theme-presets",
	"diagnostic-urls",
	"session-invalidation",
	"path-aliases",
	"project-config",
	"entry-lookup",
	"diagnostic-span",
	"diagnostics-only",
	"lookup-problem-diagnostic",
	"import-miss-value",
	"authored-candidates",
	"candidate-lists",
	"candidate-groups",
	"written-parts",
	"class-problems",
	"class-conflicts",
	"apply-statements",
	"css-text-readers",
	"passed-over-diagnostic",
	"important-groups",
	"class-lists-without-groups",
	"unread-import-records",
	"class-list-readers",
	"theme-scales",
	"declaration-sites",
	"css-reread",
	"class-map-helper-names",
	"suppression-scopes",
	"source-regions",
	"declaration-values",
	"diagnostic-places",
	"lookup-answer",
	"accepted-lookup",
] as const;

/** One capability a copy of the editor entry can have. A misspelt one is a type error. */
export type EditorCapability = (typeof EDITOR_CAPABILITIES)[number];

/** Feature-detection roster for this entry: every capability this copy has, in the order they shipped. */
export const editorCapabilities: readonly EditorCapability[] = Object.freeze([
	...EDITOR_CAPABILITIES,
]);
