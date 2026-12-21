import { describe, expect, it } from "vitest";
import { LAYOUT } from "../../../src/utilities/layout.js";
import { resolveClass } from "../engine/resolve.js";
import { faults, rows } from "./rows.js";
import { emitted, emits, everyStatic } from "../engine/emits.js";
import { themeOf } from "../engine/theme.js";

/** A utility that sets one property twice: a fallback, then the value that wins where it is read. */
const FALLBACK = themeOf("@utility fallback { width: 100vh; width: 100dvh; }");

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

	it("lists a property set twice twice, in order", () => {
		expect(emitted("fallback", FALLBACK)).toEqual([
			["width", "100vh"],
			["width", "100dvh"],
		]);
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

describe("emits, with a row written as entries", () => {
	emits(
		[
			[
				"fallback",
				[
					["width", "100vh"],
					["width", "100dvh"],
				],
			],
		],
		FALLBACK,
	);

	it("fails a record row for a class that sets a property twice", () => {
		const resolved = resolveClass("fallback", FALLBACK);
		expect(resolved.emitted).not.toEqual(Object.entries(resolved.decls ?? {}));
	});
});

describe("everyStatic", () => {
	const some = Object.fromEntries(
		["flex", "sr-only", "box-decoration-clone"].map((cls) => [cls, { ...LAYOUT.statics }[cls]!]),
	);
	everyStatic(some);
});

describe("faults", () => {
	it("lists each item a check finds fault with, by name, in order", () => {
		expect(faults([1, 2, 3, 4], (n) => (n % 2 === 0 ? "even" : null))).toEqual([
			"2: even",
			"4: even",
		]);
		expect(
			faults(
				[{ id: "a" }],
				() => "bad",
				({ id }) => id,
			),
		).toEqual(["a: bad"]);
	});

	it("refuses a list with nothing to check", () => {
		expect(() => faults([], () => null)).toThrow("a fault list over nothing");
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
