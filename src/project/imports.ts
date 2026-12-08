/**
 * `@import` inlining for the directive analyzer, which reads one CSS string:
 * until an import is inlined, a `@color` block in `./tokens.css` or a package
 * preset is invisible to it. IO-free — the caller supplies the resolver — so
 * every surface shares it without `node:fs` in a browser bundle. What is
 * inlined and what is left alone is docs/cli.md#import, decided per statement
 * by {@link decide} in that order and written by {@link apply} alone; a
 * statement's bounds, its prelude and its condition are read as CSS.
 *
 * Inlining is for reading: whether the text is also emitted is the caller's
 * business — the PostCSS plugin builds from its AST, while the CLI and
 * `compileProject` emit the inlined CSS once, in import order. A query is
 * dropped for resolution only ({@link specifierFile}): the at-rule is spliced
 * out, and warned about, as written.
 *
 * Comments inside a package import are dropped and the project's own are kept
 * (docs/preset-protocol.md). Package-ness is inherited down the subtree, and an
 * alias the resolver opened is the project's ({@link isPackageImport}).
 */

import { atRules, isCSSAtRuleNamed } from "../css/at-rules.js";
import {
	type ConditionWrapper,
	conditionWrappers,
	openingOf,
	wrapIn,
} from "../css/import-conditions.js";
import { mayHoldImport, readImportPrelude } from "../css/imports.js";
import { preludeEnd, STYLESHEET } from "../css/lexer.js";
import { stripCSSComments } from "./strip-comments.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { classifySpecifier } from "../directives/package-imports.js";
import { REFERENCE_DIRECTIVE } from "../directives/names.js";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { megabytes } from "../text.js";
import type { AliasMatch } from "./path-aliases.js";
import {
	type ImportResolution,
	type ImportResolver,
	isImportMiss,
	lookUpImport,
} from "./resolver.js";
import {
	isPackageImport,
	isRemoteTarget,
	isRootRelativeSpecifier,
	specifierFile,
} from "./specifiers.js";
import { aliasesOf, unreadImportWarning } from "./unread-import.js";

/**
 * An `@import` left in place because what it names could not be opened: the
 * specifier as written, and the aliases that matched it — none for most, every
 * one a declared alias that pointed nowhere. One record per statement, so a
 * reader that names the fix (`unreadImportFix`) reads both from one place.
 */
export interface UnreadImport {
	readonly specifier: string;
	readonly aliases: readonly AliasMatch[];
}

export interface InlineImportsOptions {
	resolve: ImportResolver;
	/** Identity of the CSS being inlined, so its relative imports resolve. */
	from?: string;
	/** How deep the import graph may nest before RI-1043. */
	maxDepth?: number;
	/** Ceiling on total inlined bytes before RI-1044. */
	maxBytes?: number;
}

/** A file the inliner read, as the resolver answered it. */
export interface InlinedImport {
	/** Its identity — the entry of `files` it is. */
	readonly path: string;
	/** Its text as the resolver handed it over, before its own `@import`s were inlined. */
	readonly content: string;
	/**
	 * Reached, when first read, through a package import ({@link isPackageImport}):
	 * its comments are dropped, and its activation says nothing about the entry.
	 */
	readonly inPackage: boolean;
}

export interface InlineImportsResult {
	css: string;
	/** What reading the imports found — RI-1041, RI-1042, RI-1043, RI-1044 — in the order it was met. */
	diagnostics: Diagnostic[];
	/** Every file inlined, in first-visit order: what a watcher adds to what it watches. */
	files: string[];
	/**
	 * {@link files} with what each held, for a caller that has to know which file
	 * contributed what — the entry model, the lint rules — since the assembled
	 * text cannot say.
	 */
	resolved: InlinedImport[];
	/**
	 * The `@import`s left in place because what they name could not be opened, in
	 * order, each with the aliases that matched it and with its diagnostic
	 * (project/entry-kind.ts, "What could not be read"). Not a remote import, nor
	 * a conditioned one, which is read.
	 */
	unreadImports: UnreadImport[];
}

/** Nesting cap. Eight is far past any real design-system layering. */
const DEFAULT_MAX_DEPTH = 8;

