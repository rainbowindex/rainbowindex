import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../../src/compile/analyze.js";
import { diagnostic } from "../../../src/diagnostics.js";
import { DiagnosticSink } from "../../../src/sink.js";
import { codesOf, heard, hearing, ownCodes, quiet, withCode } from "./diagnostics.js";

const QUOTING = '[RI-1040] ri-disable cannot silence "RI-2001": it is an error.';

describe("codesOf", () => {
	it("reads warning strings by their leading code, not by a code they quote", () => {
		expect(codesOf([QUOTING, "[RI-2001] broken"])).toEqual(["RI-1040", "RI-2001"]);
	});

	it("keeps order and repeats, and lists an uncoded message whole", () => {
		expect(codesOf(["[RI-1002] a", "no code here", "[RI-1002] b"])).toEqual([
			"RI-1002",
			"no code here",
			"RI-1002",
		]);
	});

	it("reads one warning on its own", () => {
		expect(codesOf("[RI-1106] low contrast")).toEqual(["RI-1106"]);
	});

	it("reads Diagnostics by their code field", () => {
		const { diagnostics } = analyzeProjectCSS("@color { brand: nope; }");
		expect(diagnostics.length).toBeGreaterThan(0);
		expect(codesOf(diagnostics)).toEqual(diagnostics.map((d) => d.code ?? d.message));
	});

	it("reads an analysis by its full warning list, not the diagnostics prefix", () => {
		const analysis = analyzeProjectCSS("@color { brand: nope; }");
		analysis.sink.report(diagnostic("RI-1409", "reported after the analysis"));
		expect(codesOf(analysis).at(-1)).toBe("RI-1409");
		expect(codesOf(analysis)).toHaveLength(analysis.diagnostics.length + 1);
	});

	it("reads a sink by its messages", () => {
		const sink = new DiagnosticSink();
		sink.report(diagnostic("RI-1013", "x"));
		sink.report(diagnostic("RI-1013", "x"));
		sink.report(diagnostic("RI-1041", "y"));
		expect(codesOf(sink)).toEqual(["RI-1013", "RI-1041"]);
	});

	it("reads a structured report by duck typing: code first, then message", () => {
		const report = {
			diagnostics: [
				{ code: "RI-1620", message: "[RI-1620] x" },
				{ code: null, message: "free" },
			],
		};
		expect(codesOf(report)).toEqual(["RI-1620", "free"]);
	});

	it("reads a PostCSS result and its warnings by their text", async () => {
		const plugin = {
			postcssPlugin: "warns",
			Once: (_: unknown, { result }: { result: postcss.Result }) => {
				result.warn("[RI-1037] standalone @slot");
			},
		};
		const result = await postcss([plugin]).process("a {}", { from: undefined });
		expect(codesOf(result)).toEqual(["RI-1037"]);
		expect(codesOf(result.warnings())).toEqual(["RI-1037"]);
	});
});

describe("withCode", () => {
	it("answers the full messages carrying one code", () => {
		expect(withCode([QUOTING, "[RI-2001] broken", "[RI-2001] again"], "RI-2001")).toEqual([
			"[RI-2001] broken",
			"[RI-2001] again",
		]);
	});
});

describe("ownCodes", () => {
	it("reads a result's own diagnostics, where codesOf reads everything its sink heard", () => {
		const analysis = analyzeProjectCSS("@color { brand: nope; }");
		analysis.sink.report(diagnostic("RI-1004", "said later"));
		expect(codesOf(analysis)).toEqual([...ownCodes(analysis), "RI-1004"]);
		expect(ownCodes(analysis)).not.toContain("RI-1004");
	});
});

describe("quiet", () => {
	it("hands back the value of a run that reported nothing", () => {
		expect(quiet("q()", "loud()", heard([]), 42)).toBe(42);
	});

	it("throws for a run that warned, naming the loud reader and each warning", () => {
		expect(() => quiet('q("x")', "loud()", heard(["[RI-1004] nope"]), 42)).toThrow(
			/^q\("x"\) warned; read it with loud\(\) to assert on:\n\[RI-1004\] nope$/,
		);
	});
});

describe("hearing", () => {
	it("hands back what a reader returned and what it reported, in order", () => {
		const read = hearing((report) => {
			report.report(diagnostic("RI-1004", "first"));
			report.report(diagnostic("RI-1035", "second"));
			return 42;
		});
		expect(read).toEqual({
			value: 42,
			found: [diagnostic("RI-1004", "first"), diagnostic("RI-1035", "second")],
			warnings: ["[RI-1004] first", "[RI-1035] second"],
			codes: ["RI-1004", "RI-1035"],
		});
	});

	it("hears an async reader once it settles, what it said after its first await included", async () => {
		const read = hearing(async (report) => {
			report.report(diagnostic("RI-1004", "before"));
			await Promise.resolve();
			report.report(diagnostic("RI-1035", "after"));
			return "done";
		});
		expect(read).toBeInstanceOf(Promise);
		expect(await read).toMatchObject({ value: "done", codes: ["RI-1004", "RI-1035"] });
	});
});
