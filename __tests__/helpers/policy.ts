/**
 * A policy guard's bookkeeping, once.
 *
 * Every guard in this repository asks the same three questions of what its
 * reader found: is anything outside the rule, has a pending migration's count
 * moved, and does an exemption still match anything. A guard finds its hits
 * with the readers in `repo.ts` and hands them here, to one ledger that answers
 * the three the same way for every guard.
 *
 * - **Allowed**: a hit that is right where it stands, with the reason. One that
 *   no longer matches anything fails, so the list cannot outlive its reasons.
 * - **Pending**: a place whose hits are a migration still to make, with how
 *   many and where they are going. The count is exact either way, so a new hit
 *   cannot hide in a pending place and the list only shrinks.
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
import { importsOf } from "../../scripts/lib/imports.mjs";
import {
	callsOf,
	commentsBlanked,
	declaredNamesOf,
	literalsOf,
	membersOf,
	readRepoFile,
	repoFiles,
} from "./repo.js";

/** One thing a guard's reader found. */
export interface Hit {
	/** Where it is: a file, or a key such as `module#name` or `a.ts → b.js`. */
	readonly where: string;
	/** The code it found, which an {@link Allowed} entry can pick out. */
	readonly text?: string;
	/** The 1-based line, for the failure message. */
	readonly line?: number;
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

export interface Exemptions {
	readonly allowed?: readonly Allowed[];
	readonly pending?: readonly Pending[];
}

/** What a guard's hits break: each list is empty when the rule holds. */
export interface RuleFailures {
	/** Hits no entry covers. */
	readonly unexpected: readonly string[];
	/** Pending places whose count moved, up or down. */
	readonly recount: readonly string[];
	/** Allowed entries that match no hit. */
	readonly stale: readonly string[];
}

const describeHit = (hit: Hit) =>
	`${hit.where}${hit.line === undefined ? "" : `:${hit.line}`}${hit.text === undefined ? "" : `: ${hit.text}`}`;

const allows = (entry: Allowed, hit: Hit) =>
	entry.where === hit.where && (entry.text === undefined || (hit.text ?? "").includes(entry.text));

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

const staleOf = (allowed: readonly Allowed[], hits: readonly Hit[]): string[] =>
	allowed
		.filter((entry) => !hits.some((hit) => allows(entry, hit)))
		.map(
			(entry) =>
				`${entry.where}${entry.text === undefined ? "" : `: ${entry.text}`} (${entry.why})`,
		);

/** How `hits` stand against `exemptions`, without asserting: the kit's own tests read this. */
export function ruleFailures(hits: readonly Hit[], exemptions: Exemptions = {}): RuleFailures {
	const allowed = exemptions.allowed ?? [];
	const pending = exemptions.pending ?? [];
	checkPending(pending);

	const outside = hits.filter((hit) => !allowed.some((entry) => allows(entry, hit)));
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
	return { unexpected, recount, stale: staleOf(allowed, hits) };
}

/**
 * Holds `hits` to a rule: fails on a hit no entry covers, on a pending count
 * that moved, and on an allowed entry nothing matches. `advice` is what the
 * failure tells the author of a new hit to do instead.
 */
export function holdRule(hits: readonly Hit[], exemptions: Exemptions, advice: string): void {
	const { unexpected, recount, stale } = ruleFailures(hits, exemptions);
	expect(unexpected, advice).toEqual([]);
	expect(recount, "pending counts are exact, so the list only shrinks").toEqual([]);
	expect(stale, "allowed but no longer there: drop the entry").toEqual([]);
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
 *   one too;
 * - `code`: each match of the pattern on a line of code, comments blanked.
 */
export type CopyShape =
	| { readonly literal: string | RegExp; readonly match?: "contains" | "equals" }
	| {
			readonly call: string | RegExp;
			readonly args?: (args: readonly string[]) => boolean;
	  }
	| { readonly member: string | RegExp }
	| { readonly declares: string }
	| { readonly imports: string | RegExp }
	| { readonly code: RegExp };

/** A canonical helper, where it lives, where its copies are looked for, and the copies still to move. */
export type Canonical = CopyShape & {
	/** What a suite uses instead, as the failure names it: `"repoPath (helpers/repo.ts)"`. */
	readonly helper: string;
	/**
	 * The folder `home`, `under`, `allowed` and `pending` are read relative to,
	 * itself relative to the checkout's root; the root by default.
	 */
	readonly root?: string;
	/** The folders under `root` whose files are read; all of `root` by default. */
	readonly under?: string | readonly string[];
	/** Which files, as globs; every TypeScript module by default. */
	readonly files?: string | readonly string[];
	/** Where the helper itself lives: a copy there is the original, never a hit. */
	readonly home: string | readonly string[];
	/** Copies that stand, each with its reason; one that matches nothing fails. */
	readonly allowed?: readonly Allowed[];
	/** The copies still to move, by place: an exact count each, as {@link holdRule} holds it. */
	readonly pending?: readonly Pending[];
};

const listOf = (value: string | readonly string[] | undefined, fallback: string): string[] =>
	value === undefined ? [fallback] : typeof value === "string" ? [value] : [...value];

const calleeMatches = (call: string | RegExp, callee: string): boolean =>
	typeof call === "string" ? callee === call || callee.endsWith(`.${call}`) : call.test(callee);

const memberMatches = (member: string | RegExp, text: string): boolean =>
	typeof member === "string" ? text === member || text.endsWith(`.${member}`) : member.test(text);

/** The copies `shape` finds in one module's `text`, each with its line and code. */
export function copiesIn(
	shape: CopyShape,
	text: string,
	name: string,
): { text: string; line: number }[] {
	if ("literal" in shape) {
		const { literal, match = "contains" } = shape;
		return literalsOf(text, name).filter((written) =>
			typeof literal !== "string"
				? literal.test(written.text)
				: match === "equals"
					? written.text === literal
					: written.text.includes(literal),
		);
	}
	if ("call" in shape) {
		return callsOf(text, name)
			.filter(
				({ callee, args }) =>
					calleeMatches(shape.call, callee) && (shape.args === undefined || shape.args(args)),
			)
			.map(({ callee, args, line }) => ({ text: `${callee}(${args.join(", ")})`, line }));
	}
	if ("member" in shape) {
		return membersOf(text, name).filter((read) => memberMatches(shape.member, read.text));
	}
	if ("imports" in shape) {
		const { imports } = shape;
		const reads = (name: string) =>
			typeof imports === "string" ? name === imports : imports.test(name);
		return importsOf(text, name).flatMap(({ specifier, names, line }) =>
			names === "*"
				? []
				: names
						.filter((imported) => reads(imported.name))
						.map((imported) => ({ text: `${imported.name} from "${specifier}"`, line })),
		);
	}
	if ("declares" in shape) {
		return declaredNamesOf(text, name)
			.filter((declared) => declared.name === shape.declares)
			.map(({ name: declared, line }) => ({ text: declared, line }));
	}
	const pattern = new RegExp(
		shape.code.source,
		shape.code.flags.includes("g") ? shape.code.flags : `${shape.code.flags}g`,
	);
	return commentsBlanked(text, name)
		.split("\n")
		.flatMap((code, index) =>
			[...code.matchAll(pattern)].map((match) => ({ text: match[0], line: index + 1 })),
		);
}

/**
 * Every copy of `canonical`'s helper outside its home, as hits whose `where`
 * is the file relative to `root`.
 */
export function copiesOf(canonical: Canonical): Hit[] {
	const root = canonical.root ?? ".";
	const at = (path: string) => (root === "." ? path : path.slice(root.length + 1));
	const homes = new Set(listOf(canonical.home, ""));
	const patterns = listOf(canonical.files, "**/*.ts");
	const paths = new Set(
		listOf(canonical.under, ".").flatMap((under) =>
			repoFiles(patterns, { under: under === "." ? root : `${root}/${under}` }),
		),
	);
	return [...paths]
		.filter((path) => !homes.has(at(path)))
		.flatMap((path) =>
			copiesIn(canonical, readRepoFile(path), path).map(({ text, line }) => ({
				where: at(path),
				text,
				line,
			})),
		);
}

/**
 * Holds every copy of a canonical helper to the helper, as {@link holdRule}
 * holds a guard's hits: fails on a copy no entry covers, on a pending count
 * that moved, and on an allowed entry nothing matches.
 *
 *     holdCanonical({
 *     	helper: "ACTIVATE (helpers/test-project.ts)",
 *     	literal: ACTIVATE_TEXT,
 *     	root: "__tests__",
 *     	home: "helpers/test-project.ts",
 *     	pending: [{ where: "apply/placement.test.ts", count: 4, to: "ACTIVATE" }],
 *     });
 */
export function holdCanonical(canonical: Canonical): void {
	const { allowed, pending } = canonical;
	holdRule(copiesOf(canonical), { allowed, pending }, `use ${canonical.helper}`);
}
