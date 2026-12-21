/**
 * What a reader makes of the entries it does not take: {@link wellFormed} is
 * where a reader says it, each stating a {@link MalformedPolicy} and looping
 * over the two shapes it does take; {@link namedEntries} and
 * {@link keyedEntries} are the loops a body of names reads its entries by; and
 * the policies the bodies share.
 */

import { type Diagnostic, diagnostic } from "../../diagnostics.js";
import type { Report } from "../../report.js";
import { acceptsKey, atEntry, type BodyReport, excerpt } from "../report.js";
import type {
	DeclarationEntry,
	BlockedEntry,
	BlockEntry,
	UnclosedEntry,
	UnclosedTextEntry,
	ScannedEntry,
	EntryKind,
	EntryOfKind,
	EntrySpan,
} from "./scan.js";
import { isKeyed, nameOf } from "./scan.js";
import { isCustomPropertyName } from "../../css/names.js";

/**
 * RI-1054 for a `name: initial` where nothing can be removed: a body of
 * options, a `@font` slot or face. `where` is the body as the message names
 * it after the `@` — `fluid`, `color dark`, `font slot "sans"`.
 */
export function removalRefused(where: string, key: string): Diagnostic {
	return diagnostic(
		"RI-1054",
		`@${where} takes no removals. "${key}: initial" is neither a value ${key} can take nor a token to remove. The entry was ignored.`,
	);
}

/**
 * What a reader makes of one malformed entry: what it says, and the declaration
 * it reads in the entry's place. Neither: it drops the entry in silence.
 */
export interface MalformedReading {
	readonly say?: Diagnostic;
	readonly read?: DeclarationEntry;
}

/**
 * The kinds a reader does not take as they stand: every kind but a
 * declaration and a `name { … }` block. `blocked` is `key: value { … }`,
 * `stray` text with no colon and no block, `unclosed` a declaration whose
 * block never closes, `unclosed-text` colon-less text whose block never
 * closes, and `removal` a `key: initial` in a block the resolver did not take
 * the removals out of.
 */
export type MalformedKind = Exclude<EntryKind, "block" | "declaration">;

/** What a reader makes of each {@link MalformedKind}, keyed by the kind itself. */
export type KindPolicy = {
	readonly [K in MalformedKind]: (entry: EntryOfKind<K>) => MalformedReading;
};

/**
 * What a reader makes of each entry that is neither a declaration with a value
 * nor a `name { … }` block. One screen per reader, so a gap in what is reported
 * is a line someone wrote, and a reader added later has to answer each of them.
 *
 * One answer per {@link MalformedKind}, so a kind added to the scan does not
 * compile until every reader answers it, and one more, `empty`, for `key: ;`.
 * That is a declaration, not a kind of its own: every reader past the policy
 * (a slot's value, `@animate`'s `animation`) meets it as the declaration it is.
 */
export type MalformedPolicy = KindPolicy & {
	readonly empty: (entry: DeclarationEntry) => MalformedReading;
};

/**
 * What `policy` makes of `entry`, looked up by its kind: a lookup, not a
 * switch, since the policy is keyed by the kinds themselves. The cast is the
 * one TypeScript needs: it does not reduce an `EntryOfKind<K>`'s kind to `K`
 * while `K` is open, though it is exactly `K`.
 */
export function readingOf<K extends MalformedKind>(
	policy: { readonly [P in K]: (entry: EntryOfKind<P>) => MalformedReading },
	entry: EntryOfKind<K>,
): MalformedReading {
	const kind = (entry as ScannedEntry).kind as K;
	return policy[kind](entry);
}

/** A declaration in place of an entry that states a key and a value, to read the value without what is wrong with it. */
export function asDeclaration(
	entry: EntrySpan & { readonly key: string; readonly value: string },
): DeclarationEntry {
	const { key, value, start, end, at } = entry;
	return { kind: "declaration", key, value, start, end, at };
}

/** The reading that takes an entry's key and value as the declaration they state, in silence. */
export function readAsDeclaration(
	entry: EntrySpan & { readonly key: string; readonly value: string },
): MalformedReading {
	return { read: asDeclaration(entry) };
}

/**
 * The entries a reader takes, in order: what `policy` says of every other goes
 * to `report`, scoped to the entry it is about ({@link atEntry}).
 */
export function* wellFormed(
	entries: Iterable<ScannedEntry>,
	policy: MalformedPolicy,
	report: Report,
): Generator<DeclarationEntry | BlockEntry, void, undefined> {
	for (const entry of entries) {
		if (entry.kind === "block" || (entry.kind === "declaration" && entry.value !== "")) {
			yield entry;
			continue;
		}
		const reading = entry.kind === "declaration" ? policy.empty(entry) : readingOf(policy, entry);
		const read = applyReading(reading, report, entry.at);
		if (read !== undefined) yield read;
	}
}

/**
 * Say what a reading says, scoped to the entry at `at` ({@link atEntry}), and
 * give back the declaration it reads in the entry's place, if any.
 */
export function applyReading(
	reading: MalformedReading,
	report: Report,
	at: EntrySpan["at"],
): DeclarationEntry | undefined {
	if (reading.say !== undefined) atEntry(report, at).report(reading.say);
	return reading.read;
}

