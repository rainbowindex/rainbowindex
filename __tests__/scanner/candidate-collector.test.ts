import { describe, expect, test } from "vitest";
import { mulberry32 } from "../../scripts/lib/prng.mjs";
import {
	CandidateCollector,
	type ClassCandidate,
	type ClassContextOrigin,
} from "../../src/scanner/sinks.js";
import { DISCARD } from "../../src/report.js";

// ---------------------------------------------------------------------------
// CandidateCollector — context resolution sweep
// ---------------------------------------------------------------------------
// finish() replaced a candidates x contexts scan with a sweep. These tests pin
// the exact semantics of the old algorithm: narrowest containing context wins,
// equal widths broken by insertion order, and no-context candidates stay "plain".

interface ContextSpec {
	start: number;
	end: number;
	origin: ClassContextOrigin;
	helper?: string;
}

function build(contexts: ContextSpec[], spans: Array<[string, number, number]>): ClassCandidate[] {
	const collector = new CandidateCollector(DISCARD);
	for (const context of contexts) {
		collector.mark(context.start, context.end, context.origin, context.helper ?? null);
	}
	// In a class list: these tests pin CONTAINMENT, so the spans must be
	// eligible for it. Only a candidate a class list read inherits a context's
	// origin — a whole-file token never does, whatever contains it.
	for (const [value, start, end] of spans) {
		collector.add(value, start, end - start, { list: { start, end } });
	}
	return collector.finish();
}

/** The pre-sweep algorithm, verbatim: scan every context per candidate,
 *  keep the first strictly-narrowest containing one (insertion order). */
function referenceAssign(
	candidate: ClassCandidate,
	contexts: ContextSpec[],
): Pick<ClassCandidate, "origin" | "helperName" | "callId"> {
	let best: (ContextSpec & { id: number }) | null = null;
	for (const [id, context] of contexts.entries()) {
		if (context.start <= candidate.start && candidate.end <= context.end) {
			if (!best || context.end - context.start < best.end - best.start) {
				best = { ...context, id };
			}
		}
	}
	if (!best) return { origin: "plain", helperName: undefined, callId: undefined };
	return {
		origin: best.origin,
		helperName: best.helper,
		callId: best.origin === "helper" || best.origin === "safelist" ? best.id : undefined,
	};
}

/**
 * What each candidate was assigned, in order, as `value: origin`, then the
 * helper's name and `#` the call's id where it has them: `b: helper clsx #1`.
 * The id is the collector's own, the index of the context it marked: unlike
 * the kit's `assignments`, which renumbers calls for a whole reading, these
 * tests pin which mark a candidate took.
 */
function rawAssignments(candidates: ClassCandidate[]): string[] {
	return candidates.map(({ value, origin, helperName, callId }) =>
		[`${value}: ${origin}`, helperName, callId === undefined ? undefined : `#${callId}`]
			.filter((part) => part !== undefined)
			.join(" "),
	);
}