/**
 * Where the statement at-rule whose name ends at `from` ends, and its prelude:
 * past its `;`, at a closing `}`, or at the end; `null` for a block at-rule.
 * Read by the lexer, so `url(a;b.css)` does not end the statement early.
 */
function statementAt(css: string, from: number): { preludeEnd: number; end: number } | null {
	const stop = preludeEnd(css, from, STYLESHEET);
	if (stop === -1) return { preludeEnd: css.length, end: css.length };
	if (css[stop] === "{") return null;
	return { preludeEnd: stop, end: css[stop] === ";" ? stop + 1 : stop };
}

/** What one inlining is asked with. */
interface Limits {
	readonly resolve: ImportResolver;
	readonly maxDepth: number;
	readonly maxBytes: number;
}

/** What one inlining has found so far: the result's own lists, each in the order met. */
interface Found {
	readonly diagnostics: Diagnostic[];
	/** Each file read, in first-visit order, with what it held. */
	readonly resolved: InlinedImport[];
	/** Each `@import` left in place unread, with the aliases that matched it: none for most. */
	readonly unread: UnreadImport[];
}

/** Where the walk of the import graph is. */
interface Walk {
	/** Files on the current import chain — a repeat here is a true cycle. */
	readonly stack: Set<string>;
	/** Files inlined, by the scopes they landed in ({@link scopeKey}): a diamond is read once. */
	readonly visited: Map<string, Set<string>>;
	bytes: number;
	/** Set once the byte budget is spent; stops further resolution attempts. */
	exhausted: boolean;
}

/** The walk as {@link decide} reads it: nothing of it written. */
interface WalkView {
	readonly stack: ReadonlySet<string>;
	readonly visited: ReadonlyMap<string, ReadonlySet<string>>;
	readonly bytes: number;
	readonly exhausted: boolean;
}

/** One inlining: what it is asked with, what it found, and where its walk is. */
interface Inlining {
	readonly limits: Limits;
	readonly found: Found;
	readonly walk: Walk;
}

/** One stylesheet of the graph, where it was reached. */
interface Frame {
	/** Its identity, which its relative imports resolve against. */
	readonly from: string | undefined;
	/** How many imports down it is: `0` for the entry's own text. */
	readonly depth: number;
	/** Reached through a package import ({@link isPackageImport}). */
	readonly inPackage: boolean;
	/** Where its contents land ({@link scopeKey}). */
	readonly scope: string;
}

/** The scope of the entry's own text: no condition at all. */
const TOP_SCOPE = "";

/**
 * Where an import's contents land: every condition on the chain of imports that
 * reached it, outermost first, one entry per import that carried one.
 *
 * Two imports of one file are one import when they land in one scope, which is
 * how postcss-import, and so Vite, decide with `skipDuplicates`.
 * `@import "./a.css" print;` and a later `@import "./a.css";` are two: a bundler
 * writes both, and the rules apply in print and out of it.
 */
function scopeKey(outer: string, wrappers: readonly ConditionWrapper[]): string {
	return wrappers.length === 0 ? outer : `${outer}|${wrappers.map(openingOf).join(" ")}`;
}

/** What one `@import` statement becomes. */
type Outcome =
	/** Left where it is, and nothing said. */
	| { readonly kind: "keep" }
	/** Spliced out, with why when it is worth saying. */
	| { readonly kind: "drop"; readonly problem: Diagnostic | null }
	/**
	 * Left where it is unread, with its warning — none past the byte budget,
	 * where RI-1044 named the import that spent it — and the aliases that
	 * matched it; `exhausts` when it spent the budget.
	 */
	| {
			readonly kind: "unread";
			readonly warning: Diagnostic | null;
			readonly aliases: readonly AliasMatch[];
			readonly exhausts: boolean;
	  }
	/** Replaced by the file it names, read in the scope it lands in. */
	| {
			readonly kind: "inline";
			readonly file: ImportResolution;
			readonly wrappers: readonly ConditionWrapper[];
			readonly landsIn: string;
			readonly entersPackage: boolean;
	  };

const KEEP: Outcome = { kind: "keep" };
const DROP: Outcome = { kind: "drop", problem: null };

