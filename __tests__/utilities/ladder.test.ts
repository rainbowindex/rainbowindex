/**
 * The value space each root offers (utilities/enumerate.ts
 * `UTILITY_VALUE_SPACES`, public editor data), read off its ladder by `specOf`
 * (utilities/ladder.ts), and how a ladder's steps read under the sign.
 */

import { describe, expect, test } from "vitest";
import { UTILITY_VALUE_SPACES } from "../../src/utilities/enumerate.js";
import { contextAt, type UtilityContext } from "../../src/utilities/context.js";
import {
	percentAsFraction,
	readLadder,
	specOf,
	type ValueSteps,
} from "../../src/utilities/ladder.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { FONT_STRETCH } from "../../src/utilities/font.js";
import { DISCARD } from "../../src/report.js";
import { ladderOf } from "../helpers/roots.js";
import { defaultTheme } from "../helpers/theme.js";

/**
 * The context a ladder at the root `x` is handed for `cls`: the class read
 * through the parser and cut at the root, as the dispatch reads every class
 * (utilities/index.ts, `resolveWith`).
 */
function contextOf(cls: string): UtilityContext {
	const { name, value, negative, parts } = parseUtility(cls);
	return contextAt("x", {
		full: name,
		negative,
		theme: defaultTheme(),
		report: DISCARD,
		split: { value, parts },
	});
}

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

	test("specOf reads each step as its kind, unless the ladder states its kinds", () => {
		expect(specOf({ scale: "z", int: "" })).toEqual({ kinds: ["z", "int"] });
		// A percentage or a duration says what its integers are offered as.
		expect(specOf({ int: "%", kinds: ["percent"] })).toEqual({ kinds: ["percent"] });
		expect(specOf({ scale: "duration", int: "ms", kinds: ["duration", "int"] })).toEqual({
			kinds: ["duration", "int"],
		});
		// A sampled open space is offered its samples alone (its row's keywords).
		expect(specOf({ decimal: "deg", kinds: [], samples: ["45"] })).toEqual({ kinds: [] });
		expect(specOf({ decimal: "deg" })).toEqual({ kinds: ["int"] });
		expect(
			specOf({ keywords: { auto: "auto" }, negatable: { full: "100%" }, spacing: true }),
		).toEqual({
			kinds: ["spacing"],
			keywords: ["auto", "full"],
		});
		expect(specOf({ fraction: true, spacing: true })).toEqual({ kinds: ["spacing", "fraction"] });
		// A ladder with no steps offers nothing.
		expect(specOf({})).toEqual({ kinds: [] });
	});
});

describe("a ladder's steps under the sign", () => {
	const ctx = (value: string, negative: boolean) => contextOf(`${negative ? "-" : ""}x-${value}`);
	const steps = {
		keywords: { auto: "auto" },
		negatable: { full: "100%" },
		fraction: true,
		spacing: true,
	} as const;

	test("a keyword never negates, a negatable one writes its sign", () => {
		expect(readLadder(steps, ctx("auto", false))).toBe("auto");
		expect(readLadder(steps, ctx("auto", true))).toBeNull();
		expect(readLadder(steps, ctx("full", false))).toBe("100%");
		expect(readLadder(steps, ctx("full", true))).toBe("-100%");
	});

	test("a fraction negates by its sign, and a computed one by multiplication", () => {
		expect(readLadder(steps, ctx("1/2", true))).toBe("-50%");
		expect(readLadder(steps, ctx("7/9", true))).toBe("calc(calc(7 / 9 * 100%) * -1)");
		expect(readLadder(steps, ctx("4", true))).toBe("calc(4 * var(--spacing) * -1)");
		expect(readLadder(steps, ctx("[3px]", true))).toBe("calc(3px * -1)");
	});
});

describe("the steps a hand-written reader used to spell", () => {
	const read = (steps: ValueSteps, value: string, negative = false) =>
		readLadder(steps, contextOf(`${negative ? "-" : ""}x-${value}`));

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
