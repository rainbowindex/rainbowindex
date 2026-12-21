/**
 * The memo shapes (src/memo.ts) every cache in the engine, `ri()` and
 * the compile pipeline is built on: one value per theme object, and a map that
 * makes room at its cap, by emptying itself or by dropping its oldest entry.
 */

import { describe, expect, it } from "vitest";
import {
	BoundedMap,
	GenerationalMap,
	getOrCreate,
	lazy,
	perThemeCache,
	weakMemo,
} from "../../src/memo.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { themeOf } from "../helpers/engine/theme.js";

describe("weakMemo", () => {
	it("computes once per theme object and never for a theme it has not seen", () => {
		const a = themeOf();
		const b = { ...a };
		let calls = 0;
		const of = weakMemo((theme: ResolvedTheme) => {
			calls++;
			return { theme };
		});
		expect(of(a)).toBe(of(a));
		expect(of(a).theme).toBe(a);
		expect(calls).toBe(1);
		// A copy is another theme: the contract is object identity.
		expect(of(b)).not.toBe(of(a));
		expect(calls).toBe(2);
	});
});

describe("getOrCreate", () => {
	it("computes a key once, a computed `undefined` included, in any map", () => {
		const map = new Map<string, number | undefined>();
		let calls = 0;
		const compute = (key: string) => {
			calls++;
			return key === "none" ? undefined : key.length;
		};
		expect(getOrCreate(map, "abc", compute)).toBe(3);
		expect(getOrCreate(map, "abc", compute)).toBe(3);
		expect(getOrCreate(map, "none", compute)).toBeUndefined();
		expect(getOrCreate(map, "none", compute)).toBeUndefined();
		expect(calls).toBe(2);
		expect([...map]).toEqual([
			["abc", 3],
			["none", undefined],
		]);
	});
});

describe("lazy", () => {
	it("computes on the first read, once, and again only after a throw", () => {
		let calls = 0;
		const value = lazy(() => {
			calls++;
			if (calls === 1) throw new Error("not yet");
			return { calls };
		});
		expect(calls).toBe(0);
		expect(value).toThrow("not yet");
		expect(value()).toBe(value());
		expect(value().calls).toBe(2);
		expect(calls).toBe(2);
	});
});

describe("perThemeCache", () => {
	it("gives each theme object one bounded map of its own", () => {
		const a = themeOf();
		const cacheOf = perThemeCache<ResolvedTheme, string, number>(2);
		expect(cacheOf(a)).toBe(cacheOf(a));
		expect(cacheOf({ ...a })).not.toBe(cacheOf(a));
		expect(cacheOf(a)).toBeInstanceOf(BoundedMap);
		expect(cacheOf(a).cap).toBe(2);
	});
});

describe("BoundedMap", () => {
	it("holds up to its cap, then empties before taking a new key", () => {
		const map = new BoundedMap<string, number>(2);
		map.set("a", 1);
		map.set("b", 2);
		expect(map.size).toBe(2);
		// Re-setting a held key does not count as growth.
		map.set("a", 3);
		expect(map.get("a")).toBe(3);
		expect(map.size).toBe(2);
		map.set("c", 4);
		expect([...map.keys()]).toEqual(["c"]);
		expect(map.has("a")).toBe(false);
	});

	it("with a cap of one is a last-value memo", () => {
		const map = new BoundedMap<string, number>(1);
		map.set("x", 1);
		expect(map.get("x")).toBe(1);
		map.set("y", 2);
		expect(map.get("x")).toBeUndefined();
		expect(map.get("y")).toBe(2);
	});

	it("told to evict the oldest, drops one entry per new key, in insertion order", () => {
		const map = new BoundedMap<string, number>(2, { evict: "oldest" });
		map.set("a", 1);
		map.set("b", 2);
		// Neither a re-set nor a read promotes a key: the order is insertion order.
		map.set("a", 3);
		expect(map.get("a")).toBe(3);
		map.set("c", 4);
		expect([...map.keys()]).toEqual(["b", "c"]);
		map.set("d", 5);
		expect([...map.keys()]).toEqual(["c", "d"]);
	});

	it("getOrCreate holds a computed `undefined`, as `weakMemo` does", () => {
		const map = new BoundedMap<string, number | undefined>(2);
		let calls = 0;
		const compute = () => {
			calls++;
			return undefined;
		};
		map.getOrCreate("a", compute);
		map.getOrCreate("a", compute);
		expect(calls).toBe(1);
	});

	it("getOrCreate computes a key once, stores it, and computes again after the cap clears it", () => {
		const map = new BoundedMap<string, { key: string }>(2);
		let calls = 0;
		const compute = (key: string) => {
			calls++;
			return { key };
		};
		const a = map.getOrCreate("a", compute);
		expect(a).toEqual({ key: "a" });
		expect(map.getOrCreate("a", compute)).toBe(a);
		expect(calls).toBe(1);
		// A held key is read back as it is, whatever `compute` would give now.
		expect(map.getOrCreate("a", () => ({ key: "other" }))).toBe(a);
		map.getOrCreate("b", compute);
		expect(calls).toBe(2);
		// The third key takes the map past its cap, so the first two are gone.
		map.getOrCreate("c", compute);
		expect(map.has("a")).toBe(false);
		expect(map.getOrCreate("a", compute)).not.toBe(a);
		expect(calls).toBe(4);
	});
});

/**
 * The two-generation map behind every `ri()` (merge/published.ts): a hit in the current
 * generation is one `Map.get`, a hit in the previous one promotes, it holds at
 * most twice its bound, and `clear()` empties both generations.
 */
describe("GenerationalMap", () => {
	it("returns what was put, and nothing for a key it does not hold", () => {
		const cache = new GenerationalMap<string, string>(4);
		cache.set("a", "A");
		expect(cache.get("a")).toBe("A");
		expect(cache.get("missing")).toBeUndefined();
	});

	it("promotes a hit across a generation swap, and ages a cold key out", () => {
		const cache = new GenerationalMap<string, string>(4);
		cache.set("a", "A");
		cache.set("b", "B");
		cache.set("c", "C");
		cache.set("d", "D"); // swap: a–d become the previous generation
		expect(cache.get("a")).toBe("A"); // promoted into the current generation
		cache.set("e", "E");
		cache.set("f", "F");
		cache.set("g", "G"); // second swap: the un-promoted a–d generation drops
		expect(cache.get("a")).toBe("A");
		expect(cache.get("b")).toBeUndefined();
	});

	it("never grows past twice its bound", () => {
		const cache = new GenerationalMap<string, string>(4);
		for (let i = 0; i < 40; i++) cache.set(`k${i}`, String(i));
		expect(cache.size).toBeLessThanOrEqual(8);
	});

	it("empties both generations on clear", () => {
		const cache = new GenerationalMap<string, string>(2);
		cache.set("a", "A");
		cache.set("b", "B"); // swap: a–b move to the previous generation
		cache.set("c", "C");
		expect(cache.size).toBe(3);
		cache.clear();
		expect(cache.size).toBe(0);
		expect(cache.get("a")).toBeUndefined();
		expect(cache.get("c")).toBeUndefined();
	});
});