describe("CandidateCollector context resolution", () => {
	test("nested, disjoint, and adjacent contexts with boundary candidates", () => {
		const contexts: ContextSpec[] = [
			{ start: 10, end: 50, origin: "attribute" }, // outer, id 0
			{ start: 20, end: 40, origin: "helper", helper: "clsx" }, // nested, id 1
			{ start: 50, end: 60, origin: "attribute" }, // adjacent to outer, id 2
			{ start: 70, end: 80, origin: "safelist", helper: "safelist" }, // disjoint, id 3
		];
		const candidates = build(contexts, [
			["a", 10, 15], // start == outer.start
			["b", 20, 25], // start == nested.start -> narrowest wins
			["c", 35, 40], // end == nested.end
			["d", 45, 50], // end == outer.end, NOT inside [50,60)
			["e", 50, 55], // start == adjacent.start
			["f", 62, 66], // outside every context
			["g", 70, 80], // exactly the safelist span
			["h", 5, 12], // straddles outer.start -> not contained
		]);
		expect(rawAssignments(candidates)).toEqual([
			"h: plain",
			"a: attribute",
			"b: helper clsx #1",
			"c: helper clsx #1",
			"d: attribute",
			"e: attribute",
			"f: plain",
			"g: safelist safelist #3",
		]);
	});

	test("equal-width tie goes to the earlier-inserted context", () => {
		const contexts: ContextSpec[] = [
			{ start: 0, end: 10, origin: "helper", helper: "first" },
			{ start: 0, end: 10, origin: "helper", helper: "second" },
		];
		const [candidate] = build(contexts, [["x", 2, 6]]);
		expect(candidate.helperName).toBe("first");
		expect(candidate.callId).toBe(0);
	});

	test("narrowest wins regardless of insertion order", () => {
		const contexts: ContextSpec[] = [
			{ start: 5, end: 15, origin: "helper", helper: "inner" },
			{ start: 0, end: 100, origin: "attribute" },
		];
		const [candidate] = build(contexts, [["x", 6, 9]]);
		expect(candidate.origin).toBe("helper");
		expect(candidate.helperName).toBe("inner");
	});

	test("matches the old full-scan exactly on randomized overlapping layouts", () => {
		// Seeded (scripts/lib/prng.mjs): deterministic layouts, so failures reproduce.
		const rand = mulberry32(0xc0ffee);
		const origins: ClassContextOrigin[] = ["attribute", "helper", "safelist"];
		for (let round = 0; round < 25; round++) {
			const contexts: ContextSpec[] = [];
			for (let i = 0; i < 12; i++) {
				const start = Math.floor(rand() * 60);
				const origin = origins[Math.floor(rand() * origins.length)];
				contexts.push({
					start,
					end: start + 1 + Math.floor(rand() * 30),
					origin,
					helper: origin === "attribute" ? undefined : `h${i}`,
				});
			}
			const spans: Array<[string, number, number]> = [];
			for (let i = 0; i < 20; i++) {
				const start = Math.floor(rand() * 70);
				spans.push([`c${i}`, start, start + 1 + Math.floor(rand() * 8)]);
			}
			const candidates = build(contexts, spans);
			for (const candidate of candidates) {
				expect({
					value: candidate.value,
					origin: candidate.origin,
					helperName: candidate.helperName,
					callId: candidate.callId,
				}).toEqual({ value: candidate.value, ...referenceAssign(candidate, contexts) });
			}
		}
	});
});

// ---------------------------------------------------------------------------
// Provenance — containment alone must not certify a class
// ---------------------------------------------------------------------------
// The sink is a pure collector: a class list's add carries its list, and each
// mark carries its origin. No call reads what an earlier one set.

const LIST = { start: 0, end: 40 };

describe("origin provenance", () => {
	test("a whole-file-scan token never inherits a context it sits inside", () => {
		const collector = new CandidateCollector(DISCARD);
		collector.mark(0, 40, "helper", "ri");
		collector.add("mode", 3, 4, {}); // a comment's word, from the file scan
		collector.add("p-2", 10, 3, { list: LIST }); // tokenized inside the call
		expect(rawAssignments(collector.finish())).toEqual(["mode: plain", "p-2: helper ri #0"]);
	});

	test("the file scan reading a place a class list read changes nothing", () => {
		const collector = new CandidateCollector(DISCARD);
		collector.mark(0, 40, "attribute", null);
		collector.add("flex", 5, 4, { list: LIST });
		collector.add("flex", 5, 4, {});
		const candidates = collector.finish();
		expect(rawAssignments(candidates)).toEqual(["flex: attribute"]);
		expect(candidates[0].list).toEqual(LIST);
	});

	test("an expression mark wins over the enclosing helper context by width", () => {
		const collector = new CandidateCollector(DISCARD);
		collector.mark(0, 40, "helper", "ri");
		collector.mark(8, 17, "expression");
		collector.add("default", 9, 7, { list: LIST });
		collector.add("p-2", 20, 3, { list: LIST });
		expect(rawAssignments(collector.finish())).toEqual([
			"default: expression",
			"p-2: helper ri #0",
		]);
	});

	test("an empty context marks nothing", () => {
		const collector = new CandidateCollector(DISCARD);
		collector.mark(5, 5, "helper", "ri");
		collector.add("p-2", 5, 3, { list: LIST });
		expect(rawAssignments(collector.finish())).toEqual(["p-2: plain"]);
	});
});