/** Where a `{ … }` block stood that the body's grammar does not take — RI-1053. */
function leftoverBlock(
	directive: string,
	entry: BlockEntry | UnclosedEntry | UnclosedTextEntry | BlockedEntry,
): Diagnostic {
	if (isKeyed(entry)) {
		return diagnostic(
			"RI-1053",
			`@${directive} entry "${entry.key}" is followed by a { … } block, which @${directive} doesn't take. The entry was skipped.`,
		);
	}
	return diagnostic(
		"RI-1053",
		`@${directive} holds a "${entry.kind === "block" ? entry.written : entry.text} { … }" block, which @${directive} doesn't take. The block was skipped.`,
	);
}

/**
 * RI-1035 for text in a body of names that states no key. Reported about its
 * entry, it spans the entry (report.ts's `ENTRY_PRECISE`), so a
 * `ri-disable-next-line` above it reaches it.
 */
function strayEntry(directive: string, text: string): Diagnostic {
	return diagnostic(
		"RI-1035",
		`@${directive} holds "${excerpt(text)}" with no key and value, so it defines nothing. Write \`name: value;\`, or \`name: initial;\` to remove a token. The text was skipped.`,
	);
}

/** RI-1056 for a key with nothing after its colon. Reported about its entry, it spans the entry. */
export function emptyEntry(directive: string, key: string): Diagnostic {
	return diagnostic(
		"RI-1056",
		`@${directive} entry "${key}" has no value. Give it one, or delete it. The entry was skipped.`,
	);
}

/** What a flat body says of every malformed entry; a reader states only where it differs. */
export function flatPolicy(report: BodyReport): MalformedPolicy {
	const { directive } = report;
	return {
		blocked: (entry) => ({ say: leftoverBlock(directive, entry) }),
		stray: (entry) => ({ say: strayEntry(directive, entry.text) }),
		unclosed: (entry) => ({ say: leftoverBlock(directive, entry) }),
		"unclosed-text": (entry) => ({ say: leftoverBlock(directive, entry) }),
		empty: (entry) => ({ say: emptyEntry(directive, entry.key) }),
		removal: (entry) => ({ say: removalRefused(directive, entry.key) }),
	};
}

/**
 * What a body of nested entries says of a malformed one — `@color`'s and
 * `@animate`'s: {@link flatPolicy}'s, except that a declaration whose block
 * never closes is read as the declaration it states, and colon-less text whose
 * block never closes is text that defines nothing.
 */
export function nestedBodyPolicy(report: BodyReport): MalformedPolicy {
	return {
		...flatPolicy(report),
		unclosed: readAsDeclaration,
		"unclosed-text": (entry) => ({ say: strayEntry(report.directive, entry.text) }),
	};
}

/** An entry of a body of names, with its name and the report scoped to it. */
export interface NamedEntry {
	readonly entry: DeclarationEntry | BlockEntry;
	readonly name: string;
	readonly about: BodyReport;
}

/**
 * The well-formed entries of a body of names — `@color`'s, `@font`'s,
 * `@animate`'s — each yielded only once its name is one the theme can hold
 * (RI-1035), so an entry's name is judged before its body is read.
 */
export function* namedEntries(
	entries: Iterable<ScannedEntry>,
	policy: MalformedPolicy,
	report: BodyReport,
): Generator<NamedEntry> {
	for (const entry of wellFormed(entries, policy, report)) {
		const about = atEntry(report, entry.at);
		const name = nameOf(entry);
		if (acceptsKey(about, name)) yield { entry, name, about };
	}
}

/**
 * The `key: value` entries of a body, filtered to those a flat body can hold.
 * It is the grammar behind every scale, and behind every body of options.
 *
 * ```
 * sm: 0.125rem;
 * md: 0.375rem;
 * ```
 *
 * Keys that would emit broken CSS are skipped (RI-1035), and so is a `{ … }`
 * block (RI-1053), each said about its entry. What is said of any other
 * malformed entry is {@link flatPolicy}'s, unless `own` says otherwise.
 */
export function keyValueEntries(
	entries: Iterable<ScannedEntry>,
	report: BodyReport,
	own?: Partial<MalformedPolicy>,
): DeclarationEntry[] {
	return keyedEntries(entries, report, own).map(({ entry }) => entry);
}

/**
 * {@link keyValueEntries}, each with the report scoped to it, for a reader
 * that says more of an entry's value. Read whole before it is handed over, so
 * what the flat body says of every entry comes before what a reader says of
 * any value.
 */
export function keyedEntries(
	entries: Iterable<ScannedEntry>,
	report: BodyReport,
	own?: Partial<MalformedPolicy>,
): { readonly entry: DeclarationEntry; readonly about: BodyReport }[] {
	const out: { readonly entry: DeclarationEntry; readonly about: BodyReport }[] = [];
	for (const entry of wellFormed(entries, { ...flatPolicy(report), ...own }, report)) {
		const about = atEntry(report, entry.at);
		if (entry.kind === "block") about.report(leftoverBlock(report.directive, entry));
		else if (acceptsKey(about, entry.key)) out.push({ entry, about });
	}
	return out;
}

/**
 * A body's entries split by a `--` prefix on the key: `[dashed, rest]`, each in
 * order. Two bodies give the prefix a meaning beside their other keys —
 * `@rounded`'s `--corner-scale` is an option among radius names, and
 * `@register`'s `--a: 0px` a property among its descriptors — and both read
 * it here.
 */
export function splitDashed<E extends { readonly key: string }>(
	entries: readonly E[],
): [dashed: E[], rest: E[]] {
	const dashed: E[] = [];
	const rest: E[] = [];
	for (const entry of entries) (isCustomPropertyName(entry.key) ? dashed : rest).push(entry);
	return [dashed, rest];
}
