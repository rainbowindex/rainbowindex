/**
 * The public shape of what the compiler finds, across the surfaces that find
 * it: one channel, `diagnostics`, on every result; a diagnostic's position as
 * one `span`; the lookup's problem and an import's miss as values a host reads
 * by their fields; the callbacks and extractors a host calls reporting to a
 * `Report`; and one budget for everything a compile keeps, what the resolver
 * files included. One diagnostic is root/diagnostics.test.ts's, the Reports
 * root/report.test.ts's and the sink's policy root/sink.test.ts's; what `ri()`
 * says of a bad input is merge/ri.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { renderStylesheet } from "../../src/compile/render.js";
import { diagnostic } from "../../src/diagnostics.js";
import { expandVariantGroups } from "../../src/editor/index.js";
import { createCompiler } from "../../src/engine/index.js";
import { lookUpEntry } from "../../src/project/compiler-entry.js";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { extractClassesFromSource } from "../../src/scanner/class-extraction.js";
import { MAX_DIAGNOSTICS } from "../../src/sink.js";
import { readFile } from "../helpers/engine/candidates.js";
import { codesOf, hearing, ownCodes, withCode } from "../helpers/kit/diagnostics.js";
import { spanText } from "../helpers/kit/spans.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { shippedDefaults } from "../helpers/engine/theme.js";

const BROKEN = "@color { brand: banana fruit; }";

describe("one channel: diagnostics", () => {
	it.each<[string, () => { readonly diagnostics: readonly { readonly code: string }[] }, string[]]>(
		[
			["an analysis", () => analyzeProjectCSS(BROKEN), ["RI-1101"]],
			["a compile", () => createCompiler().compile(["hovr:p-4"], shippedDefaults()), ["RI-1004"]],
			["a render", () => renderStylesheet(shippedDefaults(), ["hovr:p-4"]), ["RI-1004"]],
			[
				"an import read",
				() => inlineDirectiveImports('@import "./gone.css";', { resolve: () => null }),
				["RI-1041"],
			],
		],
	)("%s carries `diagnostics`", (_surface, read, codes) => {
		expect(ownCodes(read())).toEqual(codes);
	});

	it("an analysis carries the sink its diagnostics are kept in", () => {
		const analysis = analyzeProjectCSS(BROKEN);
		expect(analysis.sink.diagnostics).toEqual(analysis.diagnostics);
	});

	it("compileProject carries the sink's diagnostics", async () => {
		const result = await compileStylesheet(`${BROKEN}\n@source "none";`, ["hovr:p-4"]);
		expect(result.diagnostics).toBe(result.sink.diagnostics);
		expect(codesOf(result.diagnostics)).toContain("RI-1004");
	});
});

describe("a diagnostic's position", () => {
	it("is one `span`, [start, end] into the CSS input", () => {
		const css = `@text { body: 1rem, 1.5; }\n${BROKEN}`;
		expect(spanText(css, analyzeProjectCSS(css).diagnostics[0])).toBe(BROKEN);
	});
});

describe("one budget for everything a compile keeps", () => {
	it("holds the resolver's diagnostics to it, as it holds every other", () => {
		// 250 distinct invalid entries, each filed under the one directive.
		const body = Array.from({ length: 250 }, (_, i) => `c${i}: banana;`).join(" ");
		const { sink } = analyzeProjectCSS(`@color { ${body} }`);
		expect(sink.diagnostics.length).toBeLessThanOrEqual(MAX_DIAGNOSTICS);
		expect(codesOf(sink).at(-1)).toBe("RI-1013");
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
		const inlined = inlineDirectiveImports('@import "@/gone.css";', {
			resolve,
			from: "/p/index.css",
		});
		expect(inlined.unreadImports).toEqual([{ specifier: "@/gone.css", aliases: matches }]);
		expect(ownCodes(inlined)).toEqual(["RI-1041"]);
		expect(withCode(inlined, "RI-1041")).toEqual([
			expect.stringContaining('the alias "@/*", declared in "/p/tsconfig.json"'),
		]);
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
		// Both readings, held to report the same problems (helpers/engine/candidates.ts).
		expect(readFile(input).codes).toEqual(["RI-1411"]);
		// The subject: the build's extractor handed no Report hears nothing.
		expect(() => extractClassesFromSource(input)).not.toThrow();
	});

	it("expandVariantGroups reports a Diagnostic", () => {
		const input = `${"a".repeat(500_001)}{`;
		const { value, codes } = hearing((report) => expandVariantGroups(input, report));
		expect(value).toBe(input);
		expect(codes).toEqual(["RI-1407"]);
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
		// Said once: deduplicated by the sink.
		expect(withCode(await said(false), "RI-1205")).toEqual(["[RI-1205] metadata timed out"]);
		expect((await said(true)).codes).not.toContain("RI-1205");
	});
});
