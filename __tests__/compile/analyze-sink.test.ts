/**
 * An analysis owns one warning sink (compile/analyze.ts), and every stage after
 * it reports through that sink: the pipeline's fonts, `@apply` collection,
 * user-CSS function compile, assembly and compile. So a warning is said once
 * however many stages raise it, and a code the entry's `ri-disable` names stays
 * silent wherever it is raised — the user CSS's `--theme()` included, which
 * used to be pushed straight onto the list past both.
 */

import { describe, expect, it } from "vitest";
import { MISSING } from "../../src/project/file-miss.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { analyzeEntryMemo, analyzeProjectCSS } from "../../src/compile/analyze.js";
import type { EntryAnalysis } from "../../src/compile/analyze.js";
import { compileEntry } from "../../src/compile/pipeline.js";
import { renderStylesheet } from "../../src/compile/render.js";
import { diagnostic } from "../../src/diagnostics.js";
import { stripRIDirectives } from "../../src/directives/strip.js";
import { codesOf, messagesOf, ownCodes, withCode } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { spanOf, spanText } from "../helpers/spans.js";
import { compileStylesheet, KEEP_FONTS } from "../helpers/stylesheet.js";

/** Where the entry {@link finished} compiles is, and what it reads beside the analysis. */
interface FinishedOptions {
	readonly from?: string;
	readonly imports?: ImportResolver | null;
	/** Read the analysis the compile goes on to finish, before it does. */
	readonly before?: (analysis: EntryAnalysis) => void;
}

/**
 * `css` compiled as an entry with `classNames`, as every build compiles one
 * (`compileEntry`): nothing scanned, the fonts as declared. Answers the result
 * and the analysis it finished, whose sink every later stage reported through.
 */
async function finished(
	css: string,
	classNames: readonly string[],
	{ from, imports = null, before }: FinishedOptions = {},
) {
	let analysis: EntryAnalysis | undefined;
	const result = await compileEntry(
		stylesheetOf(css, from, imports),
		{ resolveFonts: KEEP_FONTS },
		(read) => {
			analysis = read;
			before?.(read);
			return { classes: [...classNames], authored: "all" };
		},
	);
	if (analysis === undefined) throw new Error("compileEntry finished no analysis.");
	return { result, analysis };
}

describe("a flood the author silenced", () => {
	const FLOOD = Array.from({ length: 260 }, (_, i) => `hovr${i}:p-4`);

	it("spends no budget, so a diagnostic they did not silence is kept", async () => {
		const { result } = await finished("/* ri-disable RI-1004 */", [...FLOOD, "[a{b:c]"]);
		expect(codesOf(result)).toEqual(["RI-1002"]);
	});

	it("spends the budget once when nothing silences it, the notice said once", async () => {
		const { result } = await finished("", [...FLOOD, "[a{b:c]"]);
		expect(withCode(result, "RI-1013")).toHaveLength(1);
		expect(result.diagnostics.length).toBeLessThanOrEqual(200);
	});
});

describe("a --theme() the user's CSS cannot resolve", () => {
	const RULES =
		".a { color: --theme(--color-nope-500); }\n.b { color: --theme(--color-nope-500); }";

	it("is reported once through the analysis's sink, whichever rule raised it", async () => {
		const css = `@source "none";\n${RULES}`;
		const { result, analysis } = await finished(css, []);
		expect(withCode(result, "RI-2001")).toHaveLength(1);
		expect(result.diagnostics).toBe(analysis.sink.diagnostics);
		expect(result.sink).toBe(analysis.sink);
		// The render on its own says it once too: the sink is the policy.
		const rendered = renderStylesheet(analysis.theme, [], { userCSS: stripRIDirectives(css) });
		expect(withCode(rendered, "RI-2001")).toHaveLength(1);
	});

	it("goes through the entry's ri-disable like every other warning the render gives", async () => {
		// RI-2001 itself reports a broken build, which `ri-disable` refuses to
		// silence (directives/suppress.ts) — the comment earns RI-1040 and the
		// warning stays. What the sink guarantees is the path: the render's
		// warnings are pushed through the same sink as everything else, so a code
		// the author may silence, raised by the same render, is silenced there.
		const css = `/* ri-disable RI-2001, RI-1004 */\n@source "none";\n${RULES}`;
		const { result } = await finished(css, ["hovr:p-4"], {
			before: (analysis) => {
				expect(analysis.sink.silences(diagnostic("RI-2001", "x"))).toBe(false);
				expect(analysis.sink.silences(diagnostic("RI-1004", "x"))).toBe(true);
				expect(codesOf(analysis)).toContain("RI-1040");
			},
		});
		expect(withCode(result, "RI-2001")).toHaveLength(1);
		expect(codesOf(result)).not.toContain("RI-1004");
		// Silenced, not left uncompiled: the rule is in the output either way.
		expect(result.userCSS).toContain(".a {");

		const { result: loud } = await finished(`@source "none";\n${RULES}`, ["hovr:p-4"]);
		expect(codesOf(loud)).toContain("RI-1004");
	});

	it("reaches compileProject the same way", async () => {
		const loud = await compileStylesheet(`@source "none";\n${RULES}`, ["hovr:p-4"]);
		const quiet = await compileStylesheet(`/* ri-disable RI-1004 */\n@source "none";\n${RULES}`, [
			"hovr:p-4",
		]);
		expect(withCode(loud, "RI-2001")).toHaveLength(1);
		expect(withCode(quiet, "RI-2001")).toHaveLength(1);
		expect(loud.codes).toContain("RI-1004");
		expect(quiet.codes).not.toContain("RI-1004");
	});
});

