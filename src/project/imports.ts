/**
 * `@import` inlining for the directive analyzer, which reads one CSS string:
 * until an import is inlined, a `@color` block in `./tokens.css` or a package
 * preset is invisible to it. IO-free — the caller supplies the resolver
 * (resolver.ts) — so the CLI, the PostCSS plugin and an editor host share it
 * without `node:fs` in a browser bundle. What is inlined and what is left alone
 * is docs/cli.md#import; a statement's bounds are the lexer's (css/lexer.ts),
 * a prelude is `readImportPrelude`'s, a specifier's kind is specifiers.ts's.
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
import { callAt } from "../css/calls.js";
import { mayHoldImport, readImportPrelude } from "../css/imports.js";
import { keyword } from "../css/keywords.js";
import { nameEnd } from "../css/names.js";
import { wrapBlock } from "../css/print.js";
import { preludeEnd, STYLESHEET } from "../css/lexer.js";
import { stripCSSComments } from "./strip-comments.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { classifySpecifier } from "../directives/package-imports.js";
import { REFERENCE_DIRECTIVE } from "../directives/names.js";
import { MAX_DIRECTIVE_INPUT_SIZE } from "../directives/extract.js";
import { megabytes } from "../text.js";
import { trimCSSWhitespaceStart } from "../chars.js";
import type { AliasMatch } from "./path-aliases.js";
import { type ImportResolver, isImportMiss, lookUpImport } from "./resolver.js";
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

/** What one inlining is asked with, and what it has found so far. */
interface InlineContext {
	resolve: ImportResolver;
	maxDepth: number;
	maxBytes: number;
	diagnostics: Diagnostic[];
	/** Each file read, in first-visit order, with what it held. */
	resolved: InlinedImport[];
	/** Each `@import` left in place unread, with the aliases that matched it: none for most. */
	unread: UnreadImport[];
	/** Files on the current import chain — a repeat here is a true cycle. */
	stack: Set<string>;
	/** Files inlined, by the scopes they landed in ({@link scopeKey}): a diamond is read once. */
	visited: Map<string, Set<string>>;
	bytes: number;
	/** Set once the byte budget is spent; stops further resolution attempts. */
	exhausted: boolean;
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

/**
 * Leave `@import "target"` unread, with its warning (none past the byte budget:
 * RI-1044 named each later import). `null`: the statement stays where it is.
 */
function leaveUnread(
	ctx: InlineContext,
	target: string,
	warning: Diagnostic | null,
	aliases: readonly AliasMatch[] = [],
): null {
	ctx.unread.push({ specifier: target, aliases });
	if (warning !== null) ctx.diagnostics.push(warning);
	return null;
}

/**
 * What one `@import` becomes: the text that replaces the statement, empty for one
 * dropped, or `null` for one left in place. The policy, in order, is
 * docs/cli.md#import.
 */
function replacementFor(
	{ target, condition }: { target: string; condition: string },
	{ from, depth, inPackage, scope }: Frame,
	ctx: InlineContext,
): string | null {
	// The entry's own marker stays; a nested one would activate twice. An
	// activation that is a stylesheet (`rainbowindex/tailwind.css`) is not a
	// marker, and is resolved, or its directives never reach the analyzer.
	if (classifySpecifier(target) === "marker") return depth > 0 ? "" : null;
	if (isRemoteTarget(target)) return null;
	if (ctx.exhausted) return leaveUnread(ctx, target, null);
	if (depth >= ctx.maxDepth) {
		return leaveUnread(
			ctx,
			target,
			diagnostic(
				"RI-1043",
				`@import "${target}" nests deeper than ${ctx.maxDepth} levels and was left in place. Flatten the import chain.`,
			),
		);
	}

	const resolved = lookUpImport(ctx.resolve, specifierFile(target), from);
	if (isImportMiss(resolved)) {
		// A path from the site's root that names no file of the project is the
		// URL it is written as, for the browser to fetch.
		if (
			(resolved.reason === "missing" || resolved.reason === "alias") &&
			isRootRelativeSpecifier(target)
		) {
			return null;
		}
		return leaveUnread(
			ctx,
			target,
			unreadImportWarning(target, from, resolved),
			aliasesOf(resolved),
		);
	}
	if (ctx.stack.has(resolved.path)) {
		ctx.diagnostics.push(
			diagnostic(
				"RI-1042",
				`Circular @import "${target}": "${resolved.path}" already imports the file importing it. Break the cycle. The repeat was dropped.`,
			),
		);
		return "";
	}
	// Read once, or the CLI's emitted user CSS repeats it; under two conditions it
	// is two imports, and each is read.
	const wrappers = conditionWrappers(condition);
	const landsIn = scopeKey(scope, wrappers);
	const scopes = ctx.visited.get(resolved.path);
	if (scopes?.has(landsIn)) return "";
	if (ctx.bytes + resolved.content.length > ctx.maxBytes) {
		ctx.exhausted = true;
		return leaveUnread(
			ctx,
			target,
			diagnostic(
				"RI-1044",
				`Inlined @import files exceed the ${megabytes(ctx.maxBytes)} MB limit at "${target}". It and any later import were left in place. Split the stylesheet.`,
			),
		);
	}

	const entersPackage = !inPackage && isPackageImport(target, resolved);
	const belowInPackage = inPackage || entersPackage;
	if (scopes === undefined) {
		ctx.visited.set(resolved.path, new Set([landsIn]));
		ctx.resolved.push({
			path: resolved.path,
			content: resolved.content,
			inPackage: belowInPackage,
		});
	} else {
		scopes.add(landsIn);
	}
	ctx.bytes += resolved.content.length;
	ctx.stack.add(resolved.path);
	const text = inlineInto(
		resolved.content,
		{ from: resolved.path, depth: depth + 1, inPackage: belowInPackage, scope: landsIn },
		ctx,
	);
	ctx.stack.delete(resolved.path);
	// A package's subtree is stripped once, at the outermost boundary: its
	// relative imports are its files too, and stripping per hop only repeats. The
	// condition wraps what it inlined, as a bundler wraps it.
	return wrapIn(entersPackage ? stripCSSComments(text) : text, wrappers);
}

/** One replacement to splice into the text: [start, end) becomes `text`. */
interface Edit {
	start: number;
	end: number;
	text: string;
}

function inlineInto(css: string, frame: Frame, ctx: InlineContext): string {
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
			const { end } = statement;
			if (nestedReference) {
				edits.push({ start, end, text: "" });
				return end;
			}
			const prelude = readImportPrelude(css.slice(nameEnd, statement.preludeEnd));
			const text = prelude === null ? null : replacementFor(prelude, frame, ctx);
			if (text !== null) edits.push({ start, end, text });
			return end;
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

/** What was found, as the result says it. */
function resultOf(
	css: string,
	{ diagnostics, resolved, unread }: Pick<InlineContext, "diagnostics" | "resolved" | "unread">,
): InlineImportsResult {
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
	const ctx: InlineContext = {
		resolve,
		maxDepth: maxDepth ?? DEFAULT_MAX_DEPTH,
		maxBytes: maxBytes ?? MAX_DIRECTIVE_INPUT_SIZE,
		diagnostics: [],
		resolved: [],
		unread: [],
		stack: new Set(from === undefined ? [] : [from]),
		visited: new Map(from === undefined ? [] : [[from, new Set([TOP_SCOPE])]]),
		bytes: 0,
		exhausted: false,
	};
	const out = inlineInto(css, { from, depth: 0, inPackage: false, scope: TOP_SCOPE }, ctx);
	return resultOf(out, ctx);
}

// ---------------------------------------------------------------------------
// The at-rules a conditioned import is inlined inside
// ---------------------------------------------------------------------------

/** One at-rule a conditioned import is inlined inside: `@layer base`, `@media screen`. */
interface ConditionWrapper {
	readonly name: "media" | "supports" | "layer";
	readonly params: string;
}

/** The call named `name` at the start of `text`: what it holds, and what follows it. */
function leadingCall(text: string, name: string): { inside: string; rest: string } | null {
	const call = callAt(text, 0);
	if (call === null || call.name !== name) return null;
	return {
		inside: call.inner,
		rest: trimCSSWhitespaceStart(text.slice(call.end)),
	};
}

/**
 * The at-rules an `@import`'s condition spells, outermost first — what
 * postcss-import, and so Vite, wrap an inlined file in. The grammar is CSS
 * Cascade 5's: `layer` or `layer(<name>)`, then `supports(<condition>)`, then a
 * media query list, each optional and in that order. `supports(display: grid)`
 * becomes `@supports (display: grid)`, parens added the way postcss-import adds
 * them, and a bare `layer` an anonymous `@layer`. The media query list is
 * outermost and the layer innermost, which is postcss-import's nesting.
 */
function conditionWrappers(condition: string): ConditionWrapper[] {
	let rest = condition;
	let layer: string | null = null;
	const layerCall = leadingCall(rest, "layer");
	if (layerCall !== null) {
		layer = layerCall.inside;
		rest = layerCall.rest;
	} else if (keyword(rest.slice(0, nameEnd(rest, 0))) === "layer") {
		layer = "";
		rest = trimCSSWhitespaceStart(rest.slice("layer".length));
	}
	let supports: string | null = null;
	const supportsCall = leadingCall(rest, "supports");
	if (supportsCall !== null) {
		supports = supportsCall.inside;
		rest = supportsCall.rest;
	}
	const wrappers: ConditionWrapper[] = [];
	if (rest !== "") wrappers.push({ name: "media", params: rest });
	if (supports !== null) wrappers.push({ name: "supports", params: `(${supports})` });
	if (layer !== null) wrappers.push({ name: "layer", params: layer });
	return wrappers;
}

/** A wrapper as the at-rule it opens: `@layer base`, `@media screen`. */
function openingOf({ name, params }: ConditionWrapper): string {
	return `@${name}${params === "" ? "" : ` ${params}`}`;
}

/** `text` inside the at-rules a condition spells, outermost first. */
function wrapIn(text: string, wrappers: readonly ConditionWrapper[]): string {
	return wrappers.reduceRight((inner, wrapper) => wrapBlock(openingOf(wrapper), inner), text);
}
