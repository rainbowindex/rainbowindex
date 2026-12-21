/**
 * The test harness is used, not copied. Each rule here names a kit helper and
 * the concept it owns — the activation line, a path into the checkout, a
 * span read, a theme read, a report's codes, an order, a timing — and finds
 * every suite that writes that concept again in its own words: a copy, under
 * any name, by any spelling the rule's shape reads. A copy is where the
 * helper's guarantee — every warning reaches the test, a null span fails by
 * name, nothing reaches the network, one spelling of a fixture — silently
 * stops holding, and where a change to the helper does not reach.
 *
 * Each rule reads what a suite's code says — the strings it writes, the calls
 * it makes, the names it declares and imports, what it takes off a call's
 * result — by containment (`holdCanonical`, helpers/checkout/policy.ts): a copy is
 * found inside a longer literal and whatever it is named, and a comment that
 * quotes one is not one. A rule finds the spellings its shape describes, and
 * no others. A copy whose text is the test's subject is `allowed`, with the
 * reason. The copies still to move are `pending`, an exact count per file
 * (`holdRule`), so the list only shrinks.
 */

import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { moduleGraph } from "../helpers/checkout/module-graph.js";
import { callsOf } from "../helpers/checkout/module-source.js";
import { type Canonical, holdCanonical } from "../helpers/checkout/policy.js";
import { readRepoFile, repoFiles, repoPath } from "../helpers/checkout/repo.js";
import { ACTIVATE } from "../helpers/fs/test-project.js";

/** The activation line, without its terminator: a copy written with or without one is a copy. */
const ACTIVATION = ACTIVATE.slice(0, ACTIVATE.indexOf(";"));

/** Where these rules look, and the helpers live. */
const TESTS = { root: "__tests__" } as const;

/** A name a helper exports, declared again in a suite: a copy, or a different reader under its name. */
const declared = (name: string, home: string): Canonical => ({
	...TESTS,
	helper: `${name} (${home})`,
	declares: name,
	home,
});

/**
 * A `.map` that reads each problem's code or message out of a list: `codesOf`
 * or `messagesOf`, written again — `(d) => d.code`, `({ message }) => message`
 * or `({ code: c }) => c`.
 */
const READS_REPORTED =
	/^\(?\s*(?:\{\s*(?:code|message)\s*(?::\s*(\w+)\s*)?\}|\w+)\s*\)?\s*=>\s*(?:(?:\w+\.)?(?:code|message)|\1)$/;

/** The fields a loud reader's result says what it reported in: taking one of them reads the report. */
const REPORT = ["codes", "warnings", "diagnostics", "sink"];

