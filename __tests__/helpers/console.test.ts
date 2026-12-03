import { describe, expect, it } from "vitest";
import { DOCS_ORIGIN } from "../../src/diagnostics.js";
import { captureConsole, consoleFromHere, printedMessages } from "./console.js";
import { printedOf } from "./dist.js";

describe("captureConsole", () => {
	const out = captureConsole();

	it("hears each call, its arguments joined", () => {
		console.warn("a", 1);
		console.error("b");
		expect(out.warns).toEqual(["a 1"]);
		expect(out.errors).toEqual(["b"]);
	});

	it("starts each test empty", () => {
		expect(out.warns).toEqual([]);
	});
});

describe("consoleFromHere", () => {
	it("hears the console from the call on, read the way captureConsole reads it", () => {
		const out = consoleFromHere();
		console.warn("c", { d: 1 });
		console.log("e");
		expect(out.warns).toEqual(["c [object Object]"]);
		expect(out.logs).toEqual(["e"]);
	});
});

describe("what a command printed", () => {
	const out = captureConsole();

	it("is what it said, its messages, and their codes", () => {
		console.log("Wrote a.css");
		console.log("Wrote b.css");
		console.error("[RI-1604] src/x.ts was kept as src/x.ts.bak.");
		console.error(`  ${DOCS_ORIGIN}/d/RI-1604`);
		console.error("  [RI-1404] Skipped a line.");
		expect(out.said()).toBe("Wrote a.css\nWrote b.css");
		expect(out.printed()).toEqual([
			"[RI-1604] src/x.ts was kept as src/x.ts.bak.",
			"[RI-1404] Skipped a line.",
		]);
		expect(out.printedCodes()).toEqual(["RI-1604", "RI-1404"]);
	});

	it("reads the built CLI's stderr as it reads the console's lines", () => {
		const stderr = `[RI-1604] x\n  ${DOCS_ORIGIN}/d/RI-1604\n`;
		expect(printedOf(stderr)).toEqual(printedMessages(stderr.trimEnd().split("\n")));
		expect(printedOf(stderr)).toEqual(["[RI-1604] x"]);
	});
});
