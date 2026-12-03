/**
 * The public shape of what the compiler finds: one channel, `diagnostics`, on
 * every result; a diagnostic's position as one `span`; the lookup's problem and
 * an import's miss as values a host reads by their fields; the callbacks a host
 * hands in reporting to a `Report`; and one budget for everything a compile
 * keeps, what the resolver files included. What `ri()` says of a bad input is
 * merge/ri.test.ts's.
 */

import { describe, expect, it, vi } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { renderStylesheet } from "../../src/compile/render.js";
import { diagnostic } from "../../src/diagnostics.js";
import { createCompiler } from "../../src/engine/index.js";
import { lookUpEntry } from "../../src/project/entry-lookup.js";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { expandVariantGroups } from "../../src/editor/index.js";
import { extractClassesFromSource } from "../../src/scanner/class-extraction.js";
import { collect, throttled } from "../../src/report.js";
import { DiagnosticSink, MAX_DIAGNOSTICS } from "../../src/sink.js";
import { readFile } from "../helpers/candidates.js";
import { codesOf } from "../helpers/diagnostics.js";
import { compileStylesheet } from "../helpers/stylesheet.js";

describe("one channel: diagnostics", () => {
	const BROKEN = "@color { brand: banana fruit; }";

	it("an analysis carries its diagnostics and its sink", () => {
		const analysis = analyzeProjectCSS(BROKEN);
		expect(analysis.diagnostics.length).toBeGreaterThan(0);
		expect(analysis.sink.diagnostics).toEqual(analysis.diagnostics);
	});

	it("compileProject carries the sink's diagnostics", async () => {
		const result = await compileStylesheet(`${BROKEN}\n@source "none";`, ["hovr:p-4"]);
		expect(result.diagnostics).toBe(result.sink.diagnostics);
		expect(codesOf(result.diagnostics)).toContain("RI-1004");
	});

	it("a compile, a render and an import read carry `diagnostics`", () => {
		const { theme } = analyzeProjectCSS("");
		const compiled = createCompiler().compile(["hovr:p-4"], theme);
		expect(codesOf(compiled.diagnostics)).toEqual(["RI-1004"]);

		const rendered = renderStylesheet(theme, ["hovr:p-4"]);
		expect(codesOf(rendered.diagnostics)).toEqual(["RI-1004"]);

		const inlined = inlineDirectiveImports('@import "./gone.css";', { resolve: () => null });
		expect(codesOf(inlined.diagnostics)).toEqual(["RI-1041"]);
	});

	it("a sink is made with what silences its diagnostics", () => {
		const sink = new DiagnosticSink(({ code }) => code === "RI-1004");
		sink.report(diagnostic("RI-1004", "silenced"));
		sink.report(diagnostic("RI-1005", "kept"));
		expect(sink.diagnostics.map((d) => d.message)).toEqual(["[RI-1005] kept"]);
	});
});

describe("a diagnostic's position", () => {
	it("is one `span`, [start, end] into the CSS input, or null", () => {
		const css = "@text { body: 1rem, 1.5; }\n@color { brand: banana fruit; }";
		const [found] = analyzeProjectCSS(css).diagnostics;
		const { span } = found;
		if (span === null) throw new Error(`"${found.message}" has no span`);
		expect(css.slice(...span)).toBe("@color { brand: banana fruit; }");
		expect(diagnostic("RI-1004", "nowhere").span).toBeNull();
	});
});

describe("one budget for everything a compile keeps", () => {
	it("holds the resolver's diagnostics to it, as it holds every other", () => {
		// 250 distinct invalid entries, each filed under the one directive.
		const body = Array.from({ length: 250 }, (_, i) => `c${i}: banana;`).join(" ");
		const { sink } = analyzeProjectCSS(`@color { ${body} }`);
		expect(sink.diagnostics.length).toBeLessThanOrEqual(MAX_DIAGNOSTICS);
		expect(sink.diagnostics.at(-1)?.code).toBe("RI-1013");
	});
});

