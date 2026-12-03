/**
 * What the default `ri()` reads (merge/published.ts): the snapshot last
 * published, the cache that publishing clears, the `createRi()` instances that
 * read their own snapshot instead, and RI-2004, which says when nothing was
 * published.
 *
 * Publishing mutates module state, so every test ends with the empty default
 * published again — otherwise test order would decide the answers. The suites
 * of what `ri()` keeps (resolve, variants, ri) bind it to a theme of their own
 * instead (helpers/merge.ts), so nothing published decides anything there.
 */

import { beforeEach, describe, expect, it, test } from "vitest";
import {
	createCompilationContext,
	finalizeCompilationContext,
	registerCustomUtility,
} from "../../src/merge/builder.js";
import { createRi, ri } from "../../src/merge/index.js";
import { defaultRiCache, publishSnapshot } from "../../src/merge/published.js";
import { RI_CACHE_MAX } from "../../src/merge/published.js";
import { captureConsole, consoleFromHere } from "../helpers/console.js";
import { codesOf, withCode } from "../helpers/diagnostics.js";
import { EMPTY, overTheWire, publishEmptyAfterEach, snapshotOf } from "../helpers/merge.js";
import { freshImport } from "../helpers/modules.js";

publishEmptyAfterEach();

describe("publishing a snapshot changes what the default ri() knows", () => {
	it("keeps a project text size beside a colour", () => {
		// The shipped bug: with no theme, `text-lg` is read as a colour and loses
		// to `text-white`.
		expect(ri("text-lg text-white")).toBe("text-white");
		publishSnapshot(overTheWire(snapshotOf("@text { lg: 1.125rem, 1.5; }")));
		expect(ri("text-lg text-white")).toBe("text-lg text-white");
	});

	it("keeps a project font slot beside a weight", () => {
		expect(ri("font-display font-bold")).toBe("font-bold");
		publishSnapshot(overTheWire(snapshotOf('@font { display: "Satoshi"; }')));
		expect(ri("font-display font-bold")).toBe("font-display font-bold");
	});

	it("resolves a custom utility's property claims", () => {
		publishSnapshot(overTheWire(snapshotOf("@utility card { border-radius: 4px; }")));
		// `card` claims border-radius, so a later rounded-* wins it outright.
		expect(ri("card rounded-4")).toBe("rounded-4");
	});

	it("keeps a deferring root deferring, and an empty claim empty", () => {
		publishSnapshot(
			overTheWire(
				snapshotOf(
					"@utility flex-* { &:hover { gap: var(--value); } }\n@utility bg-grain-* { &::before { opacity: 0.5; } }",
				),
			),
		);
		// `flex-*` defers to the built-in `flex`, so the two still conflict…
		expect(ri("flex-2 flex-3")).toBe("flex-3");
		// …while `bg-grain-*` claims nothing, so it never drops a `bg-*` colour.
		expect(ri("bg-grain-4 bg-red-500")).toBe("bg-grain-4 bg-red-500");
	});

	it("clears the cached results of the previous theme", () => {
		publishSnapshot(overTheWire(snapshotOf("@text { lg: 1.125rem, 1.5; }")));
		expect(ri("text-lg text-white")).toBe("text-lg text-white");
		// Same input, another theme: a stale cache entry would answer wrongly.
		publishSnapshot(EMPTY());
		expect(ri("text-lg text-white")).toBe("text-white");
	});
});

describe("createRi stays isolated from what is published", () => {
	it("two bound instances disagree, and neither follows the module state", () => {
		const light = createRi(overTheWire(snapshotOf("@text { lg: 1.125rem, 1.5; }")));
		const none = createRi(EMPTY());

		publishSnapshot(overTheWire(snapshotOf('@font { display: "Satoshi"; }')));

		// Bound to its own theme: unaffected by the publish, and by each other.
		expect(light("text-lg text-white")).toBe("text-lg text-white");
		expect(none("text-lg text-white")).toBe("text-white");
		// The published theme knows the font slot but not the text size.
		expect(ri("font-display font-bold")).toBe("font-display font-bold");
		expect(ri("text-lg text-white")).toBe("text-white");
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
		const bound = createRi(overTheWire(snapshotOf("@text { lg: 1.125rem, 1.5; }")));
		const answers = await Promise.all(
			Array.from({ length: 20 }, async (_, i) => {
				if (i % 2 === 0) publishSnapshot(overTheWire(snapshotOf(`@color { c${i}: 0.1 20; }`)));
				return bound("text-lg text-white");
			}),
		);
		expect(new Set(answers)).toEqual(new Set(["text-lg text-white"]));
	});
});