/** An `@import` left unread, with its warning: what most of the policy answers. */
function unread(
	warning: Diagnostic | null,
	aliases: readonly AliasMatch[] = [],
	exhausts = false,
): Outcome {
	return { kind: "unread", warning, aliases, exhausts };
}

/**
 * What one `@import` becomes — the policy, in the order docs/cli.md#import
 * states it. Nothing of the walk is written here; {@link apply} writes it.
 */
function decide(
	{ target, condition }: { readonly target: string; readonly condition: string },
	{ from, depth, inPackage, scope }: Frame,
	walk: WalkView,
	limits: Limits,
): Outcome {
	// The entry's own marker stays; a nested one would activate twice. An
	// activation that is a stylesheet (`rainbowindex/tailwind.css`) is not a
	// marker, and is resolved, or its directives never reach the analyzer.
	if (classifySpecifier(target) === "marker") return depth > 0 ? DROP : KEEP;
	if (isRemoteTarget(target)) return KEEP;
	if (walk.exhausted) return unread(null);
	if (depth >= limits.maxDepth) {
		return unread(
			diagnostic(
				"RI-1043",
				`@import "${target}" nests deeper than ${limits.maxDepth} levels and was left in place. Flatten the import chain.`,
			),
		);
	}

	const resolved = lookUpImport(limits.resolve, specifierFile(target), from);
	if (isImportMiss(resolved)) {
		// A path from the site's root that names no file of the project is the
		// URL it is written as, for the browser to fetch.
		const isURL =
			(resolved.reason === "missing" || resolved.reason === "alias") &&
			isRootRelativeSpecifier(target);
		return isURL ? KEEP : unread(unreadImportWarning(target, from, resolved), aliasesOf(resolved));
	}
	if (walk.stack.has(resolved.path)) {
		return {
			kind: "drop",
			problem: diagnostic(
				"RI-1042",
				`Circular @import "${target}": "${resolved.path}" already imports the file importing it. Break the cycle. The repeat was dropped.`,
			),
		};
	}
	// Read once, or the CLI's emitted user CSS repeats it; under two conditions it
	// is two imports, and each is read.
	const wrappers = conditionWrappers(condition);
	const landsIn = scopeKey(scope, wrappers);
	if (walk.visited.get(resolved.path)?.has(landsIn)) return DROP;
	if (walk.bytes + resolved.content.length > limits.maxBytes) {
		return unread(
			diagnostic(
				"RI-1044",
				`Inlined @import files exceed the ${megabytes(limits.maxBytes)} MB limit at "${target}". It and any later import were left in place. Split the stylesheet.`,
			),
			[],
			true,
		);
	}
	const entersPackage = !inPackage && isPackageImport(target, resolved);
	return { kind: "inline", file: resolved, wrappers, landsIn, entersPackage };
}

/**
 * What `outcome` writes for the `@import "target"` it was decided for: the text
 * that replaces the statement, empty for one dropped, or `null` for one left in
 * place. The one writer of what the inlining found and where its walk is.
 */
function apply(outcome: Outcome, target: string, frame: Frame, inlining: Inlining): string | null {
	const { found, walk } = inlining;
	switch (outcome.kind) {
		case "keep":
			return null;
		case "drop":
			if (outcome.problem !== null) found.diagnostics.push(outcome.problem);
			return "";
		case "unread":
			found.unread.push({ specifier: target, aliases: outcome.aliases });
			if (outcome.warning !== null) found.diagnostics.push(outcome.warning);
			if (outcome.exhausts) walk.exhausted = true;
			return null;
		case "inline":
			return inline(outcome, frame, inlining);
	}
}

/** The file an `@import` names, read in place of the statement: its own imports inlined, then wrapped in its condition. */
function inline(
	{ file, wrappers, landsIn, entersPackage }: Extract<Outcome, { kind: "inline" }>,
	{ depth, inPackage }: Frame,
	inlining: Inlining,
): string {
	const { found, walk } = inlining;
	const belowInPackage = inPackage || entersPackage;
	const scopes = walk.visited.get(file.path);
	if (scopes === undefined) {
		walk.visited.set(file.path, new Set([landsIn]));
		found.resolved.push({ path: file.path, content: file.content, inPackage: belowInPackage });
	} else {
		scopes.add(landsIn);
	}
	walk.bytes += file.content.length;
	walk.stack.add(file.path);
	const text = inlineInto(
		file.content,
		{ from: file.path, depth: depth + 1, inPackage: belowInPackage, scope: landsIn },
		inlining,
	);
	walk.stack.delete(file.path);
	// A package's subtree is stripped once, at the outermost boundary: its
	// relative imports are its files too, and stripping per hop only repeats. The
	// condition wraps what it inlined, as a bundler wraps it.
	return wrapIn(entersPackage ? stripCSSComments(text) : text, wrappers);
}