describe("ProjectAnalysis.sink", () => {
	it("is the one list: only the sink grows it, and the analysis carries no second one", () => {
		const analysis = analyzeProjectCSS(BRAND_COLOR);
		expect("warnings" in analysis).toBe(false);
		analysis.sink.report(diagnostic("RI-1004", "one"));
		analysis.sink.report(diagnostic("RI-1004", "one"));
		expect(messagesOf(analysis)).toEqual(["[RI-1004] one"]);
	});

	it("is an entry's only list: what the analysis said is the prefix the compile grows", async () => {
		const css =
			'@source "none";\n@color {\n\tbrand: nonsense;\n}\n.x { color: --theme(--color-nope-500); }';
		let own: string[] = [];
		const { analysis } = await finished(css, ["hovr:p-4"], {
			imports: () => MISSING,
			from: "/p/app.css",
			before: (read) => {
				expect("diagnostics" in read).toBe(false);
				own = messagesOf(read);
			},
		});
		expect(own.length).toBeGreaterThan(0);
		expect(messagesOf(analysis).length).toBeGreaterThan(own.length);
		expect(messagesOf(analysis).slice(0, own.length)).toEqual(own);
	});

	it("holds the analysis's diagnostics: `diagnostics` is what the sink kept when the analysis ended", () => {
		const css =
			"@color { ba$d: 0.1 30; }\n@color { ba$d: 0.1 30; }\n// line comment\n/* ri-disable nonsense */";
		const analysis = analyzeProjectCSS(css);
		expect(analysis.diagnostics).toEqual(analysis.sink.diagnostics);
		expect(analysis.diagnostics).not.toBe(analysis.sink.diagnostics);
		// The resolver's two identical warnings are filed under their own
		// directives, then the parser's and the comment reader's follow.
		expect(ownCodes(analysis)).toEqual(["RI-1035", "RI-1035", "RI-1011", "RI-1040"]);
	});

	it("keeps a warning a next-line comment silenced silent when a later stage raises its text again", () => {
		const css = "@color {\n\t/* ri-disable-next-line RI-1102 */\n\ta: 0.9 30;\n}";
		const analysis = analyzeProjectCSS(css);
		expect(messagesOf(analysis)).toEqual([]);
		// The same text, with no position to match the comment against.
		const again = analyzeProjectCSS("@color { a: 0.9 30; }").diagnostics;
		expect(again).toHaveLength(1);
		for (const found of again) analysis.sink.report({ ...found, span: null });
		expect(messagesOf(analysis)).toEqual([]);
	});

	it("is cloned out of the memo, so two builds of one entry cannot see each other's warnings", async () => {
		const css = '@source "none";\n.x { color: --theme(--color-nope-500); }';
		const { analysis: first } = await finished(css, []);
		const second = analyzeEntryMemo(stylesheetOf(css, undefined, null));
		expect(second.theme).toBe(first.theme);
		expect(second.sink).not.toBe(first.sink);
		expect(second.sink.diagnostics).not.toBe(first.sink.diagnostics);
		expect(withCode(first, "RI-2001")).toHaveLength(1);
		expect(withCode(second, "RI-2001")).toEqual([]);
		// A memo hit remembers what the analysis itself said, and nothing since:
		// the next build of the entry starts from the list `second` was handed.
		let third: string[] = [];
		await finished(css, [], {
			before: (read) => {
				third = messagesOf(read);
			},
		});
		expect(third).toEqual(messagesOf(second));
	});
});

describe("where an analysis's diagnostics point", () => {
	it("has none to point at for a stylesheet that reads cleanly", () => {
		expect(analyzeProjectCSS(BRAND_COLOR).diagnostics).toEqual([]);
	});

	it("spans a line comment at the comment, and reads the directives beside it", () => {
		const css = `${BRAND_COLOR}// not css\n`;
		const { diagnostics, directives, theme } = analyzeProjectCSS(css);
		expect(codesOf(diagnostics)).toEqual(["RI-1011"]);
		expect(spanText(css, diagnostics[0])).toBe("//");
		expect(directives.map((d) => d.type)).toEqual(["color"]);
		expect(theme.colors.brand).toBeDefined();
	});

	it("spans a directive the parser could not read at its name", () => {
		const css = "@color { unclosed";
		const { diagnostics } = analyzeProjectCSS(css);
		expect(codesOf(diagnostics)).toEqual(["RI-1012"]);
		expect(spanText(css, diagnostics[0])).toBe("@color");
	});

	it("gives the same warning from two directives each its own entry's span", () => {
		// The resolver files without dedupe and its message templates embed no
		// position, so two blocks with the same invalid entry make two identical
		// messages; each diagnostic still spans its own entry, in its own block.
		const block = "@color { ba$d: 0.1 30; }";
		const css = `${block}\n${block}`;
		const { diagnostics } = analyzeProjectCSS(css);
		expect(codesOf(diagnostics)).toEqual(["RI-1035", "RI-1035"]);
		expect(diagnostics[0].message).toBe(diagnostics[1].message);
		const [start, end] = spanOf(block, "ba$d: 0.1 30;");
		const second = block.length + 1;
		expect(diagnostics.map((found) => found.span)).toEqual([
			[start, end],
			[second + start, second + end],
		]);
	});

	it("files a check made once every directive has merged under the directive that declared the name", () => {
		// A circular alias is found after the loop — once for each name in the
		// cycle — and filed under the @color that declared it.
		const css = "@text { body: 1rem, 1.5; }\n@color { a: b; b: a; }";
		const { diagnostics } = analyzeProjectCSS(css);
		expect(codesOf(diagnostics)).toEqual(["RI-1107", "RI-1107"]);
		for (const found of diagnostics) {
			expect(found.severity).toBe("warning");
			expect(spanText(css, found)).toBe("@color { a: b; b: a; }");
		}
	});
});
