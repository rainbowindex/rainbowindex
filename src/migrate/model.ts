/**
 * The Tailwind migrator's read model: the {@link MigrationModel} the read of an
 * entry's statements produces, each node of it with the comments that belong to
 * it, and the shapes the steps after the read take and give back.
 *
 * A leaf: it names the engine's CSS and theme types and the step catalogue
 * (steps.ts), and no module of the migrator's.
 */

import type { AtRule } from "../css/at-rules.js";
import type { Declaration } from "../css/rule-body.js";
import type { DarkVariantStrategy } from "../theme/dark-mode.js";
import type { ManualStep } from "./steps.js";

/**
 * What leads the file, and has to lead the migrated one.
 *
 * The directive blocks this writes are rules, so the leading statements the
 * file opens with ({@link isLeadingStatement}) stay above them, in their
 * order, with the comments the file opens with — a license, say — above those.
 */
export interface Lead {
	/** The `@charset`, `@import`, `@layer` and `@namespace` statements ahead of the first rule. */
	readonly statements: readonly AtRule[];
	/** Where the comments the file opens with end: its first code, or its length. */
	readonly opening: number;
	/**
	 * Where the lead ends: before the comments that belong to what follows its
	 * statements, or at `opening` when it has none (see {@link printMigration}).
	 */
	readonly end: number;
}

/** One at-rule of the input as the read visits it, with the comments directly above it. */
export interface Statement {
	readonly rule: AtRule;
	/** The comments directly above the statement, each as written. */
	readonly comments: readonly string[];
	/** Where those comments start: the statement's span, comments included. */
	readonly withComments: number;
}

