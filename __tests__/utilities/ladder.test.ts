/**
 * The value space each root offers (utilities/enumerate.ts
 * `UTILITY_VALUE_SPACES`, public editor data), read off its ladder by its
 * registration row (utilities/roots/types.ts `settleRow`), and how a ladder's
 * steps read under the sign.
 */

import { describe, expect, test } from "vitest";
import { UTILITY_VALUE_SPACES } from "../../src/utilities/enumerate.js";
import { percentAsFraction, readLadder, type ValueSteps } from "../../src/utilities/ladder.js";
import { settleRow } from "../../src/utilities/roots/types.js";
import { FONT_STRETCH } from "../../src/utilities/font.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import { negativeSpacing } from "../helpers/fixtures/emitted.js";
import { resolverContext } from "../helpers/engine/resolve.js";
import { ladderOf } from "../helpers/engine/roots.js";

/**
 * What a ladder at the root `x` reads `value` as, signed or not: the class read
 * through the parser and cut at the root, as the dispatch reads every class
 * (utilities/index.ts, `resolveWith`). A step that reports anything fails.
 */
function read(steps: ValueSteps, value: string, negative = false): string | null {
	const cls = `${negative ? "-" : ""}x-${value}`;
	const { value: step, codes } = hearing((report) =>
		readLadder(steps, resolverContext(cls, "x", report)),
	);
	expect(codes, cls).toEqual([]);
	return step;
}

/** The kinds a row whose resolver reads `steps` offers, read off the steps. */
const kindsOf = (steps: ValueSteps) =>
	settleRow({ roots: ["x"], resolvers: [], space: steps }).spec.kinds;

describe("the value space a ladder states", () => {
	test("is pinned for every root, one line each", async () => {
		// Completions offer exactly this, so a change to any root's space is a
		// change an editor shows: it lands as a reviewed diff of the file
		// (`vitest -u` rewrites it), named by root.
		const lines = [...UTILITY_VALUE_SPACES].map(
			([root, spec]) => `${root} ${JSON.stringify(spec)}`,
		);
		expect(lines.length).toBeGreaterThan(300);
		await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot("__snapshots__/value-spaces.txt");
	});

	test("reads each step as its kind, unless the ladder states its kinds", () => {
		expect(kindsOf({ scale: "z", int: "" })).toEqual(["z", "int"]);
		// A percentage or a duration says what its integers are offered as.
		expect(kindsOf({ int: "%", kinds: ["percent"] })).toEqual(["percent"]);
		expect(kindsOf({ scale: "duration", int: "ms", kinds: ["duration", "int"] })).toEqual([
			"duration",
			"int",
		]);
		// A sampled open space is offered its samples alone (its row's keywords).
		expect(kindsOf({ decimal: "deg", kinds: [], samples: ["45"] })).toEqual([]);
		expect(kindsOf({ decimal: "deg" })).toEqual(["int"]);
		expect(kindsOf({ keywords: { auto: "auto" }, spacing: true })).toEqual(["spacing"]);
		expect(kindsOf({ fraction: true, spacing: true })).toEqual(["spacing", "fraction"]);
		// A ladder with no steps offers nothing.
		expect(kindsOf({})).toEqual([]);
	});
});

describe("a ladder's steps under the sign", () => {
	const steps = {
		keywords: { auto: "auto" },
		negatable: { full: "100%" },
		fraction: true,
		spacing: true,
	} as const;

	test("a keyword never negates, a negatable one writes its sign", () => {
		expect(read(steps, "auto")).toBe("auto");
		expect(read(steps, "auto", true)).toBeNull();
		expect(read(steps, "full")).toBe("100%");
		expect(read(steps, "full", true)).toBe("-100%");
	});

	test("a fraction negates by its sign, and a computed one by multiplication", () => {
		expect(read(steps, "1/2", true)).toBe("-50%");
		expect(read(steps, "7/9", true)).toBe("calc(calc(7 / 9 * 100%) * -1)");
		expect(read(steps, "4", true)).toBe(negativeSpacing("4"));
		expect(read(steps, "[3px]", true)).toBe("calc(3px * -1)");
	});
});

describe("the steps a hand-written reader used to spell", () => {
	test("a signed integer keeps the sign it is written with, and the class's `-` negates it", () => {
		const offset = ladderOf("outline-offset");
		expect(read(offset, "-2")).toBe("-2px");
		expect(read(offset, "-2", true)).toBe("calc(-2px * -1)");
		expect(read({ int: "px" }, "-2")).toBeNull();
	});

	test("a percentage is kept as written, and a ratio is two integers", () => {
		expect(read(FONT_STRETCH, "120%")).toBe("120%");
		expect(read(FONT_STRETCH, "120")).toBe("120%");
		expect(read({ int: "%" }, "120%")).toBeNull();
		expect(read(ladderOf("aspect"), "16/9")).toBe("16 / 9");
		expect(read(ladderOf("aspect"), "1.5/1")).toBeNull();
	});

	test("a hook reads its spelling unsigned, and the ladder's rule signs it", () => {
		// The hooks take no sign: `outline-offset` multiplies, as its `int` does,
		// and a ladder that does not negate never reads a signed class at all.
		expect(read(ladderOf("outline-offset"), "3", true)).toBe("calc(3px * -1)");
		expect(read({ ...FONT_STRETCH, negate: "sign" }, "120%", true)).toBe("-120%");
	});

	test("a percentage is written as the fraction it is, up to a maximum", () => {
		expect(read({ int: percentAsFraction() }, "150")).toBe("1.5");
		expect(read({ int: percentAsFraction() }, "50", true)).toBe("-0.5");
		expect(read({ int: percentAsFraction(100) }, "101")).toBeNull();
	});
});
