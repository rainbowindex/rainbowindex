/**
 * The Reports with no policy (src/report.ts): one that keeps what it hears,
 * one that drops it, the dev console, and a Report that says each code at most
 * once per interval. The sink, the Report with a policy, is sink.test.ts's.
 */

import { describe, expect, it, vi } from "vitest";
import { diagnostic } from "../../src/diagnostics.js";
import { collect, DEV_CONSOLE, DISCARD, throttled } from "../../src/report.js";
import { consoleFromHere } from "../helpers/kit/console.js";
import { codesOf } from "../helpers/kit/diagnostics.js";

describe("collect", () => {
	it("keeps every diagnostic it hears, in order, repeats and all", () => {
		const said = collect();
		const first = diagnostic("RI-1004", "first");
		said.report(first);
		said.report(diagnostic("RI-1005", "second"));
		said.report(first);
		expect(said.found).toEqual([first, diagnostic("RI-1005", "second"), first]);
	});
});

describe("throttled", () => {
	it("says each code once per interval, the first at once", () => {
		vi.useFakeTimers();
		try {
			const said = collect();
			const report = throttled(said, 1000);
			report.report(diagnostic("RI-2006", "first"));
			report.report(diagnostic("RI-2006", "again, too soon"));
			report.report(diagnostic("RI-2012", "another code"));
			vi.advanceTimersByTime(1000);
			report.report(diagnostic("RI-2006", "after the interval"));
			expect(codesOf(said)).toEqual(["RI-2006", "RI-2012", "RI-2006"]);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("DISCARD and DEV_CONSOLE", () => {
	it("DISCARD drops what it hears, for a caller that wants silence", () => {
		const out = consoleFromHere();
		expect(() => DISCARD.report(diagnostic("RI-1004", "dropped"))).not.toThrow();
		expect(out.warns).toEqual([]);
	});

	it("DEV_CONSOLE prints the message, for a code only it says", () => {
		const out = consoleFromHere();
		DEV_CONSOLE.report(diagnostic("RI-1301", "printed"));
		expect(out.warns).toEqual(["[RI-1301] printed"]);
	});
});
