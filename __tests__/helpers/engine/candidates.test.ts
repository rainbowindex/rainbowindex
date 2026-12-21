import { describe, expect, it } from "vitest";
import {
	CLASS_HELPER_NAMES,
	CLASS_MAP_HELPER_NAMES,
	VARIANT_HELPER_NAMES,
} from "../../../src/scanner/helper-names.js";
import {
	assignments,
	buildClasses,
	candidatesOf,
	EACH_DIALECT,
	everyDialect,
	expectReading,
	HELPERS,
	keptAndDropped,
	read,
	readFile,
} from "./candidates.js";
import { spanText } from "../kit/spans.js";

describe("readFile", () => {
	it("reads both readings of a file, the editor's candidates and the build's classes", () => {
		const read = readFile({ path: "/p/a.html", content: '<div class="p-4 flex"></div>' });
		expect(read.candidates.map(({ value }) => value)).toEqual(["p-4", "flex"]);
		expect(read.classes).toEqual(new Set(["p-4", "flex"]));
		expect(read.codes).toEqual([]);
	});

	it("hands back what the scan reported, each with the span the editor puts it at", () => {
		const group = "hover:{p-1 p-2}";
		const content = `<i class="m-1 ${group}"></i>`;
		const { codes, found } = readFile({ path: "/p/a.html", content });
		expect(codes).toEqual(["RI-1413"]);
		expect(spanText(content, found[0])).toBe(group);
	});

	it("is what candidatesOf answers", () => {
		const input = { path: "/p/a.tsx", content: 'export const A = () => <b className="m-2" />;' };
		expect(candidatesOf(input)).toEqual(readFile(input).candidates);
	});

	it("reads the build's class set as buildClasses does, which checks nothing besides", () => {
		const input = { path: "/p/a.html", content: '<div class="p-4 hover:{p-1 p-2}"></div>' };
		expect(buildClasses(input)).toEqual(readFile(input).classes);
	});
});

describe("a reading row", () => {
	it("says of each value its origin, absent, or read with any origin", () => {
		expectReading({
			path: "/p/a.html",
			content: '<div class="p-4"></div>\n<b class="flex"></b>',
			values: { "p-4": "attribute", flex: "read", "m-2": "absent" },
		});
	});

	it("fails on a value the file reads otherwise", () => {
		expect(() =>
			expectReading({
				path: "/p/a.html",
				content: '<div class="p-4"></div>',
				values: { "p-4": "absent" },
			}),
		).toThrow("expected");
	});

	it("checks the helper each class is read by, and which named values are authored", () => {
		const row = {
			path: "/p/a.ts",
			content: 'const a = cn("p-2", on && "m-4"); // flex',
			values: { "p-2": "helper", "m-4": "helper", flex: "read" },
		} as const;
		expectReading({ ...row, helpers: { "p-2": "cn", "m-4": "cn" }, authored: ["p-2", "m-4"] });
		expect(() => expectReading({ ...row, helpers: { "p-2": "clsx" } })).toThrow(/helper/);
		expect(() => expectReading({ ...row, authored: ["p-2", "m-4", "flex"] })).toThrow(/authored/);
	});

	it("reads a kept/dropped pair, or values read with any origin, as values", () => {
		expect(keptAndDropped(["p-4"], ["m-2"])).toEqual({ "p-4": "read", "m-2": "absent" });
		expect(read("p-4", "m-2")).toEqual({ "p-4": "read", "m-2": "read" });
	});

	it("writes one class list in every dialect, a row each", () => {
		const table = everyDialect("p-4 flex", read("p-4", "flex"));
		expect(table.map(([name]) => name)).toEqual(EACH_DIALECT.map(([name]) => `in .${name}`));
		for (const [, row] of table) expectReading(row);
		expect(everyDialect("p-4", read("p-4"), "a class list").map(([name]) => name)).toEqual(
			EACH_DIALECT.map(([name]) => `a class list in .${name}`),
		);
	});

	it("numbers a reading's calls in the order they first appear", () => {
		const { candidates } = readFile({ path: "/p/a.ts", content: 'cn("p-2"); ri("m-1", "p-4");' });
		expect(assignments(candidates, ["m-1", "p-4", "p-2", "gap-2"])).toEqual([
			"m-1: helper ri #0",
			"p-4: helper ri #0",
			"p-2: helper cn #1",
			"gap-2: absent",
		]);
	});
});

describe("the kit's enumerations", () => {
	it("has a row for every dialect and every helper name the scanner reads", () => {
		expect(EACH_DIALECT.length).toBeGreaterThan(0);
		expect(HELPERS.map(({ name }) => name)).toEqual([
			...CLASS_HELPER_NAMES,
			...VARIANT_HELPER_NAMES,
			...CLASS_MAP_HELPER_NAMES,
		]);
	});
});
