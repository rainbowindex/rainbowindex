import type { Report } from "../../report.js";
import type { ScannedEntry } from "./scan.js";
import {
	applyReading,
	declarationOf,
	type MalformedReading,
	type MalformedPolicy,
	asDeclaration,
} from "./policy.js";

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
	readonly malformed?: Partial<Pick<MalformedPolicy, "blocked" | "unclosed">>;
}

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
 * and the rest: one reader for the three blocks that share the shape, so a
 * slot written twice, after a block, or in a block that never closes is read
 * by one rule. What the rest holds — options, a slot's body, a face's
 * descriptors — is the caller's, through its own policy.
 */
export function readEntryBlock<S extends string>(
	entries: Iterable<ScannedEntry>,
	spec: EntryBlockSpec<S>,
	report: Report,
): EntryBlock<S> {
	const slotOf = new Map<string, S>();
	for (const slot in spec.slots) for (const key of spec.slots[slot]) slotOf.set(key, slot);
	const slots: { [K in S]?: string } = {};
	const rest: ScannedEntry[] = [];
	let stated = false;
	for (const entry of entries) {
		const declared = declarationOf(entry);
		const slot = declared === null ? undefined : slotOf.get(declared.key);
		if (declared === null || slot === undefined) {
			rest.push(entry);
			if (entry.kind !== "removal" || !slotOf.has(entry.key)) stated = true;
			continue;
		}
		const reading: MalformedReading =
			declared.kind === "blocked"
				? (spec.malformed?.blocked?.(declared) ?? { read: asDeclaration(declared) })
				: declared.kind === "unclosed"
					? (spec.malformed?.unclosed?.(declared) ?? { read: asDeclaration(declared) })
					: { read: declared };
		const read = applyReading(reading, report, entry.at);
		if (read !== undefined) slots[slot] = read.value;
	}
	return { slots, rest, stated };
}
