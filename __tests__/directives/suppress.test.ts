/**
 * `ri-disable` and `ri-disable-next-line` (directives/suppress.ts): which
 * comment silences which diagnostic — the whole file, the directive after a
 * comment, or the one entry a comment in a body names — on every path a
 * stylesheet is compiled by.
 */

import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { diagnostic, type RiCode } from "../../src/diagnostics.js";
import { nextEntryStart } from "../../src/directives/entries/scan.js";
import { extractDirectives } from "../../src/directives/extract.js";
import {
	isSuppressible,
	parseFileDisables,
	readSuppression,
} from "../../src/directives/suppress.js";
import type { Span } from "../../src/css/top-level.js";
import { DISCARD } from "../../src/report.js";
import { DiagnosticSink } from "../../src/sink.js";
import { codesOf, messagesOf, withCode } from "../helpers/diagnostics.js";
import { spanned, spanOf } from "../helpers/spans.js";
import { readRepoFile } from "../helpers/repo.js";
import { compileStylesheet, scannedBuild } from "../helpers/stylesheet.js";

/** The code of each warning a build of `css`, with no classes, reports. */
const codes = async (css: string): Promise<readonly string[]> =>
	(await compileStylesheet(css)).codes;

// Two RI-1124 warnings, one per directive — the baseline every case below trims.
const TWO = "@rounded { full: 30px; }\n@shadow { none: 0 0 1px red; }";

describe("ri-disable", () => {
	it("warns twice with no comment", async () => {
		expect(await codes(TWO)).toEqual(["RI-1124", "RI-1124"]);
	});

	it("silences a code for the whole file", async () => {
		expect(await codes(`/* ri-disable RI-1124 */\n${TWO}`)).toEqual([]);
	});

	it("takes several codes in one comment", async () => {
		expect(
			await codes("/* ri-disable RI-1124, RI-1122 */\n@rounded { full: 30px; --nope: 1; }"),
		).toEqual([]);
	});

	it("reaches codes no stylesheet position could reach", () => {
		// Scanner and compile warnings carry no CSS position, so only the
		// file-wide form can silence them. They all pass through this one funnel,
		// which every stage now pushes through with the file's suppressed set.
		const sink = new DiagnosticSink(({ code }) => code === "RI-1401");
		sink.report(diagnostic("RI-1401", "No source files found."));
		sink.report(diagnostic("RI-1403", "Could not read source file."));
		expect(messagesOf(sink)).toEqual(["[RI-1403] Could not read source file."]);
	});

	it("refuses to silence a high-severity code", async () => {
		const warnings = await codes("/* ri-disable RI-2001 */\n@rounded { roof: 1px; }");
		expect(warnings).toEqual(["RI-1040"]);
	});

	it("warns on a comment it cannot read", async () => {
		expect(await codes("/* ri-disable nonsense */\n@rounded { roof: 1px; }")).toEqual(["RI-1040"]);
	});

	it("warns on a bare `ri-disable` and silences nothing", async () => {
		expect(await codes("/* ri-disable */\n@rounded { full: 30px; }")).toEqual([
			"RI-1124",
			"RI-1040",
		]);
	});
});

describe("ri-disable-next-line", () => {
	it("pins one entry inside a body and leaves its siblings checked", async () => {
		const css = `@rounded {
			/* ri-disable-next-line RI-1124 */
			full: 30px;
			none: 4px;
		}`;
		const compiled = await compileStylesheet(css);
		expect(compiled.codes).toEqual(["RI-1124"]);
		expect(withCode(compiled, "RI-1124")).toEqual([expect.stringContaining('"rounded-none"')]);
	});

	it("guards the next directive when it sits outside a body", async () => {
		const compiled = await compileStylesheet(`/* ri-disable-next-line RI-1124 */\n${TWO}`);
		expect(compiled.codes).toEqual(["RI-1124"]);
		expect(withCode(compiled, "RI-1124")).toEqual([expect.stringContaining('"shadow-none"')]);
	});

	it("does not leak from inside a body to a later directive", async () => {
		// The pragma names an entry in its own block. A `@shadow` block further
		// down must keep its warning.
		const css = `@rounded {
			/* ri-disable-next-line RI-1124 */
			full: 30px;
		}
		@shadow { none: 0 0 1px red; }`;
		const compiled = await compileStylesheet(css);
		expect(compiled.codes).toEqual(["RI-1124"]);
		expect(withCode(compiled, "RI-1124")).toEqual([expect.stringContaining('"shadow-none"')]);
	});

	it("silences a parse-time code inside the directive it guards", async () => {
		const noisy = "@rounded { --nope: 1; }";
		expect(await codes(noisy)).toEqual(["RI-1122"]);
		expect(await codes(`/* ri-disable-next-line RI-1122 */\n${noisy}`)).toEqual([]);
	});
});

