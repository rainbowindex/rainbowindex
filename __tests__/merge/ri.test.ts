/**
 * `ri()` itself (merge/index.ts, and merge/inputs.ts for what it takes): what
 * it takes, how it splits a class list, the order it keeps, and `!` as a
 * namespace of its own.
 *
 * What it keeps for each family of classes is merge/resolve.test.ts's; what a
 * variant stack does to a claim is merge/variants.test.ts's; the cache in front
 * of every merge, and what is published, merge/published.test.ts's. Everything
 * here reads a bound instance, which merges the same way (helpers/merge.ts),
 * but for a value only a fresh module's default `ri()` can show.
 */

import { describe, expect, test } from "vitest";
import type { ClassInput } from "../../src/merge/index.js";
import { consoleFromHere } from "../helpers/console.js";
import { calls, merges, riFor } from "../helpers/merge.js";
import { freshImport } from "../helpers/modules.js";
import { compileClasses } from "../helpers/rules.js";

const ri = riFor();

/** Every falsy value a caller can hand in; `flattenInputs` drops each one. */
const FALSY: readonly ClassInput[] = [
	false,
	null,
	undefined,
	"",
	0 as unknown as ClassInput,
	Number.NaN as unknown as ClassInput,
];

describe("what ri() takes", () => {
	calls(
		[
			["no argument", [], ""],
			["an empty string", [""], ""],
			["only falsy arguments", [null, undefined, false], ""],
			["every falsy value", FALSY, ""],
			["one class", ["flex"], "flex"],
			["one arbitrary value", ["p-[20px]"], "p-[20px]"],
			["a class no family claims", ["unknown-class"], "unknown-class"],
			["one class three times", ["p-4 p-4 p-4"], "p-4"],
			["one class in two arguments", ["p-4", "p-4"], "p-4"],
			["whitespace around and between", ["  p-4  m-4  "], "p-4 m-4"],
			["false between two arguments", ["flex", false, "items-center"], "flex items-center"],
			["null between two arguments", ["flex", null, "items-center"], "flex items-center"],
			["undefined between two arguments", ["flex", undefined, "items-center"], "flex items-center"],
			["the conditional pattern", ["flex", false && "x"], "flex"],
			[
				"conditionals, one true and one false",
				["flex", true && "bg-blue-500", false && "opacity-50"],
				"flex bg-blue-500",
			],
			["a nested array", [["flex", "items-center"], "p-4"], "flex items-center p-4"],
			[
				"deeply nested arrays holding falsy values",
				[["flex", [null, ["items-center", false]]], "p-4"],
				"flex items-center p-4",
			],
			["empty strings in an array", [["", "flex", ""]], "flex"],
			["an array beside a string", ["flex", ["p-2", "p-4"]], "flex p-4"],
			["false inside a nested array", [["flex", [false, "items-center"]]], "flex items-center"],
			// clsx-style objects and numbers are skipped, never stringified or thrown on.
			["an object and a zero", ["p-4", { active: true } as never, 0 as never], "p-4"],
			["a number", ["p-4", 5 as never], "p-4"],
			["an object", ["flex", { p: 4 } as never], "flex"],
			["only an object", [{ active: true } as never], ""],
		],
		ri,
	);

	// A bracket does not hold a space. The browser splits `class` at whitespace,
	// so `p-[1px 2px]` is the two tokens `p-[1px` and `2px]` however it is passed
	// — one string or two, raw or in an array — and the two paths to a cache key
	// cannot disagree about it. `ri()` used to keep a bracketed space inside one
	// token, which is a class no element carries.
	test.each<[string, readonly ClassInput[]]>([
		["one string", ["p-[1px 2px]", "p-4"]],
		["two strings", ["p-[1px", "2px]", "p-4"]],
		["an array of one string", [["p-[1px 2px]"], "p-4"]],
		["an array of two strings", [["p-[1px", "2px]"], "p-4"]],
	])("splits a class list at whitespace, brackets or not: %s", (_what, inputs) => {
		expect(ri(...inputs)).toBe("2px] p-4");
		// Asked again, so the answer is read back from the cache too.
		expect(ri(...inputs)).toBe("2px] p-4");
	});

	// A class list splits where a `class` attribute does: at ASCII whitespace,
	// which is CSS's set. A no-break space, a vertical tab or another Unicode
	// space is part of the class beside it, as the browser reads it, so
	// `p-2\u00a0p-4` is one class that matches no rule, not two that merge. The
	// compiler splits a class list given as one string the same way, so the two
	// cannot read one string as different classes. `ri()` used to split at
	// JavaScript's `\s`, which takes all of them.
	test.each([" ", "\t", "\n", "\r", "\f"])(
		"splits a class list at %j, as the compiler does",
		(space) => {
			expect(ri(`p-2${space}p-4`)).toBe("p-4");
			expect(ri(`${space}p-2${space}${space}m-4${space}`)).toBe("p-2 m-4");
			expect(compileClasses(`p-2${space}m-4`).rules).toHaveLength(2);
		},
	);

	test.each(["\u00a0", "\v", "\u2003", "\u3000", "\ufeff", "\u2028"])(
		"keeps %j inside the class beside it, as the compiler does",
		(space) => {
			expect(ri(`p-2${space}p-4`)).toBe(`p-2${space}p-4`);
			expect(ri(`one${space}class`, "two")).toBe(`one${space}class two`);
			expect(ri(`${space}p-2`)).toBe(`${space}p-2`);
			expect(compileClasses(`p-2${space}m-4`).rules).toEqual([]);
		},
	);

	test("reads strings and arrays of them as one class list", () => {
		expect(ri("p-2 bg-red-500", "p-4")).toBe(ri(["p-2 bg-red-500"], ["p-4"]));
		// A falsy value in any position, which the fast path skips and the
		// flattening drops, contributes nothing.
		for (const falsy of FALSY) {
			const flattened = ri(["p-2 bg-red-500", "p-4"]);
			expect(ri(falsy, "p-2 bg-red-500", "p-4")).toBe(flattened);
			expect(ri("p-2 bg-red-500", falsy, "p-4")).toBe(flattened);
			expect(ri("p-2 bg-red-500", "p-4", falsy)).toBe(flattened);
			expect(ri("p-2 bg-red-500", falsy, "p-4")).toBe("bg-red-500 p-4");
		}
	});
});

