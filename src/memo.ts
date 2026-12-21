/**
 * The memo shapes and their cache policies: one value per key object, held
 * weakly; a map that makes room at its cap; a bounded map per key object; a
 * two-generation map that keeps its hot keys; and a value computed on its
 * first read. Each memo that computes on a miss takes the one get-or-compute
 * step, {@link getOrCreate}, so a computed `undefined` is held everywhere.
 *
 * A memo keyed on an object is only as right as that object is unchanging: a
 * key here is an object nothing mutates once it is built, a resolved theme
 * above all.
 */

/** What {@link getOrCreate} reads and writes: a `Map`, a `WeakMap`, a {@link BoundedMap}. */
export interface MemoStore<K, V> {
	get(key: K): V | undefined;
	has(key: K): boolean;
	set(key: K, value: V): unknown;
}

/**
 * The value under `key` in `store`, computed and stored the first time the key
 * is read. A computed `undefined` is stored like any other value, so it is not
 * computed again.
 */
export function getOrCreate<K, V>(store: MemoStore<K, V>, key: K, compute: (key: K) => V): V {
	let value = store.get(key);
	if (value === undefined && !store.has(key)) {
		value = compute(key);
		store.set(key, value);
	}
	return value as V;
}

/**
 * A value computed the first time it is read, and the same value after: for
 * one a module would otherwise build at load, or keep in a `let` of its own.
 * A compute that throws is tried again on the next read.
 */
export function lazy<T>(compute: () => T): () => T {
	let computed = false;
	let value: T;
	return () => {
		if (!computed) {
			value = compute();
			computed = true;
		}
		return value;
	};
}

/**
 * One value per key object, computed the first time the object is seen and
 * held weakly, so dropping the object drops what was computed for it. For a
 * value that is a pure function of an object nothing mutates.
 */
export function weakMemo<K extends object, V>(compute: (key: K) => V): (key: K) => V {
	const memo = new WeakMap<K, V>();
	return (key) => getOrCreate(memo, key, compute);
}

/**
 * A {@link BoundedMap} of at most `cap` entries per key object, made the first
 * time the object is asked for and dropped with it ({@link weakMemo}): the
 * cache for answers about an object nothing mutates — a resolved theme above
 * all — asked under keys of their own, such as class names and variants, which
 * may be unbounded.
 */
export function perThemeCache<Owner extends object, K, V>(
	cap: number,
): (owner: Owner) => BoundedMap<K, V> {
	return weakMemo(() => new BoundedMap<K, V>(cap));
}

/** How a {@link BoundedMap} makes room for a new key at its cap. */
export interface BoundedMapOptions {
	/**
	 * `"clear"`, the default, empties the map. `"oldest"` drops the one entry
	 * that was inserted first, for a cache whose entries each cost I/O to
	 * rebuild, so that losing all of them at once is the wrong answer.
	 */
	readonly evict?: "clear" | "oldest";
}

/**
 * A Map that makes room when a new key would take it past `cap`, by emptying
 * itself unless it is told to drop its oldest entry instead.
 *
 * Clearing wholesale beats an LRU's per-hit bookkeeping for most of the caches
 * this serves: their key space is unbounded (arbitrary values in class names
 * and variants make it so) while their steady-state size is the project's own
 * vocabulary, so the cap is set well above that and is reached only under
 * pathological input, where losing the whole cache once is the cheaper answer.
 * Oldest-first is still not an LRU — a hit promotes nothing — so it costs the
 * steady-state path nothing either.
 */
export class BoundedMap<K, V> extends Map<K, V> {
	readonly cap: number;
	readonly evict: "clear" | "oldest";

	constructor(cap: number, options: BoundedMapOptions = {}) {
		super();
		this.cap = cap;
		this.evict = options.evict ?? "clear";
	}

	set(key: K, value: V): this {
		if (this.size >= this.cap && !this.has(key)) {
			if (this.evict === "oldest") {
				const oldest = this.keys().next();
				if (!oldest.done) this.delete(oldest.value);
			} else {
				this.clear();
			}
		}
		return super.set(key, value);
	}

	/** The value under `key`, computed and stored the first time the key is read ({@link getOrCreate}). */
	getOrCreate(key: K, compute: (key: K) => V): V {
		return getOrCreate(this, key, compute);
	}
}

/**
 * A two-generation map (the tailwind-merge design), for a cache whose hits are
 * the steady state — `ri()` runs per component per render — so a hit in the
 * current generation costs one `Map.get`, with none of the delete/re-insert
 * churn of a Map-order LRU. When the current generation fills it becomes the
 * previous one and a fresh Map starts; a hit on a previous entry promotes it
 * into the current one, so hot keys survive the swap while cold keys age out
 * with the dropped generation. Holds at most about twice `perGeneration`.
 *
 * Neither of {@link BoundedMap}'s policies keeps the hot keys through a swap,
 * and promoting on a hit is the point here.
 */
export class GenerationalMap<K, V> {
	private current = new Map<K, V>();
	private previous = new Map<K, V>();
	// Assigned in the body rather than as a parameter property, which Node's
	// type stripping cannot run: the generators load this module as it is.
	private readonly perGeneration: number;

	constructor(perGeneration: number) {
		this.perGeneration = perGeneration;
	}

	get(key: K): V | undefined {
		const hit = this.current.get(key);
		if (hit !== undefined) return hit;
		const promoted = this.previous.get(key);
		if (promoted !== undefined) this.set(key, promoted);
		return promoted;
	}

	set(key: K, value: V): void {
		this.current.set(key, value);
		if (this.current.size >= this.perGeneration) {
			this.previous = this.current;
			this.current = new Map();
		}
	}

	get size(): number {
		return this.current.size + this.previous.size;
	}

	clear(): void {
		this.current.clear();
		this.previous.clear();
	}
}

/**
 * `fn`, remembering its last call: asked again with the same arguments (each
 * `===` the last), it answers what it answered then, and any other call
 * replaces what it remembers. For a reader asked about one input many times
 * in a row — an editor's checks of the file in front of the author — where a
 * keyed memo would keep every file it was ever asked about.
 */
export function lastOf<A extends readonly unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
	let last: { readonly args: A; readonly result: R } | null = null;
	return (...args: A): R => {
		const same =
			last !== null &&
			last.args.length === args.length &&
			last.args.every((arg, index) => arg === args[index]);
		if (!same || last === null) last = { args, result: fn(...args) };
		return last.result;
	};
}
