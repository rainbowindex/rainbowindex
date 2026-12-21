/**
 * A policy guard's bookkeeping, once.
 *
 * Every guard in this repository asks the same questions of what its reader
 * found: is anything outside the rule, has a pending migration's count moved,
 * does an exemption still match anything, and did the reader find anything at
 * all. A guard finds its hits with the checkout's readers (repo.ts,
 * module-source.ts, module-graph.ts) and hands them here, to one ledger that
 * answers them the same way for every guard.
 *
 * - **Scope**: a file, or every file under a folder, that the rule does not
 *   cover, with the reason. One that holds nothing the guard looked at fails.
 * - **Allowed**: a hit that is right where it stands, with the reason. One that
 *   no longer matches anything fails, so the list cannot outlive its reasons.
 * - **Pending**: a place whose hits are a migration still to make, with how
 *   many and where they are going. The count is exact either way, so a new hit
 *   cannot hide in a pending place and the list only shrinks.
 * - **Known**: a hit the reader must find. A reader that finds nothing passes
 *   every rule, so a guard names what it must see rather than a count.
 *
 * A canonical helper — a constant, a reader, a kit wrapper that is declared
 * "the one place" for something — is held by {@link holdCanonical}, which
 * finds the copies itself. It reads by *containment*: a written string that
 * holds the helper's text anywhere, a call or member access of a given shape,
 * a local declaration under the helper's name, a line of code matching a
 * pattern. An exact-match guard sees only the copies written exactly as the
 * helper is, and the common copy is the helper's value at the head of a longer
 * one. The copies it finds go to the same ledger as any guard's hits, so its
 * pending counts are exact too.
 */

import { expect } from "vitest";
import { importsOf } from "./imports.js";
import {
	callsOf,
	commentsBlanked,
	declaredNamesOf,
	literalsOf,
	membersOf,
	projectionsOf,
} from "./module-source.js";
import { posixRelative } from "./paths.js";
import { readRepoFile, repoFiles } from "./repo.js";

/** One thing a guard's reader found. */
export interface Hit {
	/** Where it is: a file, or a key such as `module#name` or `a.ts → b.js`. */
	readonly where: string;
	/** The code it found, which an {@link Allowed} entry can pick out. */
	readonly text?: string;
	/** The 1-based line, for the failure message. */
	readonly line?: number;
}

/**
 * A place a rule does not cover, and why: every hit whose `where` is `under`,
 * or lies under it as a folder (`"scanner/"`, or `"scanner"`, holds
 * `scanner/x.ts`).
 */
export interface Scope {
	readonly under: string;
	readonly why: string;
}

/** A hit that stands, and why. Without `text`, every hit at `where`. */
export interface Allowed {
	readonly where: string;
	/** Text the hit's code contains. */
	readonly text?: string;
	readonly why: string;
}

/** A place whose hits are still to move: exactly how many, and where to. */
export interface Pending {
	readonly where: string;
	readonly count: number;
	readonly to: string;
}

/** A hit the reader must find: its `where`, or a `where` and text its code contains. */
export type Known = string | { readonly where: string; readonly text?: string };

export interface Exemptions {
	readonly scope?: readonly Scope[];
	readonly allowed?: readonly Allowed[];
	readonly pending?: readonly Pending[];
	/** Hits the reader must find, exempt or not: the guard's floor. */
	readonly known?: readonly Known[];
}

/** What a guard's hits break: each list is empty when the rule holds. */
export interface RuleFailures {
	/** Hits no entry covers. */
	readonly unexpected: readonly string[];
	/** Pending places whose count moved, up or down. */
	readonly recount: readonly string[];
	/** Allowed entries that match no hit, and scopes that hold nothing looked at. */
	readonly stale: readonly string[];
	/** Known hits the reader did not find. */
	readonly missing: readonly string[];
}

const describeHit = (hit: Hit) =>
	`${hit.where}${hit.line === undefined ? "" : `:${hit.line}`}${hit.text === undefined ? "" : `: ${hit.text}`}`;

/** Whether `hit` is the one `entry` names: the same place, its code containing the entry's text. */
const names = (entry: { readonly where: string; readonly text?: string }, hit: Hit) =>
	entry.where === hit.where && (entry.text === undefined || (hit.text ?? "").includes(entry.text));

