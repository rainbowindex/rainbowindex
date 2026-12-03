/**
 * The one candidate per class the author wrote: the sweep (`outermostCandidates`,
 * scanner/outermost.ts) held to its definition on random layouts, and
 * `authoredCandidates` (scanner/candidates.ts) on the scanner's own output,
 * where the JS and HTML extractors must agree and two passes that read one
 * place differently leave one candidate.
 */

import { describe, expect, test } from "vitest";
import { mulberry32 } from "../../bench/src/prng.mjs";
import { authoredCandidates } from "../../src/scanner/candidates.js";
import { outermostCandidates } from "../../src/scanner/outermost.js";
import type { ClassCandidate } from "../../src/scanner/sinks.js";
import { candidatesOf } from "../helpers/candidates.js";

// ---------------------------------------------------------------------------
// outermostCandidates
// ---------------------------------------------------------------------------
// One sweep over the spans sorted by start, ends descending, held here to the
// definition written the slow way: a candidate stays unless another span — a
// candidate's or a group prefix — strictly contains it, the first of identical
// spans in input order stays, and what stays comes back in source order.

function outermostByDefinition(candidates: readonly ClassCandidate[]): ClassCandidate[] {
	const spans = candidates.flatMap((c) => (c.groupPrefix ? [c, c.groupPrefix] : [c]));
	const contains = (a: { start: number; end: number }, b: ClassCandidate) =>
		a.start <= b.start && a.end >= b.end && (a.start !== b.start || a.end !== b.end);
	const seen = new Set<string>();
	const kept: ClassCandidate[] = [];
	for (const candidate of candidates) {
		if (spans.some((span) => contains(span, candidate))) continue;
		const key = `${candidate.start}:${candidate.end}`;
		if (seen.has(key)) continue;
		seen.add(key);
		kept.push(candidate);
	}
	return kept.sort((a, b) => a.start - b.start);
}

describe("outermostCandidates", () => {
	test("keeps exactly what the definition keeps, on random layouts", () => {
		// Seeded (bench/src/prng.mjs), so a failing layout reproduces.
		const next = mulberry32(11);
		const random = (n: number) => Math.floor(next() * n);
		for (let round = 0; round < 500; round++) {
			const candidates: ClassCandidate[] = Array.from({ length: 1 + random(12) }, (_, i) => {
				const start = random(30);
				const candidate: ClassCandidate = {
					value: `c${i}`,
					start,
					end: start + 1 + random(8),
					origin: "plain",
				};
				if (random(4) !== 0 || start <= 2) return candidate;
				const prefixStart = random(start);
				const prefixEnd = prefixStart + 1 + random(start - prefixStart);
				return { ...candidate, groupPrefix: { start: prefixStart, end: prefixEnd } };
			});
			expect(outermostCandidates(candidates)).toEqual(outermostByDefinition(candidates));
		}
	});
});

