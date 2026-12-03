/**
 * The memo shapes the engine, the compile pipeline and `ri()` share — the one
 * home of a cache policy: one value per key object, held weakly; a map that
 * makes room at its cap; and a two-generation map that keeps its hot keys.
 *
 * The theme-keyed memos rest on one contract: a resolved theme object is never
 * mutated after it is built, and a rebuild that reads byte-identical CSS gets
 * the same object back. That contract has one home, the paragraph above
 * `analyzeProjectCSSMemo` in compile/analyze.ts; every cache here is keyed on
 * it and none restates it.
 */

/**
 * One value per key object, computed the first time the object is seen and
 * held weakly, so dropping the object drops what was computed for it. For a
 * value that is a pure function of an object nothing mutates.
 */
export function weakMemo<K extends object, V>(compute: (key: K) => V): (key: K) => V {
	const memo = new WeakMap<K, V>();
	return (key) => {
		let value = memo.get(key);
		if (value === undefined && !memo.has(key)) {
			value = compute(key);
			memo.set(key, value);
		}
		return value as V;
	};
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

	/** The value under `key`, computed and stored the first time the key is read. */
	getOrCreate(key: K, compute: (key: K) => V): V {
		let value = this.get(key);
		if (value === undefined && !this.has(key)) {
			value = compute(key);
			this.set(key, value);
		}
		return value as V;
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