describe("the order ri() keeps", () => {
	// Named for the call, not for its classes: one class list in one argument
	// and in three are two calls, and the same merge.
	calls(
		(
			[
				[["flex items-center p-4"], "flex items-center p-4"],
				[["flex items-center", "p-4 m-2"], "flex items-center p-4 m-2"],
				[
					["flex items-center justify-between p-4 bg-white"],
					"flex items-center justify-between p-4 bg-white",
				],
				[["flex", "items-center", "p-4"], "flex items-center p-4"],
				// The survivors keep the order they were written in; a class that wins its
				// property stays where the winner was written.
				[["flex p-2 items-center", "p-4"], "flex items-center p-4"],
				[["block flex-1 p-4 m-2", "inline-block p-8"], "flex-1 m-2 inline-block p-8"],
				// A component's base classes and a variant's overrides.
				[
					["flex items-center p-4 bg-white text-black rounded-lg", "p-6 bg-blue-500 text-white"],
					"flex items-center rounded-lg p-6 bg-blue-500 text-white",
				],
			] as const
		).map(([inputs, output]) => [JSON.stringify(inputs), inputs, output] as const),
		ri,
	);
});

describe("`!` is a namespace of its own", () => {
	merges(
		{
			"an important class beside a normal one, and two important ones": [
				// `p-4!` beats a later `p-2` whatever the order, so dropping either side
				// changes what renders: an important and a normal class never dominate
				// each other.
				[["p-2", "p-4!"], "p-2 p-4!"],
				[["p-4!", "p-2"], "p-4! p-2"],
				[["block", "flex!"], "block flex!"],
				// Two important classes still merge.
				[["p-4!", "p-2!"], "p-2!"],
				[["flex!", "block!"], "block!"],
				[["hover:p-4!", "hover:p-2!"], "hover:p-2!"],
			],
		},
		ri,
	);
});

/**
 * A value `ri()` cannot read — an object, a number — is skipped (see "what ri()
 * takes"); in development it also says RI-2015 on the console, at most once in
 * a burst, and in production nothing. The default `ri()` of a fresh module,
 * which reads `NODE_ENV` as it loads.
 */
describe("ri() given an input that is not a string, an array or falsy", () => {
	/** The default `ri()` of a module loaded under `NODE_ENV`, read with no type. */
	async function riUnder(env: string): Promise<(...inputs: unknown[]) => string> {
		const { ri } = await freshImport(() => import("../../src/merge/index.js"), {
			env: { NODE_ENV: env },
		});
		return ri as (...inputs: unknown[]) => string;
	}

	test("says RI-2015 in development, throttled, and skips the value", async () => {
		const ri = await riUnder("development");
		const out = consoleFromHere();
		expect(ri("p-4", { active: true })).toBe("p-4");
		expect(ri("p-4", 5)).toBe("p-4");
		expect(out.warns).toHaveLength(1);
		expect(out.warns[0]).toMatch(
			/^\[RI-2015\] ri\(\) inputs must be strings, arrays or falsy, and this one is object\./,
		);
	});

	test("says nothing under NODE_ENV=production", async () => {
		const ri = await riUnder("production");
		const out = consoleFromHere();
		expect(ri("p-4", { active: true })).toBe("p-4");
		expect(out.warns).toEqual([]);
	});
});
