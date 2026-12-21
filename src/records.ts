/**
 * Records keyed by a closed set of names: one built from its keys, and the
 * question whether a name read from text is one of a record's own keys. Each
 * is the one place its type assertion stands, so a reader that builds a
 * record from a key list, or reads one by a name it was handed, needs no cast
 * of its own.
 */

/**
 * The record holding what `make` gives for each of `keys`, under that key.
 * Exactly `keys` are its keys: the record is filled from them one by one, which
 * is what the assertion below states once for every caller.
 */
export function recordFromKeys<K extends string, V>(
	keys: readonly K[],
	make: (key: K) => V,
): Record<K, V> {
	const record = {} as Record<K, V>;
	for (const key of keys) record[key] = make(key);
	return record;
}

/**
 * Whether `key` is one of `record`'s own keys — never an inherited name such as
 * `constructor` — and so a key the record's type holds.
 */
export function isOwnKey<T extends object>(record: T, key: PropertyKey): key is keyof T {
	return Object.hasOwn(record, key);
}
