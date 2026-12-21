/**
 * What the default `ri()` reads (merge/published.ts): the snapshot last
 * published, the cache that publishing clears, the `createRi()` instances that
 * read their own snapshot instead, and RI-2004, which says when nothing was
 * published.
 *
 * All of that is one publication's, so each test here publishes to one of its
 * own (`publication`, helpers/engine/merge.ts) — as a process starts with one nothing
 * has published to — and no test can answer another's. The process's own is
 * the subject only where the package's entry points are: a builder that
 * publishes, and what a fresh module graph does under `NODE_ENV=production`;
 * those publish the empty default again after each test. The suites of what
 * `ri()` keeps (resolve, variants, ri) bind it to a theme of their own instead
 * (helpers/engine/merge.ts), so nothing published decides anything there.
 */

import { beforeEach, describe, expect, it, test } from "vitest";
import {
	createCompilationContext,
	finalizeCompilationContext,
	registerCustomUtility,
} from "../../src/merge/builder.js";
import { createRi, ri } from "../../src/merge/index.js";
import { publishSnapshot, RI_CACHE_MAX } from "../../src/merge/published.js";
import { consoleFromHere } from "../helpers/kit/console.js";
import { codesOf, withCode } from "../helpers/kit/diagnostics.js";
import {
	EMPTY,
	freshMerge,
	type OwnPublication,
	overTheWire,
	publication,
	publishEmptyAfterEach,
	snapshotOf,
} from "../helpers/engine/merge.js";
import { freshImport } from "../helpers/fs/modules.js";

publishEmptyAfterEach();

/**
 * A publication of the test's own, with the empty theme published, as an app
 * that publishes its theme at startup has it: no merge before the publish
 * under test is a guess (RI-2004).
 */
function publishedEmpty(): OwnPublication {
	const own = publication();
	own.publish();
	return own;
}

describe("publishing a snapshot changes what the default ri() knows", () => {
	let own: OwnPublication;
	beforeEach(() => {
		own = publishedEmpty();
	});

	it("keeps a project text size beside a colour", () => {
		// The shipped bug: with no theme, `text-lg` is read as a colour and loses
		// to `text-white`.
		expect(own.ri("text-lg text-white")).toBe("text-white");
		own.publish("@text { lg: 1.125rem, 1.5; }");
		expect(own.ri("text-lg text-white")).toBe("text-lg text-white");
	});

	it("keeps a project font slot beside a weight", () => {
		expect(own.ri("font-display font-bold")).toBe("font-bold");
		own.publish('@font { display: "Satoshi"; }');
		expect(own.ri("font-display font-bold")).toBe("font-display font-bold");
	});

	it("resolves a custom utility's property claims", () => {
		own.publish("@utility card { border-radius: 4px; }");
		// `card` claims border-radius, so a later rounded-* wins it outright.
		expect(own.ri("card rounded-4")).toBe("rounded-4");
	});

	it("keeps a deferring root deferring, and an empty claim empty", () => {
		own.publish(
			"@utility flex-* { &:hover { gap: var(--value); } }\n@utility bg-grain-* { &::before { opacity: 0.5; } }",
		);
		// `flex-*` defers to the built-in `flex`, so the two still conflict…
		expect(own.ri("flex-2 flex-3")).toBe("flex-3");
		// …while `bg-grain-*` claims nothing, so it never drops a `bg-*` colour.
		expect(own.ri("bg-grain-4 bg-red-500")).toBe("bg-grain-4 bg-red-500");
	});

	it("clears the cached results of the previous theme", () => {
		own.publish("@text { lg: 1.125rem, 1.5; }");
		expect(own.ri("text-lg text-white")).toBe("text-lg text-white");
		// Same input, another theme: a stale cache entry would answer wrongly.
		own.publishSnapshot(EMPTY());
		expect(own.ri("text-lg text-white")).toBe("text-white");
	});
});