const holds = (scope: Scope, place: string) =>
	place === scope.under ||
	place.startsWith(scope.under.endsWith("/") ? scope.under : `${scope.under}/`);

const knownAsEntry = (known: Known) => (typeof known === "string" ? { where: known } : known);

/** The known hits `found` lacks, as a failure prints them. */
function missingOf(found: readonly Hit[], known: readonly Known[]): string[] {
	return known
		.map(knownAsEntry)
		.filter((entry) => !found.some((hit) => names(entry, hit)))
		.map((entry) => `${entry.where}${entry.text === undefined ? "" : `: ${entry.text}`}`);
}

/** A pending list a guard cannot stand on throws: a place listed twice, a count below one. */
function checkPending(pending: readonly Pending[]): void {
	const twice = pending.filter(
		(entry, i) => pending.findIndex((p) => p.where === entry.where) !== i,
	);
	if (twice.length > 0) {
		throw new Error(
			`pending lists ${twice.map((p) => p.where).join(", ")} twice: merge the entries`,
		);
	}
	const below = pending.filter((entry) => !Number.isInteger(entry.count) || entry.count < 1);
	if (below.length > 0) {
		throw new Error(
			`pending ${below.map((p) => p.where).join(", ")}: a count is a whole number of hits, at least 1`,
		);
	}
}

function staleOf(
	{ scope = [], allowed = [] }: Exemptions,
	hits: readonly Hit[],
	looked: readonly string[],
): string[] {
	return [
		...scope
			.filter((entry) => !looked.some((place) => holds(entry, place)))
			.map((entry) => `${entry.under} (${entry.why})`),
		...allowed
			.filter((entry) => !hits.some((hit) => names(entry, hit)))
			.map(
				(entry) =>
					`${entry.where}${entry.text === undefined ? "" : `: ${entry.text}`} (${entry.why})`,
			),
	];
}

/**
 * How `hits` stand against `exemptions`, without asserting: the kit's own
 * tests read this. `looked` is every place the guard read, which a scope must
 * hold one of; the hits' own places by default.
 */
export function ruleFailures(
	hits: readonly Hit[],
	exemptions: Exemptions = {},
	looked: readonly string[] = hits.map((hit) => hit.where),
): RuleFailures {
	const scope = exemptions.scope ?? [];
	const allowed = exemptions.allowed ?? [];
	const pending = exemptions.pending ?? [];
	checkPending(pending);

	const outside = hits.filter(
		(hit) =>
			!scope.some((entry) => holds(entry, hit.where)) &&
			!allowed.some((entry) => names(entry, hit)),
	);
	const pendingAt = new Set(pending.map((entry) => entry.where));
	const unexpected = outside.filter((hit) => !pendingAt.has(hit.where)).map(describeHit);
	const recount = pending.flatMap((entry) => {
		const now = outside.filter((hit) => hit.where === entry.where);
		if (now.length === entry.count) return [];
		const lines = now.flatMap((hit) => (hit.line === undefined ? [] : [hit.line]));
		return [
			`${entry.where}: ${now.length} found, ${entry.count} pending (to ${entry.to}) — ` +
				(now.length > entry.count
					? `move the new one${lines.length > 0 ? ` (line ${lines.join(", ")})` : ""} instead`
					: "lower the count"),
		];
	});
	return {
		unexpected,
		recount,
		stale: staleOf(exemptions, hits, looked),
		missing: missingOf(hits, exemptions.known ?? []),
	};
}

const MISSING = "the reader no longer finds these, so the rule may be reading nothing";

function expectHeld({ unexpected, recount, stale, missing }: RuleFailures, advice: string): void {
	expect(missing, MISSING).toEqual([]);
	expect(unexpected, advice).toEqual([]);
	expect(recount, "pending counts are exact, so the list only shrinks").toEqual([]);
	expect(stale, "exempt but no longer there: drop the entry").toEqual([]);
}

/**
 * Holds `hits` to a rule: fails on a hit no entry covers, on a pending count
 * that moved, on an exemption nothing matches, and on a known hit the reader
 * did not find. `advice` is what the failure tells the author of a new hit to
 * do instead.
 */
export function holdRule(hits: readonly Hit[], exemptions: Exemptions, advice: string): void {
	expectHeld(ruleFailures(hits, exemptions), advice);
}

