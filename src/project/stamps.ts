/**
 * What an answer read, and how to tell it still holds: how something built out
 * of files is kept.
 *
 * A cache here keeps its answer with the stamp of each file it read — an mtime,
 * or `undefined` for a place it looked and found nothing — and hands the answer
 * back only while each of them still carries that stamp. {@link kept} is the
 * whole of it: the shelf, the freshness check, and the log the answer's reads
 * are stamped into as it computes, with the one stamp the shelf checks.
 *
 * The stamp is the host's to take. The Node surfaces take an mtime; an
 * editor host hands its own.
 */

/** A value that changes whenever the file at a path does, or `undefined` when there is none. */
export type Stamp = number | undefined;

/** How a host stamps a path: its mtime, or `undefined` when nothing is there. */
export type StampOf = (path: string) => Stamp;

/** An answer, with the stamp of every file it rests on — read or found missing. */
export interface Kept<T> {
	readonly value: T;
	readonly stamps: ReadonlyMap<string, Stamp>;
}

/** What an answer hears as it reads: every place it read or looked, and what no stamp covers. */
export interface ReadLog {
	/** The answer read `path`, or looked for it there and found nothing. */
	tried(path: string): void;
	/** The answer rests on something no stamp covers: a package lookup that found nothing. */
	unstampable(): void;
}

/**
 * Whether every file `kept` rests on still carries the stamp it was read at.
 * Without a way to stamp, what was kept first is what is kept: nothing can say
 * it changed.
 */
function isFresh(kept: Kept<unknown>, stamp: StampOf | undefined): boolean {
	if (stamp === undefined) return true;
	for (const [file, was] of kept.stamps) if (stamp(file) !== was) return false;
	return true;
}

/**
 * What `shelf` keeps under `key` while every file it rests on keeps its stamp —
 * else `compute`d again, its reads stamped into the log it is handed, and kept
 * unless it rests on something no stamp covers (`keepUnstampable` keeps that
 * too). The shelf is the caller's, and so is its size: a `BoundedMap` (memo.ts)
 * for one that lives as long as the process.
 */
export function kept<K, T>(
	shelf: Map<K, Kept<T>>,
	key: K,
	stamp: StampOf | undefined,
	compute: (log: ReadLog) => T,
	{ keepUnstampable = false }: { readonly keepUnstampable?: boolean } = {},
): Kept<T> {
	const known = shelf.get(key);
	if (known !== undefined && isFresh(known, stamp)) return known;
	// The first stamp of a path is the one kept: a file stamped before it was read
	// and changed after is read again, which is the safe direction.
	const stamps = new Map<string, Stamp>();
	let keep = true;
	const value = compute({
		tried(path) {
			if (!stamps.has(path)) stamps.set(path, stamp?.(path));
		},
		unstampable() {
			keep = keepUnstampable;
		},
	});
	const fresh = { value, stamps };
	if (keep) shelf.set(key, fresh);
	else shelf.delete(key);
	return fresh;
}
