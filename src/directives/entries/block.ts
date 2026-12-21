/**
 * A nested `name { … }` block's entries, read into the slots it reserves and
 * the rest: one reader for the blocks that share the shape — a `@color`
 * entry, a `@font` slot and a face — so a slot written twice, after a block,
 * or in a block that never closes is read by one rule, and a block that states
 * no required slot is said of by one rule.
 */

import type { Diagnostic } from "../../diagnostics.js";
import type { Report } from "../../report.js";
import { isKeyed, type ScannedEntry } from "./scan.js";
import { applyReading, type KindPolicy, readAsDeclaration, readingOf } from "./policy.js";

/**
 * What a nested `name { … }` block reserves: the slots it states by a key of
 * their own — a `@color` entry's value, a `@font` slot's family and source, a
 * face's source — and what it makes of a slot written in a malformed shape.
 */
export interface EntryBlockSpec<S extends string> {
	/** Each slot by the keys that state it: `value: ["ramp", "value"]` — two names for one slot. */
	readonly slots: { readonly [K in S]: readonly string[] };
	/**
	 * What a slot's key followed by a `{ … }` block, or by one that never
	 * closes, says, and whether its value is read. Left out, either is read as
	 * the declaration it states, in silence.
	 */
	readonly malformed?: Partial<SlotPolicy>;
}

/** What a slot's key in a malformed shape reads as: the two kinds that state a key and a value besides a declaration. */
type SlotPolicy = Pick<KindPolicy, "blocked" | "unclosed">;

/** A slot's key in either malformed shape, read as the declaration it states, in silence. */
const READ_SLOT: SlotPolicy = { blocked: readAsDeclaration, unclosed: readAsDeclaration };

/** A nested block, read: the value of each slot it states, the last one winning, and every other entry. */
export interface EntryBlock<S extends string> {
	readonly slots: { readonly [K in S]?: string };
	/** Every entry that states no slot, in order, for the reader's own policy and options. */
	readonly rest: readonly ScannedEntry[];
	/**
	 * Whether the block states anything besides its slots, read or not: what
	 * `@color` asks of an entry whose value takes no options. A removal of a
	 * slot's key states nothing.
	 */
	readonly stated: boolean;
}

/**
 * Read a nested `name { … }` block's entries into the slots `spec` reserves
 * and the rest. What the rest holds — options, a slot's body, a face's
 * descriptors — is the caller's, through its own policy.
 */
function readEntryBlock<S extends string>(
	entries: Iterable<ScannedEntry>,
	spec: EntryBlockSpec<S>,
	report: Report,
): EntryBlock<S> {
	const slotOf = new Map<string, S>();
	for (const slot in spec.slots) for (const key of spec.slots[slot]) slotOf.set(key, slot);
	const slots: { [K in S]?: string } = {};
	const rest: ScannedEntry[] = [];
	let stated = false;
	const malformed: SlotPolicy = { ...READ_SLOT, ...spec.malformed };
	for (const entry of entries) {
		const slot = isKeyed(entry) ? slotOf.get(entry.key) : undefined;
		if (!isKeyed(entry) || slot === undefined) {
			rest.push(entry);
			if (entry.kind !== "removal" || !slotOf.has(entry.key)) stated = true;
			continue;
		}
		const reading = entry.kind === "declaration" ? { read: entry } : readingOf(malformed, entry);
		const read = applyReading(reading, report, entry.at);
		if (read !== undefined) slots[slot] = read.value;
	}
	return { slots, rest, stated };
}

/**
 * A nested entry's block: the slots it reserves, and the one of them it cannot
 * do without — a colour's value, a slot's family, a face's source.
 */
export interface NestedEntrySpec<S extends string> extends EntryBlockSpec<S> {
	readonly required: {
		readonly slot: S;
		/** The slot's value as the entry holds it, or "" for one it cannot hold. */
		readonly read?: (written: string) => string;
		/** What is said of an entry whose required slot is missing or reads as nothing. */
		readonly missing: () => Diagnostic;
	};
}

/** A nested entry, read: its block, and the value of its required slot. */
export interface NestedEntry<S extends string> extends EntryBlock<S> {
	readonly required: string;
}

/**
 * Read a nested entry's block by `spec`, then its required slot — null, having
 * said so, for an entry that states none. `rest`, when given, reads the
 * entries that state no slot before the required slot is asked for, so what it
 * says of them is said whether or not the entry stands.
 */
export function readNestedEntry<S extends string>(
	entries: Iterable<ScannedEntry>,
	spec: NestedEntrySpec<S>,
	report: Report,
	rest?: (rest: readonly ScannedEntry[]) => void,
): NestedEntry<S> | null {
	const block = readEntryBlock(entries, spec, report);
	rest?.(block.rest);
	const { slot, read, missing } = spec.required;
	const written = block.slots[slot];
	const required = written === undefined ? "" : (read?.(written) ?? written);
	if (required !== "") return { ...block, required };
	report.report(missing());
	return null;
}