describe("the entry lookup's problem", () => {
	it("is the diagnostic a command stops with, read by its fields", () => {
		const lookup = lookUpEntry({
			root: "/p",
			named: "gone.css",
			namedBy: "the `css` option",
			resolve: () => null,
			files: { readText: () => undefined, list: () => [] },
		});
		if (lookup.kind !== "stopped")
			throw new Error("a named entry that is not there stops the lookup");
		expect(lookup.problem.code).toBe("RI-1605");
		expect(lookup.problem.url).toBe("https://rainbowindex.dev/d/RI-1605");
		expect(lookup.problem.message).toMatch(/^\[RI-1605\] .*gone\.css/);
	});
});

describe("the miss a resolver answers with", () => {
	const matches = [{ key: "@/*", declaredIn: "/p/tsconfig.json", files: ["/p/src/gone.css"] }];

	it('says the aliases as an ImportMiss, `{ reason: "alias", matches }`', () => {
		const resolve: ImportResolver = () => ({ reason: "alias", matches });
		const { diagnostics, unreadImports } = inlineDirectiveImports('@import "@/gone.css";', {
			resolve,
			from: "/p/index.css",
		});
		expect(unreadImports).toEqual([{ specifier: "@/gone.css", aliases: matches }]);
		expect(codesOf(diagnostics)).toEqual(["RI-1041"]);
		expect(diagnostics[0].message).toContain('the alias "@/*", declared in "/p/tsconfig.json"');
	});

	it('says nothing more than a missing file with `{ reason: "missing" }`, or `null`', () => {
		const resolve: ImportResolver = () => ({ reason: "missing" });
		const said = inlineDirectiveImports('@import "@/gone.css";', { resolve, from: "/p/index.css" });
		const silent = inlineDirectiveImports('@import "@/gone.css";', {
			resolve: () => null,
			from: "/p/index.css",
		});
		expect(said.diagnostics).toEqual(silent.diagnostics);
		expect(said.unreadImports).toEqual([{ specifier: "@/gone.css", aliases: [] }]);
	});
});

describe("the callbacks and extractors a host calls take a Report", () => {
	it("extractClassesFromSource and extractClassCandidates report Diagnostics, and hear nothing without one", () => {
		const input = { path: "/p/src/a.tsx", content: `<div className="${"x".repeat(10_001)}" />` };
		// Both readings, held to report the same problems (helpers/candidates.ts).
		expect(readFile(input).codes).toEqual(["RI-1411"]);
		// The subject: the build's extractor handed no Report hears nothing.
		expect(() => extractClassesFromSource(input)).not.toThrow();
	});

	it("a throttled Report says each code once per interval, the first at once", () => {
		vi.useFakeTimers();
		try {
			const heard = collect();
			const report = throttled(heard, 1000);
			report.report(diagnostic("RI-2006", "first"));
			report.report(diagnostic("RI-2006", "again, too soon"));
			report.report(diagnostic("RI-2012", "another code"));
			vi.advanceTimersByTime(1000);
			report.report(diagnostic("RI-2006", "after the interval"));
			expect(codesOf(heard.found)).toEqual(["RI-2006", "RI-2012", "RI-2006"]);
		} finally {
			vi.useRealTimers();
		}
	});

	it("expandVariantGroups reports a Diagnostic", () => {
		const report = collect();
		const input = `${"a".repeat(500_001)}{`;
		expect(expandVariantGroups(input, report)).toBe(input);
		expect(codesOf(report.found)).toEqual(["RI-1407"]);
		expect(report.found[0].url).toBe("https://rainbowindex.dev/d/RI-1407");
	});

	it("a resolveFonts callback reports to the compile's own sink, ri-disable and all", async () => {
		const css = '@font { sans: "Inter"; }\n@source "none";';
		const said = (silenced: boolean) =>
			compileStylesheet(silenced ? `/* ri-disable RI-1205 */\n${css}` : css, [], {
				resolveFonts: (fonts, report) => {
					report.report(diagnostic("RI-1205", "metadata timed out"));
					report.report(diagnostic("RI-1205", "metadata timed out"));
					return fonts;
				},
			});
		expect((await said(false)).diagnostics.map((d) => d.message)).toContain(
			"[RI-1205] metadata timed out",
		);
		expect(
			codesOf((await said(false)).diagnostics).filter((code) => code === "RI-1205"),
			"deduplicated by the sink",
		).toHaveLength(1);
		expect(codesOf((await said(true)).diagnostics)).not.toContain("RI-1205");
	});
});