describe("createRi stays isolated from what is published", () => {
	let own: OwnPublication;
	beforeEach(() => {
		own = publishedEmpty();
	});

	it("two bound instances disagree, and neither follows the publication", () => {
		const light = own.createRi(overTheWire(snapshotOf("@text { lg: 1.125rem, 1.5; }")));
		const none = own.createRi(EMPTY());

		own.publish('@font { display: "Satoshi"; }');

		// Bound to its own theme: unaffected by the publish, and by each other.
		expect(light("text-lg text-white")).toBe("text-lg text-white");
		expect(none("text-lg text-white")).toBe("text-white");
		// The published theme knows the font slot but not the text size.
		expect(own.ri("font-display font-bold")).toBe("font-display font-bold");
		expect(own.ri("text-lg text-white")).toBe("text-white");
	});

	it("with no snapshot, reads the one published when it is called", () => {
		const before = createRi();
		// A builder's snapshot, which `finalizeCompilationContext` publishes.
		const ctx = createCompilationContext();
		registerCustomUtility(ctx, "card", ["padding", "border-radius"]);
		finalizeCompilationContext(ctx);
		const after = createRi();
		publishSnapshot(EMPTY());
		// `card` sets the padding too, so it covers the `p-8` before it — for the
		// instance made while it was published, and for no other.
		expect(after("p-8 card")).toBe("card");
		expect(before("p-8 card")).toBe("p-8 card");
		expect(ri("p-8 card")).toBe("p-8 card");
	});

	it("a concurrent publish does not change an in-flight instance's answers", async () => {
		const bound = own.createRi(overTheWire(snapshotOf("@text { lg: 1.125rem, 1.5; }")));
		const answers = await Promise.all(
			Array.from({ length: 20 }, async (_, i) => {
				if (i % 2 === 0) own.publish(`@color { c${i}: 0.1 20; }`);
				return bound("text-lg text-white");
			}),
		);
		expect(new Set(answers)).toEqual(new Set(["text-lg text-white"]));
	});
});

/**
 * The warning fires once per publication — once per process, for the process's
 * own — and publishing even an empty theme turns the check off entirely, so a
 * shared publication can only ever show the first outcome. Each of these gets
 * a publication nothing has published to (`publication`, helpers/engine/merge.ts),
 * which is the only state a real client bundle starts in.
 */
