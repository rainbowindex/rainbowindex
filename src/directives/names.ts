/**
 * The directive names: the single source for the {@link DirectiveType} union.
 *
 * A leaf, and the whole at-rule vocabulary: the directives that declare a
 * theme, and the ones that only consume it. Activation detection and the
 * stylesheet stripper ask which at-rules are directives, and must not load a
 * parser to learn it. Held to that by
 * __tests__/directives/activation.test.ts.
 */

/**
 * The directives that declare a theme. The registry (registry.ts) holds one
 * row per name, and a name without a row is a compile error there.
 */
export const DIRECTIVE_TYPE_NAMES = [
	"color",
	"text",
	"spacing",
	"breakpoint",
	"rounded",
	"shadow",
	"weight",
	"ease",
	"blur",
	"z",
	"animate",
	"fluid",
	"font",
	"preflight",
	"utility",
	"custom",
	"source",
	"leading",
	"tracking",
	"opacity",
	"duration",
	"cascade",
	"register",
] as const;

export type DirectiveType = (typeof DIRECTIVE_TYPE_NAMES)[number];

/**
 * The at-rule names that read as `@apply`: `@apply` and its alias. The set the
 * statement grammar (apply-statement.ts), activation and the PostCSS plugin ask,
 * which leaves exactly these at-rules in the tree for its expansion pass.
 */
export const APPLY_LIKE: ReadonlySet<string> = new Set(["apply", "a"]);

/**
 * Where PostCSS's tokenizer ends an at-word (`RE_AT_END`). The name runs on to
 * one of these, so `@apply!p-4` and `@a:hover` are at-rules named `apply!p-4`
 * and `a:hover` — never an `@apply` — and so is `@apply` followed by a no-break
 * space.
 */
const AT_WORD_END = /[\t\n\f\r "#'()/;[\\\]{}]/;

/** Whether the at-rule `name`, ending at `nameEnd`, is an `@apply` or an alias as PostCSS reads one. */
export function isApplyLikeAt(src: string, name: string, nameEnd: number): boolean {
	return APPLY_LIKE.has(name) && (nameEnd >= src.length || AT_WORD_END.test(src[nameEnd]));
}

/** {@link DIRECTIVE_TYPE_NAMES} as a set: the at-rules `extractDirectives` reads, and the stripper strips. */
export const DIRECTIVE_TYPES: ReadonlySet<string> = new Set(DIRECTIVE_TYPE_NAMES);

/**
 * The at-rule that names the stylesheet a dependent one reads its theme from:
 * `@reference "../styles.css";`.
 *
 * A marker rather than a `DirectiveType` because it defines nothing — it only
 * says where the theme is. Spelled as Tailwind spells the same thing, so a
 * stylesheet carried over from Tailwind keeps working, and it parses as
 * ordinary CSS (an unknown statement at-rule) like every other canonical
 * spelling.
 */
export const REFERENCE_DIRECTIVE = "reference";

/** `@slot`, which a `@custom` body reads where the variant's rule goes. */
export const SLOT_DIRECTIVE = "slot";

/**
 * The directives that only *consume* a theme: they define none of it, and none
 * of them is in the DirectiveType union. `@apply` is expanded by the PostCSS
 * plugin's walkAtRules pass; `@slot` is only meaningful inside a `@custom` body
 * (consumed during directive parsing), and a standalone `@slot` is flagged with
 * RI-1037 by that same pass; `@reference` is read by compile/reference.ts.
 *
 * A stylesheet whose entire Rainbow Index content is these — a CSS module that
 * applies classes, a component stylesheet — asks for its classes to be expanded,
 * not for a stylesheet of its own to be built. That is the distinction
 * activation.ts' `hasEntryActivation` draws.
 */
export const CONSUMING_DIRECTIVE_NAMES: ReadonlySet<string> = new Set([
	...APPLY_LIKE,
	SLOT_DIRECTIVE,
	REFERENCE_DIRECTIVE,
]);

/**
 * Every RI directive name: the ones that declare a theme, and the ones that only
 * consume it. Used by the PostCSS plugin, CLI, and Vite plugin for activation
 * detection — a file using any of them is ours,
 * which is why the consuming names are here too.
 */
export const DIRECTIVE_NAMES_SET: ReadonlySet<string> = new Set([
	...DIRECTIVE_TYPE_NAMES,
	...CONSUMING_DIRECTIVE_NAMES,
]);
