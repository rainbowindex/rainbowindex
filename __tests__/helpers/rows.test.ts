import { describe, expect, it } from "vitest";
import { LAYOUT } from "../../src/utilities/layout.js";
import { emitted, emits, everyStatic, expectInOrder, rows } from "./rows.js";

describe("rows", () => {
	const seen: string[] = [];
	describe("over a record, a map and a list of entries", () => {
		rows({ a: 1, b: 2 }, (name, value) => {
			seen.push(`${name}=${value}`);
		});
		rows(new Map([["c", 3]]), (name, value) => {
			seen.push(`${name}=${value}`);
		});
		rows(
			[
				["d", 4],
				["e", 5],
			],
			(name, value) => {
				seen.push(`${name}=${value}`);
			},
			{ e: "the row a test leaves out, with why" },
		);
	});

	it("runs each row once, in the table's order, and none it leaves out", () => {
		expect(seen).toEqual(["a=1", "b=2", "c=3", "d=4"]);
	});

	it("refuses a table that names a row twice", () => {
		expect(() =>
			rows(
				[
					["a", 1],
					["a", 2],
				],
				() => {},
			),
		).toThrow(/lists a twice/);
	});

	it("refuses a reason that names no row of the table", () => {
		expect(() => rows({ a: 1, b: 2 }, () => {}, { gone: "a row the table dropped" })).toThrow(
			/no row gone: drop the entry/,
		);
	});

	it("refuses a table with no row left to test", () => {
		expect(() => rows({ a: 1 }, () => {}, { a: "every row left out" })).toThrow(/no row left/);
	});
});

describe("emitted", () => {
	it("answers a class's declarations as entries, in the order it emits them", () => {
		expect(emitted("box-decoration-clone")).toEqual([
			["-webkit-box-decoration-break", "clone"],
			["box-decoration-break", "clone"],
		]);
	});

	it("answers null for a class nothing answers", () => {
		expect(emitted("not-a-utility")).toBeNull();
	});

	it("throws on a class that warns, as declsOf does", () => {
		expect(() => emitted("fluid-nope")).toThrow(/resolveClass/);
	});
});

describe("emits", () => {
	emits([
		["size-4", { width: "calc(4 * var(--spacing))", height: "calc(4 * var(--spacing))" }],
		["object-left-top", null],
	]);
});

describe("everyStatic", () => {
	const some = Object.fromEntries(
		["flex", "sr-only", "box-decoration-clone"].map((cls) => [cls, { ...LAYOUT.statics }[cls]!]),
	);
	everyStatic(some);
});

describe("expectInOrder", () => {
	it("holds needles found in the order listed", () => {
		expectInOrder(".a { } .b { } .c { }", [".a", ".c"]);
	});

	it("fails on a needle the text does not hold, which a pair of indexOf calls passes", () => {
		expect(() => expectInOrder(".b { }", [".a", ".b"])).toThrow(/not in the text/);
	});

	it("fails on an inversion", () => {
		expect(() => expectInOrder(".b { } .a { }", [".a", ".b"])).toThrow(/out of order/);
	});
});

describe("emits, with what every row shares", () => {
	describe("a nested selector, checked on every row", () => {
		emits(
			[
				["divide-x-reverse", { "--ri-divide-x-reverse": "1" }],
				["divide-dashed", { "border-style": "dashed" }],
			],
			undefined,
			{ nestedSelector: ":where(& > :not(:last-child))" },
		);
	});

	describe("the codes each row reports", () => {
		emits([["p-full", { padding: "100%" }]], undefined, { codes: ["RI-1018"] });
	});
});
