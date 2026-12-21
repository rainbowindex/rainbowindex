import { describe, expect, it } from "vitest";
import { diagnosticUrl } from "../../../src/diagnostics.js";
import {
	captureConsole,
	consoleFromHere,
	printedMessages,
	printedMessagesOf,
	printedReadsOf,
} from "./console.js";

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
		console.error(`  ${diagnosticUrl("RI-1604")}`);
		console.error("  [RI-1404] Skipped a line.");
		expect(out.said()).toBe("Wrote a.css\nWrote b.css");
		expect(out.printed()).toEqual([
			"[RI-1604] src/x.ts was kept as src/x.ts.bak.",
			"[RI-1404] Skipped a line.",
		]);
		expect(out.printedCodes()).toEqual(["RI-1604", "RI-1404"]);
	});

	it("reads the built CLI's stderr as it reads the console's lines", () => {
		const stderr = `[RI-1604] x\n  ${diagnosticUrl("RI-1604")}\n`;
		expect(printedMessagesOf(stderr)).toEqual(printedMessages(stderr.trimEnd().split("\n")));
		expect(printedMessagesOf(stderr)).toEqual(["[RI-1604] x"]);
	});

	it("reads a message of two lines as one, as a capture holds it", () => {
		const message = "[RI-1624] No entry found.\nPoint at it with --css <file>.";
		const stderr = `  ${message}\n    ${diagnosticUrl("RI-1624")}\n[rainbowindex] Done.\n`;
		expect(printedMessagesOf(stderr)).toEqual(
			printedMessages([`  ${message}`, "[rainbowindex] Done."]),
		);
		expect(printedMessagesOf(stderr)).toEqual([message, "[rainbowindex] Done."]);
		expect(printedMessagesOf("")).toEqual([]);
	});

	it("reads a process's stdout and stderr as a capture's", () => {
		const run = printedReadsOf("a\nb\n", "[RI-1604] x\nand y\n[RI-1404] z\n");
		expect(run.said()).toBe("a\nb");
		expect(run.printed()).toEqual(["[RI-1604] x\nand y", "[RI-1404] z"]);
		expect(run.printedCodes()).toEqual(["RI-1604", "RI-1404"]);
	});
});