describe("RI-2004 — merging against no published theme", () => {
	it("warns once, naming the class it had to guess about", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		fresh("p-4", "text-lg");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("text-lg")]);
		// Once per publication: a second offender does not warn again.
		fresh("font-display", "font-bold");
		expect(codesOf(out.warns)).toEqual(["RI-2004"]);
	});

	it("says it once for the default ri() and the createRi() instances that read the same publication", () => {
		const { ri: fresh, createRi: bind } = publication();
		const out = consoleFromHere();
		bind()("p-4", "text-lg");
		fresh("font-display", "font-bold");
		expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		// Another publication has not said it yet.
		publication().ri("p-4", "text-lg");
		expect(codesOf(out.warns)).toEqual(["RI-2004", "RI-2004"]);
	});

	it("warns for a class the built-in tables do not claim", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		// `card` is a custom utility under some theme, a typo under none.
		fresh("card", "rounded-4");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("card")]);
	});

	it("stays quiet for classes whose meaning no theme can change", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		// Built-in statics and prefixes resolve identically under every theme,
		// whatever family they open with: `text-center` is the alignment and
		// `font-mono` a built-in slot under every theme.
		fresh("flex", "p-4", "block", "mt-2 mb-2", "bg-red-500 hover:bg-red-600");
		fresh("text-center", "font-mono", "text-[3px]", "border-red-500 border-[2px]");
		expect(out.warns).toEqual([]);
	});

	it("warns where a reading asked the theme for a name, whatever the family", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		// A border's value is a theme colour before it is a width, so with no theme
		// `border-accent` reads as a width and drops `border-2`. The warning is the
		// reading's to raise, not a list of prefixes beside it.
		expect(fresh("border-2", "border-accent")).toBe("border-accent");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("border-accent")]);
	});

	it("does not carry one class's guess over to the next, which asked nothing", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		// `border-accent` asks the theme and `p-4` does not: each resolution is
		// watched on its own, so the one that asked is the one named.
		fresh("p-2", "border-accent", "p-4");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining('"border-accent"')]);
	});

	it("warns for a class that claims nothing under any theme", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		// `z/20` compiles to no rule, and with no theme nobody can say so.
		fresh("z/20", "p-4");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("z/20")]);
	});

	it("stays quiet for a single class, which merges to itself", () => {
		const { ri: fresh } = publication();
		const out = consoleFromHere();
		fresh("text-lg");
		expect(out.warns).toEqual([]);
	});

	it("stays quiet once a theme is published, even an empty one", () => {
		const own = publication();
		const out = consoleFromHere();
		// A single-theme app that publishes at startup is correct, and warning on
		// every SSR call regardless punished it.
		own.publish();
		own.ri("text-lg", "text-white");
		own.ri("card", "rounded-4");
		expect(out.warns).toEqual([]);
	});

	/**
	 * Production is read as the modules load (`NODE_ENV`), so these read the
	 * package's own entry points from a fresh module graph loaded under it
	 * (`freshMerge`, helpers/engine/merge.ts): the process's publication, as a
	 * production bundle starts with it.
	 */
	describe("every road to no theme warns, once, in production too", () => {
		/** Where a dev-only warning says nothing. */
		const PRODUCTION = { env: { NODE_ENV: "production" } };

		/** A generated module from another release's format. */
		const STALE = { format: 1 };

		it("publishing a stale generated module", async () => {
			const { ri: fresh, publishSnapshot, hydrateSnapshot, out } = await freshMerge(PRODUCTION);
			publishSnapshot(hydrateSnapshot(STALE));
			expect(fresh("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("binding a stale generated module", async () => {
			const { createRi, hydrateSnapshot, out } = await freshMerge(PRODUCTION);
			expect(createRi(hydrateSnapshot(STALE))("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("createRi() with nothing published", async () => {
			const { createRi, out } = await freshMerge(PRODUCTION);
			expect(createRi()("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("a compiler's createRi() before it compiled", async () => {
			// The engine is no part of the merge entry: a fresh graph of its own.
			const engine = await freshImport(() => import("../../src/engine/index.js"), PRODUCTION);
			const out = consoleFromHere();
			expect(engine.createCompiler().createRi()("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("and a real theme says nothing, however it is bound", async () => {
			const { createRi, out } = await freshMerge(PRODUCTION);
			expect(createRi(snapshotOf("@text { lg: 1rem; }"))("text-lg text-white")).toBe(
				"text-lg text-white",
			);
			expect(out.warns).toEqual([]);
		});
	});
});

/**
 * The default `ri()`'s cache, observed through what it holds. The default
 * `ri()` reads the published snapshot; the empty one is published first, as an
 * app that publishes its theme at startup has it, so no merge here is a guess
 * (RI-2004). Each test's publication is its own, so it starts from an empty
 * cache.
 */
describe("the default ri()'s cache", () => {
	let own: OwnPublication;
	beforeEach(() => {
		own = publishedEmpty();
	});

	test("answers a repeated call from one entry", () => {
		const first = own.ri("p-2 bg-red-500", "p-4");
		expect(first).toBe("bg-red-500 p-4");
		expect(own.cache.size).toBe(1);
		expect(own.ri("p-2 bg-red-500", "p-4")).toBe(first);
		expect(own.cache.size).toBe(1);
	});

	test("keys a call with falsy arguments as the call without them", () => {
		// A multi-class first argument, so the key the string arguments give
		// differs from the one their flattened classes give: a falsy argument that
		// knocked the call off the string path would make a second entry.
		own.ri("mk-1 mk-2", false, undefined, "mk-3");
		own.ri("mk-1 mk-2", "mk-3");
		expect(own.cache.size).toBe(1);
		// And the answer is the plain call's, primed through either spelling.
		expect(own.ri("mx-2", false, "mx-4")).toBe("mx-4");
		expect(own.ri("mx-2", "mx-4")).toBe("mx-4");
		expect(own.ri("my-2", "my-4")).toBe("my-4");
		expect(own.ri("my-2", null, "my-4")).toBe("my-4");
	});

	test("keys an array by the classes it flattens to", () => {
		own.ri(["mk-1", ["mk-2"]], "mk-3");
		own.ri(["mk-1 mk-2", "mk-3"]);
		expect(own.cache.size).toBe(1);
	});

	test("keeps the boundary between arguments", () => {
		// `zz-a9` is cached first: a key that lost the boundary between `zz-a` and
		// `9` would answer the second call with it.
		expect(own.ri("zz-a9")).toBe("zz-a9");
		expect(own.ri("zz-a", false, "9")).toBe("zz-a 9");
	});

	test("stays bounded when filled past twice its bound", () => {
		for (let i = 0; i < RI_CACHE_MAX * 2 + 50; i++) own.ri(`zz-${i}`);
		expect(own.cache.size).toBeLessThanOrEqual(RI_CACHE_MAX * 2);
	});

	test("merges a call too long to key without caching it", () => {
		// Each class is under the 500-character class limit; together they are far
		// past any key the cache keeps.
		const parts = Array.from({ length: 20 }, (_, i) => `zz-${i}-${"x".repeat(440)}`);
		expect(own.ri(parts[0], false, ...parts.slice(1))).toBe(parts.join(" "));
		expect(own.cache.size).toBe(0);
	});
});