describe("ri-disable-next-line reaches every warning a directive raises", () => {
	/**
	 * The code of each of `css`'s warnings, with the text it spans: its entry,
	 * or its whole directive — what suppression matches on, read off the
	 * diagnostic rather than out of its wording.
	 */
	const named = async (css: string): Promise<string[]> =>
		(await compileStylesheet(css)).diagnostics.map(
			({ code, span }) => `${code} ${spanned(css, span)}`,
		);

	// The key RI-1035 names is by definition not an identifier, so the comment
	// has to read it raw rather than as `[\w-]+`.
	it.each(["rounded", "shadow", "breakpoint"])(
		"silences RI-1035 for the invalid key that follows in @%s, and only that key",
		async (directive) => {
			const css = `@${directive} {\n\t/* ri-disable-next-line RI-1035 */\n\tcard.lg: 12px;\n\tro$of: 24px;\n}`;
			expect(await named(css)).toEqual(["RI-1035 ro$of: 24px;"]);
		},
	);

	it("reaches the entry under it and no later entry of the same name", async () => {
		const css =
			"@rounded {\n\t/* ri-disable-next-line RI-1035 */\n\tbad.key: 1px;\n\tother.key: 2px;\n\tbad.key: 3px;\n}";
		expect(await named(css)).toEqual(["RI-1035 other.key: 2px;", "RI-1035 bad.key: 3px;"]);
	});

	it("reaches a key in a slot's block, and no key of that name in another slot", async () => {
		const css =
			'@font {\n\tsans {\n\t\tfamily: "Inter";\n\t\t/* ri-disable-next-line RI-1035 */\n\t\tba$d: 1;\n\t}\n\tmono {\n\t\tfamily: "Fira";\n\t\tba$d: 1;\n\t}\n}';
		expect(await named(css)).toEqual(["RI-1035 ba$d: 1;"]);
	});

	it("points a diagnostic that is about an entry at the entry", () => {
		const css =
			"@rounded {\n\t/* a comment */\n\tbad.key /* why */: 1px;\n\t// and a note\n\tba$d: 2px\n}";
		const spans = analyzeProjectCSS(css).diagnostics.map(({ span }) => spanned(css, span));
		expect(spans).toEqual(["bad.key /* why */: 1px;", "ba$d: 2px"]);
	});

	it("silences RI-1035 on a @color key and a @font slot name", async () => {
		expect(
			await named(
				"@color {\n\t/* ri-disable-next-line RI-1035 */\n\tba$d: 0.1 30;\n\tba$e: 0.1 30;\n}",
			),
		).toEqual(["RI-1035 ba$e: 0.1 30;"]);
		expect(
			await named(
				'@font {\n\t/* ri-disable-next-line RI-1035 */\n\tmy display { family: "Inter"; }\n\thead line: "Inter";\n}',
			),
		).toEqual(['RI-1035 head line: "Inter";']);
	});

	it("silences RI-1035 on a utility block's name, as on a key", async () => {
		expect(
			await named(
				"@rounded {\n\t/* ri-disable-next-line RI-1035 */\n\tbad.name { border-radius: 1px; }\n\tworse.name { border-radius: 2px; }\n}",
			),
		).toEqual(["RI-1035 worse.name { border-radius: 2px; }"]);
	});

	it("falls back to the directive for a code no emitter matches to an entry", async () => {
		// RI-1102 and RI-1021 name no entry the resolver can match, so a comment in
		// the body guards its whole directive rather than doing nothing.
		expect(await named("@color {\n\t/* ri-disable-next-line RI-1102 */\n\ta: 0.9 30;\n}")).toEqual(
			[],
		);
		expect(
			await named("@weight {\n\t/* ri-disable-next-line RI-1021 */\n\tbold: heavy;\n}"),
		).toEqual([]);
		// …and nowhere else.
		expect(
			await named(
				"@color {\n\t/* ri-disable-next-line RI-1102 */\n\ta: 0.9 30;\n}\n@color { b: 0.9 30; }",
			),
		).toEqual(["RI-1102 @color { b: 0.9 30; }"]);
	});

	// Alias checks, slot and property dedup run once the whole theme is in.
	// Each warning is filed under the directive that declared the name.
	// `nope` and not `tomato`: a CSS colour name is a value now, so an alias to
	// one raises nothing and would make the suppression vacuous.
	it.each<[string, string, string[]]>([
		[
			"an alias to nothing, unguarded",
			"@color { accent: nope; }",
			["RI-1105 @color { accent: nope; }"],
		],
		[
			"an alias to nothing, guarded above its directive",
			"/* ri-disable-next-line RI-1105 */\n@color { accent: nope; }",
			[],
		],
		[
			"an alias to nothing, guarded above its entry",
			"@color {\n\t/* ri-disable-next-line RI-1105 */\n\taccent: nope;\n}",
			[],
		],
		[
			"a circular alias, unguarded",
			"@color { a: b; b: a; }",
			["RI-1107 @color { a: b; b: a; }", "RI-1107 @color { a: b; b: a; }"],
		],
		["a circular alias, guarded", "/* ri-disable-next-line RI-1107 */\n@color { a: b; b: a; }", []],
		[
			"a shadow alias to nothing, guarded",
			"/* ri-disable-next-line RI-1123 */\n@shadow { soft: shadow-missing; }",
			[],
		],
		[
			"a slot defined twice, guarded at the one that wins",
			'@font { sans: "Inter"; }\n/* ri-disable-next-line RI-1215 */\n@font { sans: "Roboto"; }',
			[],
		],
		[
			"a property registered twice, guarded at the one that wins",
			'@register --a { syntax: "*"; }\n/* ri-disable-next-line RI-1030 */\n@register --a { syntax: "*"; }',
			[],
		],
	])("reaches a warning raised after every directive has merged: %s", async (_case, css, said) => {
		expect(await named(css)).toEqual(said);
	});

	it("silences RI-1038 for the key that follows, and only that key", async () => {
		// The emitter matched the comment to its entry, but the sink also widened
		// it to the whole directive, so every other uppercase key went quiet too.
		expect(
			await named(
				"@color {\n\t/* ri-disable-next-line RI-1038 */\n\tCafé: 0.18 330;\n\tHalo: 0.1 30;\n}",
			),
		).toEqual(["RI-1038 Halo: 0.1 30;"]);
	});

	it("silences RI-1038 on a utility block's name, and on no other block", async () => {
		// A block is an entry of the group, so its name's diagnostics name it.
		expect(
			await named(
				"@utility {\n\t/* ri-disable-next-line RI-1038 */\n\tCard { color: red; }\n\tBox { color: blue; }\n}",
			),
		).toEqual(["RI-1038 Box { color: blue; }"]);
	});

	it("silences RI-1122 for the option that follows, and only that one", async () => {
		expect(
			await named(
				"@rounded {\n\t/* ri-disable-next-line RI-1122 */\n\t--nope: 1;\n\t--nada: 2;\n}",
			),
		).toEqual(["RI-1122 --nada: 2;"]);
	});

	it("does not reach the next directive from an entry comment", async () => {
		expect(
			await named(
				"@shadow {\n\t/* ri-disable-next-line RI-1124 */\n\tnone: 0 0 1px red;\n}\n@shadow { none: 0 0 2px red; }",
			),
		).toEqual(["RI-1124 none: 0 0 2px red;"]);
		expect(
			await named(
				"@color {\n\t/* ri-disable-next-line RI-1038 */\n\tCafé: 0.18 330;\n}\n@shadow { Halo: 0 0 1px red; }",
			),
		).toEqual(["RI-1038 Halo: 0 0 1px red;"]);
	});
});