/**
 * Holds a reader that no ledger rules on to what it must find: fails when a
 * known hit is not among `found` (a place, or a hit). The floor of a guard
 * whose rule is an assertion of its own.
 *
 *     holdKnown(BYTE_COMPARED, ["public-api.txt"]);
 */
export function holdKnown(found: Iterable<Hit | string>, known: readonly Known[]): void {
	const hits = [...found].map((hit) => (typeof hit === "string" ? { where: hit } : hit));
	expect(missingOf(hits, known), MISSING).toEqual([]);
}

/**
 * What a canonical helper replaces, as a suite would write it — one of:
 *
 * - `literal`: a written string (literal, template text) that contains the
 *   text — or, with `match: "equals"`, is exactly it — or matches the pattern;
 * - `call`: a call whose callee is the name, or ends in `.name`, or matches
 *   the pattern, and whose arguments' code `args` accepts when given;
 * - `member`: a property access whose code ends in `.member` (or is it), or
 *   matches the pattern;
 * - `declares`: a binding the module declares under the name;
 * - `imports`: an import that reads the name, by the exporting module's own
 *   name, so an alias (`import { a as b }`) or a namespace read (`ns.a`) is
 *   one too; with `from`, only from a specifier it matches;
 * - `code`: each match of the pattern on a line of code, comments blanked; with
 *   `line`, each line it matches, once, the hit's text the trimmed line;
 * - `takes`: a property taken straight off the result of a call to `from`
 *   (matched as `call` matches a callee) — `from(…).takes`, or
 *   `{ takes } = from(…)` destructured without any of `unread`, the fields
 *   that say what the call reported.
 */
export type CopyShape =
	| { readonly literal: string | RegExp; readonly match?: "contains" | "equals" }
	| {
			readonly call: string | RegExp;
			readonly args?: (args: readonly string[]) => boolean;
	  }
	| { readonly member: string | RegExp }
	| { readonly declares: string }
	| { readonly imports: string | RegExp; readonly from?: RegExp }
	| { readonly code: RegExp; readonly line?: true }
	| {
			readonly takes: string;
			readonly from: string | RegExp;
			readonly unread: readonly string[];
	  };

/** A canonical helper, where it lives, where its copies are looked for, and what they are held to. */
export type Canonical = CopyShape &
	Exemptions & {
		/** What a suite uses instead, as the failure names it: `"repoPath (helpers/checkout/repo.ts)"`. */
		readonly helper: string;
		/**
		 * The folder `home`, `under` and every exemption are read relative to,
		 * itself relative to the checkout's root; the root by default.
		 */
		readonly root?: string;
		/** The folders under `root` whose files are read; all of `root` by default. */
		readonly under?: string | readonly string[];
		/** Which files, as globs; every TypeScript module by default. */
		readonly files?: string | readonly string[];
		/** Where the helper itself lives: a copy there is the original, never a hit. */
		readonly home: string | readonly string[];
	};

/** One copy a shape finds in a module: its code, and the line it starts on. */
export interface Copy {
	readonly text: string;
	readonly line: number;
}

const listOf = (value: string | readonly string[]): string[] =>
	typeof value === "string" ? [value] : [...value];

const nameMatches = (wanted: string | RegExp, written: string): boolean =>
	typeof wanted === "string"
		? written === wanted || written.endsWith(`.${wanted}`)
		: wanted.test(written);

const named = (wanted: string | RegExp, name: string): boolean =>
	typeof wanted === "string" ? name === wanted : wanted.test(name);

/** The kinds of {@link CopyShape}, each by the one key that names it. */
const SHAPE_KINDS = ["literal", "call", "member", "declares", "imports", "code", "takes"] as const;
type ShapeKind = (typeof SHAPE_KINDS)[number];
type ShapeOf<K extends ShapeKind> = Extract<CopyShape, Record<K, unknown>>;