// One candidate per class the author wrote, on the scanner's own output: the
// HTML extractor emitted `sm:flex` once where the JS lexer, reading a class
// list's text as code, emitted `sm` and `sm:flex`. The scanner reads only code
// for keys now, so the extractors agree before this filter runs; anything that
// turns a candidate into an underline has to see the same thing in both, so a
// change to either extractor that broke the symmetry fails here rather than as
// a wrong squiggle in someone's editor.
describe("outermostCandidates over the scanner's candidates", () => {
	/** Everything the scanner emits for a class position, before the filter. */
	const raw = (content: string, path: string): string[] =>
		candidatesOf({ content, path })
			.filter((c) => c.origin === "attribute" || c.origin === "helper")
			.map((c) => c.value);

	/** Class values the editor path sees, in source order: the filter, then the authored origins. */
	const outermost = (content: string, path: string): string[] =>
		authoredCandidates({ content, path }).map((c) => c.value);

	test("a variant's prefixes are not candidates of their own", () => {
		// The scanner emits the class alone, and the filter keeps it alone: a
		// lexer that emitted `sm`, `hover` and `focus` beside it would leave
		// this filter the one thing keeping them off the page.
		const jsx = `const a = <div className="sm:hover:focus:flex p-4" />;`;
		expect(raw(jsx, "a.tsx")).toEqual(["sm:hover:focus:flex", "p-4"]);
		expect(outermost(jsx, "a.tsx")).toEqual(["sm:hover:focus:flex", "p-4"]);
	});

	test("makes the JS and HTML extractors agree", () => {
		const classes = "sm:flex hover:bg-red-500 p-4";
		expect(outermost(`<div class="${classes}"></div>`, "a.html")).toEqual(
			outermost(`const a = <div className="${classes}" />;`, "a.tsx"),
		);
	});

	test("a named group's name is not a class", () => {
		const jsx = `const a = <div className="group-hover/item:underline" />;`;
		expect(raw(jsx, "a.tsx")).not.toContain("item");
		expect(outermost(jsx, "a.tsx")).toEqual(["group-hover/item:underline"]);
	});

	test("a brace group gives no candidate, its prefix or its words", () => {
		const jsx = `const a = <div className="hover:{px-2 py-1} flex" />;`;
		expect(raw(jsx, "a.tsx")).toEqual(["flex"]);
		expect(outermost(jsx, "a.tsx")).toEqual(["flex"]);
	});

	test("leaves one candidate where two passes read one place differently", () => {
		// A helper call written inside a string: the helper pass reads `text-`, the
		// text before `${`, and the whole-file scan the whole word, which holds it.
		// The whole word stands, and is no class a person put there.
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		const ts = 'const code = "ri(`text-[${size}]`)";';
		const whole = ts.slice(ts.indexOf("text-"), ts.indexOf("`)"));
		expect(raw(ts, "a.tsx")).toEqual(["text-"]);
		expect(candidatesOf({ content: ts, path: "a.tsx" }).map((c) => c.value)).toContain(whole);
		expect(outermost(ts, "a.tsx")).toEqual([]);
	});

	test("keeps every class in a helper call, across arguments", () => {
		const jsx = `const a = ri("sm:flex", cond && "hover:underline");`;
		expect(outermost(jsx, "a.tsx")).toEqual(["sm:flex", "hover:underline"]);
	});

	test("leaves markup alone — nothing there overlaps", () => {
		const html = `<div class="sm:flex hover:bg-red-500 p-4"></div>`;
		expect(outermost(html, "a.html")).toEqual(raw(html, "a.html"));
	});

	test("keeps arbitrary values whole", () => {
		const jsx = `const a = <div className="data-[state=open]:rotate-180 p-[calc(1rem+2px)]" />;`;
		expect(outermost(jsx, "a.tsx")).toEqual(["data-[state=open]:rotate-180", "p-[calc(1rem+2px)]"]);
	});

	test("keeps the first of two candidates over the identical span", () => {
		const duplicate: ClassCandidate[] = [
			{ value: "sm:hover", start: 10, end: 15, origin: "attribute" },
			{ value: "hover", start: 10, end: 15, origin: "attribute" },
		];
		expect(outermostCandidates(duplicate).map((c) => c.value)).toEqual(["sm:hover"]);
	});

	test("returns source order regardless of input order", () => {
		const shuffled: ClassCandidate[] = [
			{ value: "c", start: 20, end: 21, origin: "attribute" },
			{ value: "a", start: 0, end: 1, origin: "attribute" },
			{ value: "b", start: 10, end: 11, origin: "attribute" },
		];
		expect(outermostCandidates(shuffled).map((c) => c.value)).toEqual(["a", "b", "c"]);
	});

	test("is a no-op on zero and one candidate", () => {
		expect(outermostCandidates([])).toEqual([]);
		const one: ClassCandidate[] = [{ value: "flex", start: 0, end: 4, origin: "attribute" }];
		expect(outermostCandidates(one)).toEqual(one);
	});

	test("keeps adjacent spans that merely touch", () => {
		// [0,4) and [4,8) share a boundary and contain nothing.
		const touching: ClassCandidate[] = [
			{ value: "flex", start: 0, end: 4, origin: "attribute" },
			{ value: "p-40", start: 4, end: 8, origin: "attribute" },
		];
		expect(outermostCandidates(touching)).toHaveLength(2);
	});

	test("drops a candidate contained by one that starts earlier and ends level", () => {
		const nested: ClassCandidate[] = [
			{ value: "sm:flex", start: 0, end: 7, origin: "attribute" },
			{ value: "flex", start: 3, end: 7, origin: "attribute" },
		];
		expect(outermostCandidates(nested).map((c) => c.value)).toEqual(["sm:flex"]);
	});
});