/**
 * The warning fires once per process, and publishing even an empty theme turns
 * the check off entirely, so a shared module instance can only ever show the
 * first outcome. Each of these gets a virgin module graph instead
 * (helpers/modules.ts), which is the only state a real client bundle is ever in.
 */
describe("RI-2004 — merging against no published theme", () => {
	/** A fresh module's default `ri()`, and the console from the moment it loaded. */
	async function freshRi() {
		const { ri } = await freshImport(() => import("../../src/merge/index.js"));
		return { ri, out: consoleFromHere() };
	}

	it("warns once, naming the class it had to guess about", async () => {
		const { ri: fresh, out } = await freshRi();
		fresh("p-4", "text-lg");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("text-lg")]);
		// Once per process: a second offender does not warn again.
		fresh("font-display", "font-bold");
		expect(codesOf(out.warns)).toEqual(["RI-2004"]);
	});

	it("warns for a class the built-in tables do not claim", async () => {
		const { ri: fresh, out } = await freshRi();
		// `card` is a custom utility under some theme, a typo under none.
		fresh("card", "rounded-4");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("card")]);
	});

	it("stays quiet for classes whose meaning no theme can change", async () => {
		const { ri: fresh, out } = await freshRi();
		// Built-in statics and prefixes resolve identically under every theme,
		// whatever family they open with: `text-center` is the alignment and
		// `font-mono` a built-in slot under every theme.
		fresh("flex", "p-4", "block", "mt-2 mb-2", "bg-red-500 hover:bg-red-600");
		fresh("text-center", "font-mono", "text-[3px]", "border-red-500 border-[2px]");
		expect(out.warns).toEqual([]);
	});

	it("warns where a reading asked the theme for a name, whatever the family", async () => {
		const { ri: fresh, out } = await freshRi();
		// A border's value is a theme colour before it is a width, so with no theme
		// `border-accent` reads as a width and drops `border-2`. The warning is the
		// reading's to raise, not a list of prefixes beside it.
		expect(fresh("border-2", "border-accent")).toBe("border-accent");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("border-accent")]);
	});

	it("does not carry one class's guess over to the next, which asked nothing", async () => {
		const { ri: fresh, out } = await freshRi();
		// `border-accent` asks the theme and `p-4` does not: each resolution is
		// watched on its own, so the one that asked is the one named.
		fresh("p-2", "border-accent", "p-4");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining('"border-accent"')]);
	});

	it("warns for a class that claims nothing under any theme", async () => {
		const { ri: fresh, out } = await freshRi();
		// `z/20` compiles to no rule, and with no theme nobody can say so.
		fresh("z/20", "p-4");
		expect(withCode(out.warns, "RI-2004")).toEqual([expect.stringContaining("z/20")]);
	});

	it("stays quiet for a single class, which merges to itself", async () => {
		const { ri: fresh, out } = await freshRi();
		fresh("text-lg");
		expect(out.warns).toEqual([]);
	});

	it("stays quiet once a theme is published, even an empty one", async () => {
		const [merge, published, snapshots, project] = await freshImport(() =>
			Promise.all([
				import("../../src/merge/index.js"),
				import("../../src/merge/published.js"),
				import("../../src/engine/theme-snapshot.js"),
				import("../../src/compile/analyze.js"),
			]),
		);
		const out = consoleFromHere();
		// A single-theme app that publishes at startup is correct, and warning on
		// every SSR call regardless punished it.
		published.publishSnapshot(snapshots.createThemeSnapshot(project.analyzeProjectCSS("").theme));
		merge.ri("text-lg", "text-white");
		merge.ri("card", "rounded-4");
		expect(out.warns).toEqual([]);
	});

	describe("every road to no theme warns, once, in production too", () => {
		const out = captureConsole();

		/** A virgin module graph in production, where a dev-only warning says nothing. */
		const freshInProduction = () =>
			freshImport(
				async () => {
					const [merge, published, snapshot, engine] = await Promise.all([
						import("../../src/merge/index.js"),
						import("../../src/merge/published.js"),
						import("../../src/merge/snapshot.js"),
						import("../../src/engine/index.js"),
					]);
					return { merge, published, snapshot, engine };
				},
				{ env: { NODE_ENV: "production" } },
			);

		/** A generated module from another release's format. */
		const STALE = { format: 1 };

		it("publishing a stale generated module", async () => {
			const { merge, published, snapshot } = await freshInProduction();
			published.publishSnapshot(snapshot.hydrateSnapshot(STALE));
			expect(merge.ri("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("binding a stale generated module", async () => {
			const { merge, snapshot } = await freshInProduction();
			expect(merge.createRi(snapshot.hydrateSnapshot(STALE))("text-lg text-white")).toBe(
				"text-white",
			);
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("createRi() with nothing published", async () => {
			const { merge } = await freshInProduction();
			expect(merge.createRi()("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("a compiler's createRi() before it compiled", async () => {
			const { engine } = await freshInProduction();
			expect(engine.createCompiler().createRi()("text-lg text-white")).toBe("text-white");
			expect(codesOf(out.warns)).toEqual(["RI-2004"]);
		});

		it("and a real theme says nothing, however it is bound", async () => {
			const { merge } = await freshInProduction();
			expect(merge.createRi(snapshotOf("@text { lg: 1rem; }"))("text-lg text-white")).toBe(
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
 * (RI-2004). Each test starts from an empty cache.
 */
describe("the default ri()'s cache", () => {
	beforeEach(() => {
		publishSnapshot(EMPTY());
		defaultRiCache.clear();
	});

	test("answers a repeated call from one entry", () => {
		const first = ri("p-2 bg-red-500", "p-4");
		expect(first).toBe("bg-red-500 p-4");
		expect(defaultRiCache.size).toBe(1);
		expect(ri("p-2 bg-red-500", "p-4")).toBe(first);
		expect(defaultRiCache.size).toBe(1);
	});

	test("keys a call with falsy arguments as the call without them", () => {
		// A multi-class first argument, so the key the string arguments give
		// differs from the one their flattened classes give: a falsy argument that
		// knocked the call off the string path would make a second entry.
		ri("mk-1 mk-2", false, undefined, "mk-3");
		ri("mk-1 mk-2", "mk-3");
		expect(defaultRiCache.size).toBe(1);
		// And the answer is the plain call's, primed through either spelling.
		expect(ri("mx-2", false, "mx-4")).toBe("mx-4");
		expect(ri("mx-2", "mx-4")).toBe("mx-4");
		expect(ri("my-2", "my-4")).toBe("my-4");
		expect(ri("my-2", null, "my-4")).toBe("my-4");
	});

	test("keys an array by the classes it flattens to", () => {
		ri(["mk-1", ["mk-2"]], "mk-3");
		ri(["mk-1 mk-2", "mk-3"]);
		expect(defaultRiCache.size).toBe(1);
	});

	test("keeps the boundary between arguments", () => {
		// `zz-a9` is cached first: a key that lost the boundary between `zz-a` and
		// `9` would answer the second call with it.
		expect(ri("zz-a9")).toBe("zz-a9");
		expect(ri("zz-a", false, "9")).toBe("zz-a 9");
	});

	test("stays bounded when filled past twice its bound", () => {
		for (let i = 0; i < RI_CACHE_MAX * 2 + 50; i++) ri(`zz-${i}`);
		expect(defaultRiCache.size).toBeLessThanOrEqual(RI_CACHE_MAX * 2);
	});

	test("merges a call too long to key without caching it", () => {
		// Each class is under the 500-character class limit; together they are far
		// past any key the cache keeps.
		const parts = Array.from({ length: 20 }, (_, i) => `zz-${i}-${"x".repeat(440)}`);
		expect(ri(parts[0], false, ...parts.slice(1))).toBe(parts.join(" "));
		expect(defaultRiCache.size).toBe(0);
	});
});