describe("entry-precise codes", () => {
	/** The codes docs/diagnostics.md says a comment inside a body matches to its entry. */
	const documented = (): string[] => {
		const line = readRepoFile("docs/diagnostics.md")
			.split("\n")
			.find((text) => text.startsWith("Entry precision is available"));
		return [...(line ?? "").matchAll(/`(RI-\d{4})`/g)].map((match) => match[1]);
	};

	it("name their entry exactly where the docs say they do, and nowhere else", () => {
		// Which diagnostics a body comment matches by entry is a fact the docs
		// state and the emitters make true: each of these raises one of the
		// documented codes spanning its entry, and every other code spans its
		// directive.
		const css = [
			"@color { Café: 0.1 30; ba$d: 0.1 30; red: 0.9 30; }",
			"@rounded { full: 30px; --nope: 1; --corner-scale: -1; }",
			"@utility { Card { color: red; } bad.name { color: red; } }",
			"@fluid { min: 20rem; max: 10rem; }",
			"@weight { bold: heavy; }",
			"@text { sm: ,1.2; }",
		].join("\n");
		const directives = extractDirectives(css, DISCARD).map((d) => d.span[0]);
		const named = analyzeProjectCSS(css).diagnostics.filter(
			(d) => d.span !== null && !directives.includes(d.span[0]),
		);
		const codes = new Set(codesOf(named));
		expect(documented()).toHaveLength(6);
		expect([...codes].sort()).toEqual(documented().sort());
	});
});

