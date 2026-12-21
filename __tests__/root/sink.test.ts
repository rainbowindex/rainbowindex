/**
 * The sink a compile reports to (src/sink.ts): one copy of each message,
 * the author's silenced codes dropped, and a budget — advice capped short of
 * the hard cap, so the slots past it are kept for errors — each limit said once.
 * The Reports with no policy are report.test.ts's; which codes exist, and that
 * each has a page, is core/diagnostics-parity.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { type Diagnostic, diagnostic, placedAt } from "../../src/diagnostics.js";
import { FileReport } from "../../src/scanner/sinks.js";
import {
	ADVICE_BUDGET_SPENT,
	DiagnosticSink,
	LIMIT_REACHED,
	MAX_DIAGNOSTICS,
} from "../../src/sink.js";
import { messagesOf } from "../helpers/kit/diagnostics.js";

/** The two budget notices' text, as the sink says them. */
const LIMIT_SAID = LIMIT_REACHED.message;
const ADVICE_SPENT = ADVICE_BUDGET_SPENT.message;

/**
 * A sink whose advice budget is spent: advice, each its own text, reported
 * until the sink says so. What it holds then is the budget and the notice.
 */
function adviceSpent(): DiagnosticSink {
	const sink = new DiagnosticSink();
	for (let i = 0; i < MAX_DIAGNOSTICS; i++) {
		sink.report(diagnostic("RI-1004", `advice ${i}`));
		if (messagesOf(sink).at(-1) === ADVICE_SPENT) return sink;
	}
	throw new Error(`adviceSpent(): ${MAX_DIAGNOSTICS} advice diagnostics never spent the budget.`);
}

/** Errors, each its own text, reported to `sink` until it says the hard cap is reached. */
function fillWithErrors(sink: DiagnosticSink): void {
	for (let i = 0; i < MAX_DIAGNOSTICS && messagesOf(sink).at(-1) !== LIMIT_SAID; i++) {
		sink.report(diagnostic("RI-2001", `error ${i}`));
	}
}

describe("DiagnosticSink", () => {
	it("deduplicates exact duplicate warnings", () => {
		const sink = new DiagnosticSink();
		sink.report(diagnostic("RI-1004", "Unknown variant: foo"));
		sink.report(diagnostic("RI-1004", "Unknown variant: foo"));
		expect(messagesOf(sink)).toEqual(["[RI-1004] Unknown variant: foo"]);
	});

	it("drops a code the author silenced, before it counts against the budget", () => {
		const sink = new DiagnosticSink(({ code }) => code === "RI-1041");
		sink.report(diagnostic("RI-1041", "Could not resolve @import"));
		sink.report(diagnostic("RI-1005", "Unknown utility"));
		expect(messagesOf(sink)).toEqual(["[RI-1005] Unknown utility"]);
	});

	it("answers whether the author's comments silence a diagnostic, without keeping it", () => {
		const sink = new DiagnosticSink(({ code }) => code === "RI-1222");
		expect(sink.silences(diagnostic("RI-1222", "x"))).toBe(true);
		expect(sink.silences(diagnostic("RI-1005", "x"))).toBe(false);
		expect(new DiagnosticSink().silences(diagnostic("RI-1222", "x"))).toBe(false);
		expect(messagesOf(sink)).toEqual([]);
	});

	it("ends at the hard cap with its notice, said once, and drops what comes after", () => {
		// Errors, so the advice budget does not end it first.
		const sink = new DiagnosticSink();
		fillWithErrors(sink);
		expect(sink.diagnostics).toHaveLength(MAX_DIAGNOSTICS);
		sink.report(diagnostic("RI-2006", "first"));
		sink.report(diagnostic("RI-2006", "second"));
		expect(sink.diagnostics).toHaveLength(MAX_DIAGNOSTICS);
		expect(messagesOf(sink).at(-1)).toBe(LIMIT_SAID);
		expect(messagesOf(sink).filter((w) => w === LIMIT_SAID)).toHaveLength(1);
	});

	it("caps low-severity warnings short of the hard cap, says so once, and drops the rest", () => {
		const sink = adviceSpent();
		const held = sink.diagnostics.length;
		expect(held).toBeLessThan(MAX_DIAGNOSTICS);
		sink.report(diagnostic("RI-1101", "first"));
		sink.report(diagnostic("RI-1102", "second"));
		expect(sink.diagnostics).toHaveLength(held);
		expect(messagesOf(sink).at(-1)).toBe(ADVICE_SPENT);
		expect(messagesOf(sink).filter((w) => w === ADVICE_SPENT)).toHaveLength(1);
	});

	it("still keeps high-severity warnings after the low-severity budget is exhausted, up to the hard cap", () => {
		const sink = adviceSpent();
		sink.report(diagnostic("RI-2001", "High severity compile warning"));
		sink.report(diagnostic("RI-2002", "Another high severity compile warning"));
		expect(messagesOf(sink)).toContain("[RI-2001] High severity compile warning");
		expect(messagesOf(sink)).toContain("[RI-2002] Another high severity compile warning");
		// The slots the advice budget left are the errors' own.
		fillWithErrors(sink);
		expect(sink.diagnostics).toHaveLength(MAX_DIAGNOSTICS);
		expect(messagesOf(sink).at(-1)).toBe(LIMIT_SAID);
	});
});

