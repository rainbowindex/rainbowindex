/**
 * The snapshot made by hand (merge/builder.ts): the `register*` calls fill a
 * builder, and `finalizeCompilationContext` snapshots it and publishes it for
 * the default `ri()` — so a builder's merges are read through the default
 * `ri()` here, and the empty snapshot is published after every test.
 */

import { describe, expect, it } from "vitest";
import {
	type CompilationContext,
	createCompilationContext,
	finalizeCompilationContext,
	registerColorNames,
	registerCustomFontFamilies,
	registerCustomUtility,
} from "../../src/merge/builder.js";
import { createRi, ri } from "../../src/merge/index.js";
import type { CompilationSnapshot } from "../../src/merge/snapshot.js";
import { captureConsole } from "../helpers/kit/console.js";
import { codesOf } from "../helpers/kit/diagnostics.js";
import { freshImport } from "../helpers/fs/modules.js";
import { publishEmptyAfterEach } from "../helpers/engine/merge.js";

publishEmptyAfterEach();

/** A builder holding `utilities`. */
function builderOf(utilities: Record<string, string[]>): CompilationContext {
	const ctx = createCompilationContext();
	for (const [name, props] of Object.entries(utilities)) registerCustomUtility(ctx, name, props);
	return ctx;
}

/**
 * A builder holding `utilities`, finalized: `finalizeCompilationContext` also
 * publishes the snapshot it returns, which is what the default `ri()` reads.
 */
function finalizeWith(utilities: Record<string, string[]>): CompilationSnapshot {
	return finalizeCompilationContext(builderOf(utilities));
}

describe("the builder", () => {
	const out = captureConsole();

	it("gives a custom utility the properties it was registered with", () => {
		finalizeWith({ card: ["padding", "background-color", "border-radius", "box-shadow"] });
		// `p-8` and `bg-black` each take one of `card`'s properties; `card` keeps the rest.
		expect(ri("card p-8")).toBe("card p-8");
		expect(ri("card bg-black")).toBe("card bg-black");
		// A utility whose every property is taken is dropped.
		finalizeWith({ card: ["padding", "background-color"] });
		expect(ri("card", "p-4 bg-red-500")).toBe("p-4 bg-red-500");
	});

	it("forgets a utility once a builder without it is finalized", () => {
		finalizeWith({ card: ["padding"] });
		expect(ri("card p-8")).toBe("p-8");
		finalizeWith({});
		// `card` is unknown again and passes through.
		expect(ri("card p-8")).toBe("card p-8");
	});

	it("passes a utility registered with no properties through, with RI-1302", () => {
		finalizeWith({ "hover-lift": [] });
		expect(codesOf(out.warns)).toEqual(["RI-1302"]);
		// An empty claim list counted as "every property already claimed".
		expect(ri("hover-lift p-4")).toBe("hover-lift p-4");
		expect(ri("p-2", "hover-lift", "flex")).toBe("p-2 hover-lift flex");
		expect(ri("hover-lift hover-lift")).toBe("hover-lift hover-lift");
	});

	it("copies what it was given, so a later change reaches neither the builder's snapshot nor it", () => {
		const ctx = createCompilationContext();
		const props = ["box-shadow"];
		registerCustomUtility(ctx, "glow", props, true);
		registerCustomFontFamilies(ctx, ["display"]);
		const snapshot = finalizeCompilationContext(ctx);

		props.push("color");
		ctx.fontFamilies.add("later");
		expect(snapshot.customFunctionalProps).toEqual([
			["glow", { kind: "props", props: ["box-shadow"] }],
		]);
		expect(snapshot.fontFamilies.has("later")).toBe(false);
	});

	it.each(["development", "production"])("skips an empty name in %s", async (mode) => {
		const builder = await freshImport(() => import("../../src/merge/builder.js"), {
			env: { NODE_ENV: mode },
		});
		const ctx = builder.createCompilationContext();
		builder.registerCustomUtility(ctx, "", ["padding"]);
		expect(builder.finalizeCompilationContext(ctx).customStaticProps).toEqual({});
	});

	it("makes a bare utility with a registered colour name a colour", () => {
		const ctx = createCompilationContext();
		registerColorNames(ctx, ["accent"]);
		const snapshot = finalizeCompilationContext(ctx);
		expect(ri("border-accent", "border-red-500")).toBe("border-red-500");
		expect(ri("border-accent", "border-2")).toBe("border-accent border-2");
		expect(ri("bg-accent", "bg-red-500")).toBe("bg-red-500");
		expect(ri("bg-accent/50", "bg-red-500")).toBe("bg-red-500");

		// A bound instance carries the names in its own snapshot; the default
		// `ri()`, once a builder without them is finalized, reads both classes as
		// border widths.
		finalizeWith({});
		const bound = createRi(snapshot);
		expect(bound("border-accent border-red-500")).toBe("border-red-500");
		expect(bound("border-accent border-2")).toBe("border-accent border-2");
		expect(ri("border-accent border-2")).toBe("border-2");
	});
});