/** How each kind of shape finds its copies in one module's text. */
const FIND: {
	readonly [K in ShapeKind]: (shape: ShapeOf<K>, text: string, name: string) => Copy[];
} = {
	literal: ({ literal, match = "contains" }, text, name) =>
		literalsOf(text, name).filter((written) =>
			typeof literal !== "string"
				? literal.test(written.text)
				: match === "equals"
					? written.text === literal
					: written.text.includes(literal),
		),
	call: (shape, text, name) =>
		callsOf(text, name)
			.filter(
				({ callee, args }) =>
					nameMatches(shape.call, callee) && (shape.args === undefined || shape.args(args)),
			)
			.map(({ callee, args, line }) => ({ text: `${callee}(${args.join(", ")})`, line })),
	member: ({ member }, text, name) =>
		membersOf(text, name).filter((read) => nameMatches(member, read.text)),
	declares: ({ declares }, text, name) =>
		declaredNamesOf(text, name)
			.filter((declared) => declared.name === declares)
			.map(({ name: declared, line }) => ({ text: declared, line })),
	imports: ({ imports, from }, text, name) =>
		importsOf(text, name).flatMap(({ specifier, names, line }) =>
			names === "*" || (from !== undefined && !from.test(specifier))
				? []
				: names
						.filter((imported) => named(imports, imported.name))
						.map((imported) => ({ text: `${imported.name} from "${specifier}"`, line })),
		),
	code: ({ code, line: whole }, text, name) => {
		const pattern = new RegExp(code.source, code.flags.replace(/[gy]/g, ""));
		const every = new RegExp(code.source, `${pattern.flags}g`);
		return commentsBlanked(text, name)
			.split("\n")
			.flatMap((written, index) =>
				whole
					? pattern.test(written)
						? [{ text: written.trim(), line: index + 1 }]
						: []
					: [...written.matchAll(every)].map((match) => ({ text: match[0], line: index + 1 })),
			);
	},
	takes: ({ takes, from, unread }, text, name) =>
		projectionsOf(text, name)
			.filter(
				(taken) =>
					nameMatches(from, taken.callee) &&
					taken.takes.includes(takes) &&
					!taken.takes.some((field) => field === "..." || unread.includes(field)),
			)
			.map(({ text: written, line }) => ({ text: written, line })),
};

/** The copies `shape` finds in one module's `text`, each with its line and code. */
export function copiesIn(shape: CopyShape, text: string, name: string): Copy[] {
	const kinds = SHAPE_KINDS.filter((kind) => kind in shape);
	if (kinds.length !== 1) {
		throw new Error(
			`a copy shape names one kind of ${SHAPE_KINDS.join(", ")}: this names ${kinds.length}`,
		);
	}
	const [kind] = kinds;
	return FIND[kind](shape as never, text, name);
}

/**
 * What `canonical` reads: every file its copies are looked for in, home
 * included, and the copies outside its home, each as a hit, both named
 * relative to `root`.
 */
function readingOf(canonical: Canonical): { looked: string[]; hits: Hit[] } {
	const root = canonical.root ?? ".";
	const patterns = listOf(canonical.files ?? "**/*.ts");
	const paths = new Set(
		listOf(canonical.under ?? ".").flatMap((under) =>
			repoFiles(patterns, { under: under === "." ? root : `${root}/${under}` }),
		),
	);
	const files = [...paths].map((path) => ({ path, where: posixRelative(root, path) }));
	const homes = new Set(listOf(canonical.home));
	const hits = files
		.filter(({ where }) => !homes.has(where))
		.flatMap(({ path, where }) =>
			copiesIn(canonical, readRepoFile(path), path).map(({ text, line }) => ({
				where,
				text,
				line,
			})),
		);
	return { looked: files.map(({ where }) => where), hits };
}

/**
 * Every copy of `canonical`'s helper outside its home, as hits whose `where`
 * is the file relative to `root`.
 */
export function copiesOf(canonical: Canonical): Hit[] {
	return readingOf(canonical).hits;
}

/**
 * Holds every copy of a canonical helper to the helper, as {@link holdRule}
 * holds a guard's hits: fails on a copy no entry covers, on a pending count
 * that moved, on an exemption nothing matches — a scope holding no file the
 * helper's copies are looked for in — and on a known copy no longer found.
 *
 *     holdCanonical({
 *     	helper: "ACTIVATE (helpers/fs/test-project.ts)",
 *     	literal: ACTIVATE_TEXT,
 *     	root: "__tests__",
 *     	home: "helpers/fs/test-project.ts",
 *     	pending: [{ where: "apply/placement.test.ts", count: 4, to: "ACTIVATE" }],
 *     });
 */
export function holdCanonical(canonical: Canonical): void {
	const { looked, hits } = readingOf(canonical);
	expectHeld(ruleFailures(hits, canonical, looked), `use ${canonical.helper}`);
}