describe("DiagnosticSink as a Report", () => {
	const at = (code: "RI-1035" | "RI-1124", start: number) =>
		diagnostic(code, "same text", { span: [start, start + 5] });

	it("holds a budget notice as a diagnostic like any other", () => {
		const sink = adviceSpent();
		sink.report(diagnostic("RI-2001", "an error past the advice budget"));
		const notice = sink.diagnostics.find((d) => d.code === "RI-1013");
		expect(notice?.message).toBe(ADVICE_SPENT);
		expect(notice?.span).toBeNull();
		expect(messagesOf(sink)).toContain("[RI-2001] an error past the advice budget");
	});

	it("keeps the same text at two places as two diagnostics, and dedupes a placeless report of it", () => {
		// One identity, `Problems`: a sentence at one place is one problem, at two
		// places two, and a sentence with no place is that sentence anywhere.
		const sink = new DiagnosticSink();
		sink.report(at("RI-1035", 0));
		sink.report(at("RI-1035", 10));
		sink.report(at("RI-1035", 10));
		sink.report(diagnostic("RI-1035", "same text"));
		expect(messagesOf(sink)).toEqual(["[RI-1035] same text", "[RI-1035] same text"]);
		expect(sink.diagnostics.map((d) => d.span?.[0])).toEqual([0, 10]);
	});

	it("keeps a placeless sentence once, wherever a later stage places it", () => {
		const sink = new DiagnosticSink();
		sink.report(diagnostic("RI-1035", "same text"));
		sink.report(at("RI-1035", 0));
		expect(sink.diagnostics.map((d) => d.span)).toEqual([null]);
	});

	it("holds one sentence at many places to the budget, as it holds many sentences", () => {
		const sink = new DiagnosticSink();
		for (let i = 0; i < MAX_DIAGNOSTICS; i++) sink.report(at("RI-1035", i));
		// Advice is kept up to the slots the errors keep, as many as `report`
		// keeps, then the notice once.
		expect(sink.diagnostics).toHaveLength(adviceSpent().diagnostics.length);
		expect(messagesOf(sink).at(-1)).toBe(ADVICE_SPENT);
		for (let i = 0; i < MAX_DIAGNOSTICS; i++)
			sink.report(diagnostic("RI-2001", "an error", { span: [i, i] }));
		expect(sink.diagnostics).toHaveLength(MAX_DIAGNOSTICS);
		expect(messagesOf(sink).at(-1)).toBe(LIMIT_SAID);
	});

	it("remembers a diagnostic a comment silenced, so the same text with no position stays silent", () => {
		// A suppression that answers by position alone: the sink only asks.
		const sink = new DiagnosticSink((found) => found.span?.[0] === 0);
		sink.report(at("RI-1124", 0));
		sink.report(at("RI-1035", 0));
		sink.report(diagnostic("RI-1124", "same text"));
		sink.report(diagnostic("RI-1035", "same text"));
		expect(messagesOf(sink)).toEqual([]);
	});

	it("starts a fresh sink with its comments and what they silenced, and nothing it said", () => {
		const sink = new DiagnosticSink(({ code, span }) => code === "RI-1124" || span?.[0] === 0);
		sink.report(at("RI-1035", 0));
		sink.report(diagnostic("RI-1004", "said"));
		const fresh = sink.fresh();
		expect(fresh.silences(diagnostic("RI-1124", "by its code"))).toBe(true);
		expect(messagesOf(fresh)).toEqual([]);
		// Silenced by position there, and no position to match here: still silent.
		fresh.report(diagnostic("RI-1035", "same text"));
		// Said there, and a list of its own here: said again.
		fresh.report(diagnostic("RI-1004", "said"));
		fresh.report(diagnostic("RI-1124", "by its code"));
		expect(messagesOf(fresh)).toEqual(["[RI-1004] said"]);
		expect(messagesOf(sink)).toEqual(["[RI-1004] said"]);
	});

	it("clones its diagnostics and its memory of them, sharing neither", () => {
		const sink = new DiagnosticSink();
		sink.report(diagnostic("RI-1004", "one"));
		const copy = sink.clone();
		copy.report(diagnostic("RI-1004", "one"));
		copy.report(diagnostic("RI-1004", "two"));
		expect(messagesOf(sink)).toEqual(["[RI-1004] one"]);
		expect(messagesOf(copy)).toEqual(["[RI-1004] one", "[RI-1004] two"]);
	});
});

/**
 * One sentence said with no place and the same sentence said at a place, in
 * either order, read by the two Reports that dedupe. Both keep `Problems`'s
 * rule (diagnostics.ts): a sentence with no place is that sentence anywhere,
 * so the pair is one problem, and a scan keeps what the build keeps.
 */
describe("a sentence with no place, and the same sentence placed", () => {
	const bare = diagnostic("RI-1004", "Unknown variant: foo");
	const placed = placedAt(bare, [3, 6]);
	const spansKept = (report: DiagnosticSink | FileReport, order: readonly Diagnostic[]) => {
		for (const found of order) report.report(found);
		return report.diagnostics.map(({ span }) => span);
	};

	it.each([
		["the sink, no place first", () => new DiagnosticSink(), [bare, placed], [null]],
		["the sink, placed first", () => new DiagnosticSink(), [placed, bare], [[3, 6]]],
		["FileReport, no place first", () => new FileReport(), [bare, placed], [null]],
		["FileReport, placed first", () => new FileReport(), [placed, bare], [[3, 6]]],
	] as const)("%s", (_name, make, order, kept) => {
		expect(spansKept(make(), order)).toEqual(kept);
	});
});