/** A position found by hand: `indexOf`, `lastIndexOf`, `findIndex`. */
const POSITION = /\b(?:indexOf|lastIndexOf|findIndex)\(/;

/** A path into the checkout spelled from the suite's own place, or from `REPO_ROOT` by hand. */
const CHECKOUT_PATH = /^new URL\(\s*["'`](?:\.\.\/){2}/;

/** An argument's code with adjacent string literals joined: `"../" + "../x"` reads as `"../../x"`. */
const joined = (code: string): string => code.replace(/(["'`])\s*\+\s*\1/g, "");

/** The suites whose tables are all `rows()` tables (helpers/kit/rows.ts), by the folders they live in. */
const ON_ROWS = ["__tests__/scanner", "__tests__/js"];

/** A table test vitest builds, under any modifier: `test.each`, `it.only.each`, `describe.skip.each`. */
const RAW_EACH = /^(?:test|it|describe)(?:\.\w+)*\.each$/;

const CANONICAL: readonly Canonical[] = [
	{
		...TESTS,
		// The line, whole or as the head of a longer literal: `'@import
		// "rainbowindex";\n@color { … }'` is the copy most suites wrote.
		helper: "entry() (helpers/fs/test-project.ts)",
		literal: ACTIVATION,
		home: "helpers/fs/test-project.ts",
		allowed: [
			{
				where: "cli/cli-vite-setup.test.ts",
				why: "the subject: a marker inside a comment, which `init` must not take for one",
			},
			{
				where: "directives/activation.test.ts",
				why: "the subject: which spellings of the line make a stylesheet an entry",
			},
			{
				where: "directives/strip.test.ts",
				why: "the subject: the line the strippers take out, and a comment that only names it",
			},
			{
				where: "integrations/postcss-imports.test.ts",
				why: "the subject: the line in the plugin's output, taken out",
			},
			{
				where: "integrations/postcss-plugin.test.ts",
				why: "the subject: the line in the plugin's output, left untouched",
			},
			{ where: "migrate/migrate-comments.test.ts", why: "the subject: the migrator's own output" },
			{
				where: "migrate/migrate-detect.test.ts",
				why: "the subject: a stylesheet the detector must not take for Tailwind's",
			},
			{ where: "migrate/migrate-imports.test.ts", why: "the subject: the migrator's own output" },
		],
	},
	declared("ACTIVATE", "helpers/fs/test-project.ts"),
	{
		...TESTS,
		// An entry is written `entry(css)`; the line on its own is read only where
		// the line itself is what the test looks for.
		helper: "entry() (helpers/fs/test-project.ts), not the line spliced in by hand",
		imports: "ACTIVATE",
		home: "helpers/fs/test-project.ts",
		allowed: [
			{
				where: "artifacts/cli-migrate.test.ts",
				why: "the subject: the line the migrator writes into the built package's output",
			},
			{
				where: "artifacts/cli-quickstart.test.ts",
				why: "the subject: the line the quick start's stylesheet holds",
			},
			{ where: "core/harness.test.ts", why: "the rule above: the line every copy is found by" },
			{
				where: "editor/editor-entry.test.ts",
				why: "the subject: that the editor reads the line itself as an activation",
			},
			{
				where: "migrate/migrate-imports.test.ts",
				why: "the subject: the marker as one row of what the migrator keeps",
			},
		],
	},
	{
		...TESTS,
		helper: "repoPath or readRepoFile (helpers/checkout/repo.ts)",
		call: /./,
		args: (args) => args.some((arg) => CHECKOUT_PATH.test(joined(arg))),
		home: "helpers/checkout/repo.ts",
	},
	{
		...TESTS,
		helper: "repoPath or readRepoFile (helpers/checkout/repo.ts), not a path joined to REPO_ROOT",
		call: /^(?:join|resolve)$/,
		args: ([first]) => first === "REPO_ROOT",
		home: "helpers/checkout/repo.ts",
		allowed: [
			{
				where: "helpers/checkout/repo.test.ts",
				why: "what REPO_ROOT is, the subject of its own test",
			},
		],
	},
	{
		...TESTS,
		// A suite that rebuilds with one processor is the exception, and says so.
		helper: "runPostcss (helpers/engine/postcss.ts)",
		call: "postcss",
		// However the formatter wraps the list.
		args: ([plugins]) => plugins !== undefined && /^\[\s*rainbowindex\(/.test(plugins),
		home: "helpers/engine/postcss.ts",
	},
	{
		...TESTS,
		// `captureConsole` restores what it replaces and hands a suite every line,
		// each call's arguments joined; `consoleFromHere` is the one-test form.
		helper: "captureConsole or consoleFromHere (helpers/kit/console.ts)",
		call: "vi.spyOn",
		args: ([target]) => target === "console",
		home: "helpers/kit/console.ts",
	},
	{
		...TESTS,
		// Which list a `.map((d) => d.code)` reads — a sink's, or a result's own
		// `diagnostics` — is not on the page; `codesOf`, `messagesOf` and
		// `ownCodes` say.
		helper: "codesOf, messagesOf or ownCodes (helpers/kit/diagnostics.ts)",
		call: "map",
		args: ([read]) => read !== undefined && READS_REPORTED.test(read),
		home: "helpers/kit/diagnostics.ts",
		allowed: [
			{
				where: "artifacts/package.test.ts",
				why: "ESLint's lint messages, not reported problems",
			},
			{
				where: "core/diagnostics-parity.test.ts",
				why: "rows of docs/diagnostics.md and its hand-on table, not reported problems",
			},
			{ where: "helpers/kit/css-parse.ts", why: "lightningcss's warnings, not reported problems" },
		],
	},
	{
		...TESTS,
		// A loud reader's theme, taken by member or destructured, with what
		// reading it said left unread: `themeOf` throws on a warning,
		// `defaultTheme()` is the empty sheet's, and `readTheme` is for asserting
		// on one.
		helper:
			"themeOf or shippedDefaults, or readTheme with its codes asserted (helpers/engine/theme.ts)",
		takes: "theme",
		from: /(?:^|\.)(?:readTheme|analyzeProjectCSS)$/,
		unread: REPORT,
		home: "helpers/engine/theme.ts",
		allowed: [
			{
				where: "editor/editor-entry.test.ts",
				why: "the subject: the published editor entry's analysis, read by its own swatch reader",
			},
		],
	},
	{
		...TESTS,
		// The analysis by hand, whose report is a field a suite has to remember
		// to read. A suite whose subject is the analysis itself imports it.
		helper: "themeOf or readTheme (helpers/engine/theme.ts)",
		imports: "analyzeProjectCSS",
		home: "helpers/engine/theme.ts",
		allowed: [
			{ where: "compile/analyze-sink.test.ts", why: "the subject: the analysis and its sink" },
			{
				where: "core/diagnostics-api.test.ts",
				why: "the subject: an analysis is one of the results that carry `diagnostics`",
			},
			{
				where: "helpers/kit/diagnostics.test.ts",
				why: "the kit's report readers, read over an analysis's own fields",
			},
		],
	},
	{
		...TESTS,
		// The same for a class: `declsOf` throws on a warning, and
		// `resolveClass` is for asserting on one.
		helper: "declsOf, or resolveClass with its codes asserted (helpers/engine/resolve.ts)",
		takes: "decls",
		from: "resolveClass",
		unread: REPORT,
		home: "helpers/engine/resolve.ts",
		allowed: [
			{ where: "helpers/engine/resolve.test.ts", why: "the reader's own suite: what it returns" },
		],
	},
	declared("themeOf", "helpers/engine/theme.ts"),
	// Compiled CSS is read back in one place, parsed (helpers/engine/compiled-css.ts).
	declared("declarationsOf", "helpers/engine/compiled-css.ts"),
	declared("tokenLayer", "helpers/engine/compiled-css.ts"),
	declared("ruleBody", "helpers/engine/compiled-css.ts"),
	declared("ruleIn", "helpers/engine/compiled-css.ts"),
	declared("collapse", "helpers/engine/compiled-css.ts"),
	declared("spanned", "helpers/kit/spans.ts"),
	declared("spanOf", "helpers/kit/spans.ts"),
	{
		...TESTS,
		// `throwsDiagnostic` matches the `DiagnosticError` a deliberate stop is, by
		// its code. A `toThrow` that finds the code in the message reads it back
		// out of text, and a bare one takes any error at all — a crash passes for
		// the refusal it was meant to pin.
		helper: "throwsDiagnostic(code) (helpers/kit/diagnostics.ts)",
		call: /(?<!\.not)\.toThrow(?:Error)?$/,
		args: (args) =>
			args.length === 0 || (/RI-\d{4}/.test(args[0]) && !args[0].includes("throwsDiagnostic")),
		home: "helpers/kit/diagnostics.ts",
		allowed: [
			{
				where: "helpers/engine/resolve.test.ts",
				why: "the kit's own refusal, an Error that lists the warnings it will not drop",
			},
			{
				where: "helpers/engine/rules.test.ts",
				why: "the kit's own refusal, an Error that lists the warnings it will not drop",
			},
			{
				where: "helpers/kit/diagnostics.test.ts",
				why: "quiet(), the refusal those helpers share, in its own words",
			},
		],
	},
	{
		...TESTS,
		// Which diagnostics a run raised is its `codes`, in order, and what one of
		// them says is `withCode(source, code)`. A string matcher that spells the
		// code reads it back out of the message: a reworded message breaks it with
		// the code unchanged.
		helper: "codes, then withCode(source, code) (helpers/kit/diagnostics.ts)",
		call: /^expect\.string(?:Matching|Containing)$/,
		args: ([text]) => /RI-\d{4}/.test(text ?? ""),
		home: "helpers/kit/diagnostics.ts",
		allowed: [
			{ where: "helpers/engine/vite.test.ts", why: "Vite's logger, which carries text alone" },
		],
	},
	{
		...TESTS,
		// The scanned build written out — sheet, resolver, cwd — inherits the
		// Google font resolver.
		helper: "scannedBuild (helpers/engine/stylesheet.ts)",
		call: "compileScannedProject",
		args: ([options]) => options?.includes("stylesheetOf(") === true,
		home: "helpers/engine/stylesheet.ts",
	},
	{
		...TESTS,
		// The identity font resolver: "no network, fonts as written" spelled again.
		helper: "KEEP_FONTS, or compileStylesheet / scannedBuild (helpers/engine/stylesheet.ts)",
		code: /\(fonts(?::[^)]*)?\)\s*=>\s*fonts\b/,
		home: "helpers/engine/stylesheet.ts",
	},
	{
		...TESTS,
		// A hand-threaded `collect()` a test has to remember to read.
		helper: "compileFunctions or functionValue (helpers/engine/functions.ts)",
		imports: "compileCSSFunctions",
		home: "helpers/engine/functions.ts",
	},
	{
		...TESTS,
		// The same for any stage: a `Report` the test threads by hand, and reads
		// only if it remembers to.
		helper: "hearing (helpers/kit/diagnostics.ts)",
		imports: "collect",
		from: /(?:^|\/)src\/report\.js$/,
		home: "helpers/kit/diagnostics.ts",
		allowed: [{ where: "root/report.test.ts", why: "the subject: `collect` itself" }],
	},
	{
		...TESTS,
		// Either reading alone skips the parity the other holds it to: values,
		// spans and diagnostics.
		helper: "readFile or candidatesOf (helpers/engine/candidates.ts)",
		imports: /^(?:extractClassCandidates|extractClassesFromSource)$/,
		home: "helpers/engine/candidates.ts",
		allowed: [
			{
				where: "core/diagnostics-api.test.ts",
				why: "the subject: the build's extractor handed no Report hears nothing",
			},
			{
				where: "editor/editor-entry.test.ts",
				why: "the subject: the build's diagnostic, whose place is a `site` and not a span",
			},
			{
				where: "scanner/file-diagnostics.test.ts",
				why: "the subject: what the build's extractor reports alone, with no span, and into a DiagnosticSink",
			},
		],
	},
	{
		...TESTS,
		helper: "freshImport (helpers/fs/modules.ts)",
		call: "vi.resetModules",
		home: "helpers/fs/modules.ts",
	},
	{
		...TESTS,
		// Any span spread into `slice`: through a cast it crashes on a null span
		// instead of failing, and with a null check it is `spanText` again.
		helper: "spanned or spanText (helpers/kit/spans.ts)",
		call: "slice",
		args: (args) => args.length === 1 && args[0].startsWith("..."),
		home: "helpers/kit/spans.ts",
	},
	{
		...TESTS,
		// Whitespace runs folded to one space: `collapse`, under another name.
		helper: "collapse (helpers/engine/compiled-css.ts), not a fold of its own",
		call: /(?:^|\.)replace(?:All)?$/,
		args: ([pattern, by]) => pattern === String.raw`/\s+/g` && /^(["'`]) \1$/.test(by ?? ""),
		home: "helpers/engine/compiled-css.ts",
	},
	{
		...TESTS,
		// The utilities' CSS joined by hand off a compile the kit already joins.
		helper: "compileClasses(…).css (helpers/engine/rules.ts)",
		call: "rulesOf",
		args: ([result]) => /^compileClasses\(/.test(result ?? ""),
		home: "helpers/engine/rules.ts",
	},
	{
		...TESTS,
		// A wall-clock bound holds only on the machine it was measured on.
		helper: "expectLinear (helpers/kit/linear.ts)",
		call: "performance.now",
		home: "helpers/kit/linear.ts",
	},
	{
		...TESTS,
		// Two positions compared by hand pass when the first is missing: -1 is
		// before every position.
		helper: "expectInOrder (helpers/kit/order.ts)",
		call: new RegExp(
			String.raw`^expect\([\s\S]*${POSITION.source}[\s\S]*\)\.(?:not\.)?toBe(?:Less|Greater)Than(?:OrEqual)?$`,
		),
		args: ([other]) => POSITION.test(other ?? ""),
		home: "helpers/kit/order.ts",
	},
	{
		...TESTS,
		// Compiled CSS read by pattern in the suites of the compile itself.
		helper: "the compiled-CSS readers (helpers/engine/compiled-css.ts)",
		under: "compile",
		call: /(?:^|\.)match(?:All)?$/,
		home: "helpers/engine/compiled-css.ts",
	},
	{
		...TESTS,
		// The printed lines, through the names they were passed on under.
		helper: "printedMessagesOf or printedMessages (helpers/kit/console.ts)",
		imports: /^(?:printedMessages|printedOf)$/,
		from: /(?:^\.|\/helpers)\/(?:cli|dist)\.js$/,
		home: "helpers/kit/console.ts",
	},
	{
		...TESTS,
		// The installed engine's manifest by hand, its `exports` checked against
		// nothing.
		helper: "installedEngine (helpers/fs/package-layout.ts)",
		// Built, so this rule's own line holds no copy of what it looks for.
		literal: ["node_modules", "rainbowindex", "package.json"].join("/"),
		home: "helpers/fs/package-layout.ts",
		allowed: [
			{
				where: "helpers/fs/package-layout.test.ts",
				why: "the manifest installedEngine writes, read back",
			},
		],
	},
	{
		...TESTS,
		// The brand palette alone, under whatever name a suite gave it.
		helper: "BRAND_COLOR or BRAND_THEME (helpers/fixtures/fixture-css.ts)",
		literal: /@color \{\s*brand: 0\.18 330;\s*\}/,
		home: "helpers/fixtures/fixture-css.ts",
		allowed: [
			{
				where: "project/preset.test.ts",
				why: "the subject: a palette inside a comment, which the preset encoder must not read",
			},
		],
	},
];

describe("the test harness", () => {
	for (const canonical of CANONICAL) {
		it(`is how a suite reaches ${canonical.helper}, but for the sites still pending`, () => {
			holdCanonical(canonical);
		});
	}

	/**
	 * The helpers live by family: `checkout/` reads the repository's own files,
	 * `engine/` drives the compiler, `fs/` stands up projects and packages,
	 * `kit/` holds the assertions every suite writes with, and `fixtures/` the
	 * shared inputs. A guard over the code needs a reader that loads none of
	 * the engine it guards, so `checkout/` reaches nothing in `src/`.
	 */
	it("keeps the checkout readers free of the engine they read", () => {
		const dir = "__tests__/helpers/checkout";
		const files = readdirSync(repoPath(dir))
			.filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
			.map((name) => `${dir}/${name}`);
		const intoSrc = moduleGraph(files)
			.filter(({ to }) => to?.startsWith("src/") === true)
			.map(({ from, to }) => `${from} → ${to}`);
		expect(intoSrc).toEqual([]);
	});

	/**
	 * A scanner suite writes a table as `rows()` (helpers/kit/rows.ts), which
	 * names every row, refuses a name written twice and an empty table, and
	 * lists the rows it leaves out with the reason: a raw `.each` decides each
	 * of those again, in its own way. A table `rows()` cannot express keeps its
	 * `.each` only by leaving these folders' rule, here, with the reason.
	 */
	it("keeps the scanner suites' tables on rows()", () => {
		const raw = ON_ROWS.flatMap((dir) => repoFiles("**/*.ts", { under: dir })).flatMap((file) =>
			callsOf(readRepoFile(file), file)
				.filter(({ callee }) => RAW_EACH.test(callee))
				.map(({ callee, line }) => `${file}:${line}: ${callee}`),
		);
		expect(raw, "write the table with rows() (helpers/kit/rows.ts)").toEqual([]);
	});

	it("has no helper outside a family", () => {
		const loose = readdirSync(repoPath("__tests__/helpers"), { withFileTypes: true })
			.filter((entry) => !entry.isDirectory())
			.map((entry) => entry.name);
		expect(loose).toEqual([]);
	});
});