/** A span of the input to replace with `text`. */
export interface Splice {
	readonly start: number;
	readonly end: number;
	readonly text: string;
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

/** The comments that belong to a declaration or an entry: above it, and beside it. */
export interface Comments {
	/** Comments above it, each printed on its own line. */
	readonly before: readonly string[];
	/** Comments on its own line, printed after it. */
	readonly after: readonly string[];
}

export const NO_COMMENTS: Comments = { before: [], after: [] };

/** `earlier`'s comments, then `later`'s: what a node that takes another's place carries, so no comment is lost. */
export function mergeComments(earlier: Comments, later: Comments): Comments {
	return {
		before: [...earlier.before, ...later.before],
		after: [...earlier.after, ...later.after],
	};
}

/**
 * Comments that lost what they belonged to, given back to the `@theme` block
 * they were read from, which prints them where it was after what it carries
 * through: a declaration that landed in no entry, a token a step after the read
 * took out, and the comments a block's body closes with.
 */
export interface HandedBack {
	/** The block, by its index in {@link MigrationModel.themeBlocks}. */
	readonly block: number;
	readonly comments: readonly string[];
}

/** What a node that lands in no entry gives back to `block`: its comments, above then beside. */
export function handBack({ before, after }: Comments, block: number): HandedBack {
	return { block, comments: [...before, ...after] };
}

// ---------------------------------------------------------------------------
// The theme
// ---------------------------------------------------------------------------

/** One declaration of a `@theme` body, read as every declaration is (css/rule-body.ts), with its comments. */
export interface ThemeDeclaration extends Readonly<Declaration> {
	readonly comments: Comments;
}

/** Whether a declaration clears what its key names: `initial`, the removal spelling in both grammars. */
export function isClear({ value }: ThemeDeclaration): boolean {
	return value === "initial";
}

/** A declaration's value as it was written, `!important` included. */
export function valueAsWritten({ value, important }: ThemeDeclaration): string {
	return important === true ? `${value} !important` : value;
}

/** What a manual step about a declaration names it by. */
export function foundOf(declaration: ThemeDeclaration): string {
	return `${declaration.property}: ${valueAsWritten(declaration)}`;
}

/** What a token carries, whichever kind of entry it is. */
interface EntryOrigin {
	/** What a manual step about it names it by: its declaration, as written. */
	readonly found: string;
	/** Its comments, and those of every declaration it took the place of. */
	readonly comments: Comments;
	/**
	 * The `@theme` block it was declared in, by its index in
	 * {@link MigrationModel.themeBlocks}. A token that turns out to have no
	 * translation hands its comments back there rather than losing them.
	 */
	readonly block: number;
}

/**
 * The nested rule an entry is written as: `display { family: …; features: …; }`,
 * `spin { animation: …; @keyframes spin { … } }`. `key` names the declaration
 * that holds the entry's value; `lines` follow it.
 */
export interface Nested {
	readonly key: string;
	readonly lines: readonly string[];
}

/** A token the file gives a value. */
export interface DefinedEntry extends EntryOrigin {
	readonly kind: "defined";
	/** The token's value: the whole entry, or the first declaration of a nested one. */
	readonly value: string;
	readonly nested: Nested | null;
}

/**
 * A token the file removes, `name: initial`: the removal spelling in both
 * grammars. It has no value to add to and nothing to nest, so a step that
 * writes onto an entry takes a {@link DefinedEntry}.
 */
export interface RemovalEntry extends EntryOrigin {
	readonly kind: "removal";
	readonly value: "initial";
	readonly nested: null;
}

/** One translated token, as it will be written into its directive block. */
export type Entry = DefinedEntry | RemovalEntry;

/** A directive's entries, in first-seen order. */
export type Bucket = ReadonlyMap<string, Entry>;

/** The utility families a Tailwind shadow namespace becomes, each named as its namespace is. */
export const SHADOW_FAMILIES = ["inset-shadow", "text-shadow", "drop-shadow"] as const;

export type ShadowFamily = (typeof SHADOW_FAMILIES)[number];

/** A shadow size, as the `@utility` block it becomes. */
export interface ShadowUtility {
	readonly family: ShadowFamily;
	/** Its body: what the engine emits for the value as the family's arbitrary twin. */
	readonly declarations: readonly Declaration[];
	/** The value and the comments it came with; `value` is the one last declared. */
	readonly entry: Entry;
}

/**
 * A per-token modifier, `--text-lg--line-height`, which lands on the entry it
 * modifies once every block is read, since that entry can come later.
 */
export interface Modifier {
	readonly directive: string;
	readonly token: string;
	readonly modifier: string;
	/** The key of the token it modifies, as written: `--text-lg`. */
	readonly modifies: string;
	readonly declaration: ThemeDeclaration;
	/** The `@theme` block it was declared in (see {@link EntryOrigin.block}). */
	readonly block: number;
}

/** Everything read out of a file's `@theme` blocks. */
export interface Theme {
	/** Directive → its entries, in first-seen order. */
	readonly directives: ReadonlyMap<string, Bucket>;
	/** Shadow sizes, by the utility each becomes, in first-seen order. */
	readonly utilities: ReadonlyMap<string, ShadowUtility>;
	/** Custom properties in no namespace, carried into `:root` so nothing is dropped. */
	readonly root: Bucket;
	/** Applied once every block is read: the entry a modifier lands on can come later. */
	readonly modifiers: readonly Modifier[];
}

/** A `@keyframes` block: its name and its body as written. */
export interface Keyframes {
	readonly name: string;
	readonly body: string;
}

/** A `@theme` block: its span, comments above it included, what it carries through, and the keyframes it held. */
export interface ThemeBlock {
	readonly start: number;
	readonly end: number;
	/**
	 * What it carries through where it was, as written: the comments above it
	 * when it declares no token to take them, then each at-rule and statement of
	 * its body with no translation.
	 */
	readonly carried: readonly string[];
	readonly keyframes: readonly Keyframes[];
}

/** A top-level `@keyframes`: its name, and its span with the comments above it. */
export interface TopLevelKeyframes {
	readonly name: string;
	readonly start: number;
	readonly end: number;
}

// ---------------------------------------------------------------------------
// Variants
// ---------------------------------------------------------------------------

/**
 * A `@custom-variant`, as written: its name, and either what follows the name
 * in the inline form — `(<condition>)`, parentheses included — or the block
 * form's body.
 */
export type CustomVariantText =
	| { readonly form: "inline"; readonly name: string; readonly rest: string }
	| { readonly form: "block"; readonly name: string; readonly body: string };

/** A `@custom-variant` other than `dark`, with the comments above it, settled once the theme is read. */
export interface ReadVariant {
	readonly variant: CustomVariantText;
	readonly comments: readonly string[];
}

/** What a `dark` custom variant said: the strategy, and the comments above it. */
export interface DarkVariant {
	readonly strategy: DarkVariantStrategy;
	readonly comments: readonly string[];
}

/** What a `@custom-variant` became: the text it is printed as, and whether that is a `@custom`. */
export interface SettledVariant {
	readonly text: string;
	readonly isCustom: boolean;
}

// ---------------------------------------------------------------------------
// The model
// ---------------------------------------------------------------------------

/**
 * What the read of an entry's statements found, in source order: each node with
 * its comments, and what the read itself reported and replaced. Nothing after
 * the read changes it: each step is a function of the parts it reads, and gives
 * back what it makes ({@link StepOutput}), a theme of its own included.
 */
export interface MigrationModel {
	readonly input: string;
	/** What leads the file, which stays above everything the translation writes. */
	readonly lead: Lead;
	/** Where the header goes in the input (imports.ts `headerPosition`). */
	readonly header: number;
	/**
	 * The stylesheets the entry imports that are its own, neither Tailwind's nor
	 * Rainbow Index's, which the translation does not read.
	 */
	readonly projectImports: readonly string[];
	/** The Tailwind files the entry imported: `index`, `theme`, `preflight`, … */
	readonly tailwindFiles: ReadonlySet<string>;
	/** Imports that followed a rule, with their comments, moved up to the lead. */
	readonly imports: readonly string[];
	/** Everything read out of the `@theme` blocks, as the blocks declared it. */
	readonly theme: Theme;
	readonly themeBlocks: readonly ThemeBlock[];
	/** Every `@keyframes` by name, wherever it was: the last one wins, as in CSS. */
	readonly keyframes: ReadonlyMap<string, Keyframes>;
	/** Top-level `@keyframes`, which stay where they are unless an entry takes them. */
	readonly topLevelKeyframes: readonly TopLevelKeyframes[];
	/**
	 * Each `@custom-variant` but `dark`: whether a built-in answers its name
	 * depends on the breakpoints every `@theme` block declares (variants.ts).
	 */
	readonly variants: readonly ReadVariant[];
	readonly dark: DarkVariant | null;
	/**
	 * `@utility` at-rules, translated once the read is done: what the report can
	 * say about a `--value(--ns-*)` lookup is where those tokens went, and the
	 * `@theme` block that holds them may come after the utility that reads them.
	 */
	readonly utilities: readonly AtRule[];
	/** What the read found a person has to do, in source order. */
	readonly steps: readonly ManualStep[];
	/** What the read replaces in the carried-through CSS. */
	readonly splices: readonly Splice[];
	/** The comments the read gave back to the `@theme` blocks they came from. */
	readonly handedBack: readonly HandedBack[];
}

/** A model's list, map or set, open for writing. What it holds is a value either way. */
type Open<V> =
	V extends ReadonlyMap<infer K, infer W>
		? Map<K, Open<W>>
		: V extends ReadonlySet<infer W>
			? Set<W>
			: V extends readonly (infer W)[]
				? W[]
				: V;

/** `T` as the read fills it: each field open for writing, and each list, map and set of it. */
type Draft<T> = { -readonly [K in keyof T]: Open<T[K]> };

/** What only the read asks: what it knows before it visits a statement, and what it has placed so far. */
export interface ReadContext {
	/** The first import that leads the file, the one the header is placed by. */
	readonly firstImport: AtRule | undefined;
	/**
	 * The entry imports Rainbow Index and not Tailwind: it has been migrated
	 * already, and its `@source` patterns are rooted at the project.
	 */
	readonly migrated: boolean;
	/** The entry's folder from the project root, for rebasing `@source`, or null. */
	readonly base: string | null;
	/**
	 * Whether the default scan has been written out, in front of the first
	 * `@source` that names files (sources.ts): that pattern is what switches it
	 * off.
	 */
	defaultSourcesPlaced: boolean;
}

/**
 * The model as the read fills it, statement by statement and in source order:
 * its fields, its theme's too, open for writing, beside what only the read
 * asks. Each statement's step writes what it found and returns nothing.
 */
export type Reading = Omit<Draft<MigrationModel>, "theme"> & {
	readonly theme: Draft<Theme>;
} & ReadContext;

// ---------------------------------------------------------------------------
// The steps after the read
// ---------------------------------------------------------------------------

/**
 * What a step after the read gives back, beside what it makes of its own: the
 * steps it found, the splices it made and the comments it hands back, each
 * empty when it has none. The model is the read's.
 */
export interface StepOutput {
	readonly steps?: readonly ManualStep[];
	readonly splices?: readonly Splice[];
	readonly handedBack?: readonly HandedBack[];
}

/** Every output, in the order given: what the steps so far have found, made and handed back. */
export function foldOutputs(...outputs: readonly StepOutput[]): Required<StepOutput> {
	return {
		steps: outputs.flatMap(({ steps = [] }) => steps),
		splices: outputs.flatMap(({ splices = [] }) => splices),
		handedBack: outputs.flatMap(({ handedBack = [] }) => handedBack),
	};
}