/** What the `@import` whose prelude is `prelude` becomes ({@link decide}, {@link apply}). */
function importReplacement(prelude: string, frame: Frame, inlining: Inlining): string | null {
	const read = readImportPrelude(prelude);
	if (read === null) return null;
	return apply(decide(read, frame, inlining.walk, inlining.limits), read.target, frame, inlining);
}

/** One replacement to splice into the text: [start, end) becomes `text`. */
interface Edit {
	start: number;
	end: number;
	text: string;
}

function inlineInto(css: string, frame: Frame, inlining: Inlining): string {
	const edits: Edit[] = [];
	atRules(
		css,
		(name, start, nameEnd) => {
			// A nested `@reference` belongs to the imported file's own compile, for
			// when a bundler hands it to PostCSS alone; left in, it would make the
			// importer report RI-1617 for an at-rule it never wrote. A directive's
			// name as written, an `@import`'s in any case (css/at-rules.ts' policy).
			const nestedReference = name === REFERENCE_DIRECTIVE && frame.depth > 0;
			if (!isCSSAtRuleNamed(name, "import") && !nestedReference) return undefined;
			const statement = statementAt(css, nameEnd);
			if (statement === null) return undefined;
			const text = nestedReference
				? ""
				: importReplacement(css.slice(nameEnd, statement.preludeEnd), frame, inlining);
			if (text !== null) edits.push({ start, end: statement.end, text });
			return statement.end;
		},
		STYLESHEET,
	);

	if (edits.length === 0) return css;
	// The lexer walks forward, so edits are already in ascending order.
	let out = "";
	let cursor = 0;
	for (const edit of edits) {
		out += css.slice(cursor, edit.start) + edit.text;
		cursor = edit.end;
	}
	return out + css.slice(cursor);
}

/** What was found, as the result says it: `files` is `resolved`'s paths. */
function resultOf(css: string, { diagnostics, resolved, unread }: Found): InlineImportsResult {
	return {
		css,
		diagnostics,
		files: resolved.map((file) => file.path),
		resolved,
		unreadImports: unread,
	};
}

/** The result for a text with nothing to inline, or a caller with no resolver: itself, nothing read. */
export function nothingInlined(css: string): InlineImportsResult {
	return resultOf(css, { diagnostics: [], resolved: [], unread: [] });
}

/**
 * Replace resolvable `@import`s with the text they name, recursively, over an
 * {@link ImportResolver} (docs/node-api.md#import-inlining). A text with no
 * `@import` comes back unchanged with no read — exact, since only an `@import`
 * (and a nested `@reference`) is ever edited — which keeps the analyzer's
 * single-entry memo hitting on repeat builds.
 */
export function inlineDirectiveImports(
	css: string,
	{ resolve, from, maxDepth, maxBytes }: InlineImportsOptions,
): InlineImportsResult {
	if (!mayHoldImport(css)) return nothingInlined(css);
	const inlining: Inlining = {
		limits: {
			resolve,
			maxDepth: maxDepth ?? DEFAULT_MAX_DEPTH,
			maxBytes: maxBytes ?? MAX_DIRECTIVE_INPUT_SIZE,
		},
		found: { diagnostics: [], resolved: [], unread: [] },
		walk: {
			stack: new Set(from === undefined ? [] : [from]),
			visited: new Map(from === undefined ? [] : [[from, new Set([TOP_SCOPE])]]),
			bytes: 0,
			exhausted: false,
		},
	};
	const out = inlineInto(css, { from, depth: 0, inPackage: false, scope: TOP_SCOPE }, inlining);
	return resultOf(out, inlining.found);
}