/** One RI-1124, from the directive the cases below put a pragma near. */
const ROUNDED = "@rounded { full: 30px; }";

const RI_1124 = diagnostic("RI-1124", "x");

describe("a ri-disable pragma is a comment the compiler reads", () => {
	it("silences a code from a comment, as the baseline", async () => {
		expect(await codes(`/* ri-disable RI-1124 */\n${ROUNDED}`)).toEqual([]);
		expect(await codes(`/* ri-disable-next-line RI-1124 */\n${ROUNDED}`)).toEqual([]);
	});

	it("does not read one spelled inside a string", async () => {
		const css = `.note { content: "/* ri-disable RI-1124 */"; }\n${ROUNDED}`;
		expect(parseFileDisables(css, DISCARD)(RI_1124)).toBe(false);
		expect(await codes(css)).toEqual(["RI-1124"]);
		const nextLine = `.note { content: "/* ri-disable-next-line RI-1124 */"; }\n${ROUNDED}`;
		expect(await codes(nextLine)).toEqual(["RI-1124"]);
	});

	it("does not read one inside another comment", async () => {
		const css = `/* see /* ri-disable RI-1124 */\n${ROUNDED}`;
		expect(parseFileDisables(css, DISCARD)(RI_1124)).toBe(false);
	});

	it("does not read one on a line the stylesheet comments out with `//`", () => {
		expect(parseFileDisables(`// /* ri-disable RI-1124 */\n${ROUNDED}`, DISCARD)(RI_1124)).toBe(
			false,
		);
	});

	it("reads a directive's comments as its own text, where `//` opens a note anywhere", async () => {
		// The `/*` inside the note is the note's, so the pragma on the next line is
		// a comment of its own, as the body reader sees it.
		const css =
			"@rounded {\n\troof: 1px; // a /* in a note\n\t/* ri-disable-next-line RI-1124 */\n\tfull: 30px;\n}";
		expect(await codes(css)).toEqual([]);
	});
});

