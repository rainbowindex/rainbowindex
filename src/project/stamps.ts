/**
 * What an answer read, and how to tell it still holds: how `project/` keeps
 * something it built out of files.
 *
 * A cache here keeps its answer with the stamp of each file it read — an mtime,
 * or `undefined` for a place it looked and found nothing — and hands the answer
 * back only while each of them still carries that stamp. The alias reader keeps
 * its tsconfig chains that way (project/path-aliases.ts), and the project model
 * keeps a project's entry and what was read to find it (project/project.ts):
 * both through {@link keptIn}, with a {@link StampLog} taking the stamps as the
 * answer reads, and so does the scanner's safelist discovery
 * (scanner/package-discovery.ts). The scan cache stamps each source it reads
 * (scanner/scan-cache.ts), beside what a watcher vouches for.
 *
 * IO-free: the stamp is the host's to take. The Node surfaces take an mtime; an
 * editor host hands the alias reader its own.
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

/** An answer that rests on something no stamp covers, so it is not kept. */
export interface Unkept<T> {
	readonly value: T;
	readonly stamps: null;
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
 * else `compute`d again, and kept unless it rests on something no stamp covers.
 * The shelf is the caller's, and so is its size: a `BoundedMap` (memo.ts) for
 * one that lives as long as the process.
 */
export function keptIn<K, T, Computed extends Kept<T> | Unkept<T>>(
	shelf: Map<K, Kept<T>>,
	key: K,
	stamp: StampOf | undefined,
	compute: () => Computed,
): Kept<T> | Computed {
	const known = shelf.get(key);
	if (known !== undefined && isFresh(known, stamp)) return known;
	const fresher = compute();
	const { value, stamps }: Kept<T> | Unkept<T> = fresher;
	if (stamps === null) shelf.delete(key);
	else shelf.set(key, { value, stamps });
	return fresher;
}

/**
 * The stamps one answer rests on, taken as it reads. The first stamp of a path
 * is the one kept: a file stamped before it was read and changed after is read
 * again, which is the safe direction.
 */
export class StampLog {
	readonly #stamp: StampOf | undefined;
	readonly #stamps = new Map<string, Stamp>();
	#unstampable = false;

	/** `stamp` is the host's; without one, nothing is stamped and what is kept stays. */
	constructor(stamp: StampOf | undefined) {
		this.#stamp = stamp;
	}

	/** The answer read `path`, or looked for it there and found nothing. */
	tried(path: string): void {
		if (!this.#stamps.has(path)) this.#stamps.set(path, this.#stamp?.(path));
	}

	/** The answer rests on something no stamp covers: a package lookup that found nothing. */
	unstampable(): void {
		this.#unstampable = true;
	}

	/** Whether {@link unstampable} was said. */
	get stampable(): boolean {
		return !this.#unstampable;
	}

	/** Every stamp taken, in the order the answer read. */
	get stamps(): ReadonlyMap<string, Stamp> {
		return this.#stamps;
	}
}