describe("readSuppression", () => {
	const CSS =
		"/* ri-disable RI-1401 */\n/* ri-disable-next-line RI-1105 */\n@color { a: b; }\n@color {\n\t/* ri-disable-next-line RI-1102, RI-1035 */\n\tx: 0.9 30;\n\ty: 0.9 30;\n}\n";
	const spans = extractDirectives(CSS, DISCARD).map((d) => d.span);
	const { suppression } = readSuppression(CSS, spans);
	const [first, second] = spans;
	/** The span of the entry `text` is, as a resolver gives a diagnostic about it. */
	const entry = (text: string): [number, number] => spanOf(CSS, text);
	/** Whether the comments silence `code`, said at `span` or nowhere. */
	const silenced = (code: RiCode, span?: Span): boolean =>
		suppression(diagnostic(code, "x", { span }));

	it("silences a file-wide code wherever it is raised, positioned or not", () => {
		expect(suppression(diagnostic("RI-1401", "no sources"))).toBe(true);
	});

	it("guards all of the directive after a comment outside every body, entry or not", () => {
		expect(silenced("RI-1105", first)).toBe(true);
		expect(silenced("RI-1105", entry("a: b;"))).toBe(true);
		expect(silenced("RI-1105", second)).toBe(false);
		expect(silenced("RI-1105")).toBe(false);
	});

	it("matches a diagnostic that spans an entry to the entry after a body comment", () => {
		expect(silenced("RI-1102", entry("x: 0.9 30;"))).toBe(true);
		expect(silenced("RI-1102", entry("y: 0.9 30;"))).toBe(false);
		// Whatever the code: the entry is the diagnostic's span, not a list's.
		expect(silenced("RI-1035", entry("x: 0.9 30;"))).toBe(true);
		expect(silenced("RI-1035", entry("y: 0.9 30;"))).toBe(false);
	});

	it("widens a body comment to its directive for a diagnostic that spans its directive, whatever its code", () => {
		expect(silenced("RI-1102", second)).toBe(true);
		expect(silenced("RI-1102", first)).toBe(false);
		expect(silenced("RI-1035", second)).toBe(true);
	});

	it("holds back what reading the comments raised, file-wide ones first", () => {
		const css =
			"/* ri-disable-next-line RI-0001 */\n/* ri-disable nonsense */\n@color { a: 0.1 30; }";
		const { problems } = readSuppression(
			css,
			extractDirectives(css, DISCARD).map((d) => d.span),
		);
		expect(problems.map((p) => p.message)).toEqual([
			'[RI-1040] Unreadable ri-disable comment "nonsense". Name one or more codes such as "RI-1124", separated by commas. The comment was ignored.',
			'[RI-1040] ri-disable can\'t silence "RI-0001". RI-00xx and RI-20xx report a broken build or a broken call, not a style choice. The code was ignored.',
		]);
	});
});

describe("pragma parsing", () => {
	it("does not read `ri-disable-next-line` as the file-wide form", async () => {
		// `ri-disable` needs whitespace after it, so the longer word cannot match
		// the shorter pattern — otherwise every next-line comment would silence
		// its code for the whole file.
		expect(await codes(`/* ri-disable-next-line RI-1124 */\n${TWO}`)).toEqual(["RI-1124"]);
	});

	/**
	 * Whether the comments in `body`, as a `@rounded` body, silence `code` about
	 * the entry `text` starts, which the diagnostic spans.
	 */
	const silences = (body: string, code: RiCode, text: string): boolean => {
		const css = `@rounded {${body}}`;
		const span = spanOf(css, text);
		return readSuppression(css, [[0, css.length]]).suppression(diagnostic(code, "x", { span }));
	};

	it("names the entry that follows, skipping comments and blank lines", () => {
		const body = "roof: 1px;\n/* ri-disable-next-line RI-1124 */\n\n/* why */\nfull: 30px;";
		expect(silences(body, "RI-1124", "full: 30px;")).toBe(true);
		expect(silences(body, "RI-1124", "roof: 1px;")).toBe(false);
	});

	it("names a functional block", () => {
		const body = "/* ri-disable-next-line RI-1035 */\nroof-minus-* { border-radius: 0; }";
		expect(silences(body, "RI-1035", "roof-minus-* { border-radius: 0; }")).toBe(true);
	});

	it.each([
		"@color { /* ri-disable-next-line RI-1035 */ bad }",
		"@utility { card { top: 0; } /* ri-disable-next-line RI-1035 */ stray }",
	])("reaches an entry on the same line as the `}` that closes its body: %s", async (css) => {
		expect(await codes(css)).toEqual([]);
	});

	it("starts the entry after a comment where the body's reader starts it", () => {
		expect(nextEntryStart("\n\tcard.lg: 12px;", 0)).toBe(2);
		expect(nextEntryStart(" /* why */ my display { family: x; }", 0)).toBe(11);
		expect(nextEntryStart("\\32 xl: 96rem;", 0)).toBe(0);
		expect(nextEntryStart(" ; bad }", 0)).toBe(3);
		expect(nextEntryStart("   ", 0)).toBe(-1);
	});

	it("reaches an entry whose key holds a colon in brackets, or an escape", async () => {
		// The comment guards a position, so how the key is spelled is no matter:
		// the warning about the entry spans it from the same first character.
		expect(
			await codes(
				'@rounded {\n\t/* ri-disable-next-line RI-1035 */\n\tcard[data-x="a:b"]: 12px;\n}',
			),
		).toEqual([]);
		expect(
			await codes(
				"@rounded {\n\t/* ri-disable-next-line RI-1035 */\n\troof-minus-\\* { border-radius: 0; }\n}",
			),
		).toEqual([]);
	});

	it("reads a key with a comment before its colon as the body readers do", async () => {
		// The readers strip comments before cutting the key, so a comment
		// inside the entry, even one holding a `;` or a line break, doesn't
		// move where it starts.
		expect(nextEntryStart(" full /* a;\nb */: 30px;", 0)).toBe(1);
		expect(
			await codes("@rounded {\n\t/* ri-disable-next-line RI-1124 */\n\tfull /* why */: 30px;\n}"),
		).toEqual([]);
	});

	it("treats only RI-00xx and RI-20xx as unsilenceable", () => {
		expect(isSuppressible("RI-1124")).toBe(true);
		expect(isSuppressible("RI-1401")).toBe(true);
		expect(isSuppressible("RI-0001")).toBe(false);
		expect(isSuppressible("RI-2001")).toBe(false);
	});

	// The resolver only ever sees directive bodies, so nothing read a pragma
	// that sits outside one — a typo there was silently ignored.
	it("reports an unreadable next-line comment outside every directive body", async () => {
		expect(await codes(`/* ri-disable-next-line nonsense */\n${TWO}`)).toEqual([
			"RI-1124",
			"RI-1124",
			"RI-1040",
		]);
	});

	it("reports an unsilenceable code named outside every directive body", async () => {
		expect(await codes(`/* ri-disable-next-line RI-0001 */\n${TWO}`)).toEqual([
			"RI-1124",
			"RI-1124",
			"RI-1040",
		]);
	});

	it("reports an in-body pragma's RI-1040 once, not once per reader", async () => {
		const warnings = await codes("@rounded {\n/* ri-disable-next-line nonsense */\nfull: 30px;\n}");
		expect(warnings.filter((c) => c === "RI-1040")).toEqual(["RI-1040"]);
	});
});

// Scan warnings (RI-14xx) carry no position in the CSS, so the file-wide
// comment is the only form that can reach them. It reached them on the headless
// path but not on the scanned one, which is what every real surface uses.
describe("ri-disable on the scanned path", () => {
	const GROUP_IN_SOURCE = `<div className="hover:{p-1 p-2}" />`;

	/** A scanned build of `css` over a project whose one source, `source`, holds a brace group. */
	const scanWith = (css: string, source = GROUP_IN_SOURCE) =>
		scannedBuild(
			`${css}\n@source "src/**/*.tsx";`,
			{ "src/App.tsx": source },
			{
				resolveFonts: async () => [],
			},
		);

	it("warns without the comment", async () => {
		expect(withCode(await scanWith(""), "RI-1413")).toHaveLength(1);
	});

	it("silences a scanner code for the whole file", async () => {
		expect(withCode(await scanWith("/* ri-disable RI-1413 */"), "RI-1413")).toEqual([]);
	});

	it("leaves a scanner code to the file-wide form: a next-line comment guards a directive, and no group stands in one", async () => {
		const css = `/* ri-disable-next-line RI-1413 */\n@color {\n\tbrand: red;\n}`;
		const directive = css.indexOf("@color");
		// The group stands at an offset in App.tsx that the directive's span holds,
		// so a span read as the CSS's would land in it and be silenced.
		const source = `${"\n".repeat(directive + 1)}${GROUP_IN_SOURCE}`;
		expect(source.indexOf("hover:")).toBeLessThan(css.length);
		expect(source.indexOf("hover:")).toBeGreaterThan(directive);
		expect(withCode(await scanWith(css, source), "RI-1413")).toHaveLength(1);
	});
});
