/**
 * The test harness is used, not copied. Every helper in `helpers/` that says
 * it is "the one place" for something is held to it here: a suite that writes
 * the activation line out, reads the checkout by a path of its own, runs the
 * PostCSS plugin by hand, spies on the console beside `captureConsole`, or
 * declares its own `themeOf` is a place where the helper's rule — every
 * warning reaches the test, nothing reaches the network, one spelling of a
 * fixture — can silently stop holding, and where a change to the helper does
 * not reach.
 *
 * Each rule reads what a suite's code says — the strings it writes, the calls
 * it makes, the names it declares — by containment (`holdCanonical`,
 * helpers/policy.ts): a copy is found inside a longer literal and whatever it
 * is named, and a comment that quotes one is not one. A copy whose text is
 * the test's subject is `allowed`, with the reason. A rule may also hold
 * `pending` counts while copies are moved, exact as every guard's are
 * (`holdRule`), so the list only shrinks.
 */

import { describe, it } from "vitest";
import { type Canonical, holdCanonical } from "../helpers/policy.js";
import { ACTIVATE } from "../helpers/test-project.js";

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
 * A `.map` that reads each problem's code out of a list: `codesOf`, written
 * again — `(d) => d.code`, `({ code }) => code` or `({ code: c }) => c`.
 */
const READS_CODES =
	/^\(?\s*(?:\{\s*code\s*(?::\s*(\w+)\s*)?\}|\w+)\s*\)?\s*=>\s*(?:(?:\w+\.)?code|\1)$/;

/** A path into the checkout spelled from the suite's own place, or from `REPO_ROOT` by hand. */
const CHECKOUT_PATH = /^new URL\(\s*["'`](?:\.\.\/){2}/;

/** An argument's code with adjacent string literals joined: `"../" + "../x"` reads as `"../../x"`. */
const joined = (code: string): string => code.replace(/(["'`])\s*\+\s*\1/g, "");

const CANONICAL: readonly Canonical[] = [
	{
		...TESTS,
		// The line, whole or as the head of a longer literal: `'@import
		// "rainbowindex";\n@color { … }'` is the copy most suites wrote.
		helper: "ACTIVATE or entry() (helpers/test-project.ts)",
		literal: ACTIVATION,
		home: "helpers/test-project.ts",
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
	declared("ACTIVATE", "helpers/test-project.ts"),
	{
		...TESTS,
		helper: "repoPath or readRepoFile (helpers/repo.ts)",
		call: /./,
		args: (args) => args.some((arg) => CHECKOUT_PATH.test(joined(arg))),
		home: "helpers/repo.ts",
	},
	{
		...TESTS,
		helper: "repoPath or readRepoFile (helpers/repo.ts), not a path joined to REPO_ROOT",
		call: /^(?:join|resolve)$/,
		args: ([first]) => first === "REPO_ROOT",
		home: "helpers/repo.ts",
		allowed: [
			{ where: "helpers/repo.test.ts", why: "what REPO_ROOT is, the subject of its own test" },
		],
	},
	{
		...TESTS,
		// A suite that rebuilds with one processor is the exception, and says so.
		helper: "runPostcss (helpers/postcss.ts)",
		call: "postcss",
		// However the formatter wraps the list.
		args: ([plugins]) => plugins !== undefined && /^\[\s*rainbowindex\(/.test(plugins),
		home: "helpers/postcss.ts",
		allowed: [
			{
				where: "integrations/postcss-rebuild.test.ts",
				why: "the subject: a watched rebuild, one processor run again",
			},
		],
	},
	{
		...TESTS,
		// `captureConsole` restores what it replaces and hands a suite every line,
		// each call's arguments joined; `consoleFromHere` is the one-test form.
		helper: "captureConsole or consoleFromHere (helpers/console.ts)",
		call: "vi.spyOn",
		args: ([target]) => target === "console",
		home: "helpers/console.ts",
	},
	{
		...TESTS,
		// Which list a `.map((d) => d.code)` reads — a sink's, or a result's own
		// `diagnostics` — is not on the page; `codesOf` and `ownCodes` say.
		helper: "codesOf or ownCodes (helpers/diagnostics.ts)",
		call: "map",
		args: ([read]) => read !== undefined && READS_CODES.test(read),
		home: "helpers/diagnostics.ts",
		allowed: [
			{
				where: "core/diagnostics-parity.test.ts",
				why: "rows of docs/diagnostics.md and its hand-on table, not reported problems",
			},
		],
	},
	{
		...TESTS,
		// `readTheme(css).theme` reads the theme and drops what reading it said:
		// `themeOf` throws on a warning, and `readTheme` is for asserting on one.
		helper: "themeOf, or readTheme with its codes asserted (helpers/theme.ts)",
		member: /^readTheme\([\s\S]*\)\.theme$/,
		home: "helpers/theme.ts",
	},
	declared("themeOf", "helpers/theme.ts"),
	// Compiled CSS is read back in one place, parsed (helpers/compiled-css.ts).
	declared("declarationsOf", "helpers/compiled-css.ts"),
	declared("tokenLayer", "helpers/compiled-css.ts"),
	declared("ruleBody", "helpers/compiled-css.ts"),
	declared("ruleIn", "helpers/compiled-css.ts"),
	declared("collapse", "helpers/compiled-css.ts"),
	declared("spanned", "helpers/spans.ts"),
	declared("spanOf", "helpers/spans.ts"),
	{
		...TESTS,
		// `throwsDiagnostic` matches the `DiagnosticError` a deliberate stop is, by
		// its code. A `toThrow` that finds the code in the message reads it back
		// out of text, and a bare one takes any error at all — a crash passes for
		// the refusal it was meant to pin.
		helper: "throwsDiagnostic(code) (helpers/diagnostics.ts)",
		call: /(?<!\.not)\.toThrow(?:Error)?$/,
		args: (args) =>
			args.length === 0 || (/RI-\d{4}/.test(args[0]) && !args[0].includes("throwsDiagnostic")),
		home: "helpers/diagnostics.ts",
		allowed: [
			{
				where: "helpers/resolve.test.ts",
				why: "the kit's own refusal, an Error that lists the warnings it will not drop",
			},
			{
				where: "helpers/rules.test.ts",
				why: "the kit's own refusal, an Error that lists the warnings it will not drop",
			},
			{
				where: "helpers/diagnostics.test.ts",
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
		helper: "codes, then withCode(source, code) (helpers/diagnostics.ts)",
		call: /^expect\.string(?:Matching|Containing)$/,
		args: ([text]) => /RI-\d{4}/.test(text ?? ""),
		home: "helpers/diagnostics.ts",
		allowed: [
			{
				where: "cli/cli-say.test.ts",
				why: "the terminal's own reading: that no code is read out of an error's text",
			},
			{ where: "helpers/vite.test.ts", why: "Vite's logger, which carries text alone" },
		],
	},
	{
		...TESTS,
		// The scanned build written out — sheet, resolver, cwd, a silent
		// `onInvalidPattern` — inherits the Google font resolver.
		helper: "scannedBuild (helpers/stylesheet.ts)",
		call: "compileScannedProject",
		args: ([options]) => options?.includes("stylesheetOf(") === true,
		home: "helpers/stylesheet.ts",
	},
	{
		...TESTS,
		// The identity font resolver: "no network, fonts as written" spelled again.
		helper: "KEEP_FONTS, or compileStylesheet / scannedBuild (helpers/stylesheet.ts)",
		code: /\(fonts(?::[^)]*)?\)\s*=>\s*fonts\b/,
		home: "helpers/stylesheet.ts",
	},
	{
		...TESTS,
		// A hand-threaded `collect()` a test has to remember to read.
		helper: "compileFunctions or functionValue (helpers/functions.ts)",
		imports: "compileCSSFunctions",
		home: "helpers/functions.ts",
	},
	{
		...TESTS,
		// Either reading alone skips the parity the other holds it to: values,
		// spans and diagnostics.
		helper: "readFile or candidatesOf (helpers/candidates.ts)",
		imports: /^(?:extractClassCandidates|extractClassesFromSource)$/,
		home: "helpers/candidates.ts",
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
		helper: "freshImport (helpers/modules.ts)",
		call: "vi.resetModules",
		home: "helpers/modules.ts",
	},
	{
		...TESTS,
		// A span read through a cast crashes on a null span instead of failing.
		helper: "spanned or spanText (helpers/spans.ts)",
		code: /\.slice\(\s*\.\.\.\(?[\w.[\]]+\s+as\s+(?:readonly\s+)?\[number,\s*number\]\)?\s*\)/,
		home: "helpers/spans.ts",
	},
	{
		...TESTS,
		// The installed engine's manifest by hand, its `exports` checked against
		// nothing.
		helper: "installedEngine (helpers/package-layout.ts)",
		// Built, so this rule's own line holds no copy of what it looks for.
		literal: ["node_modules", "rainbowindex", "package.json"].join("/"),
		home: "helpers/package-layout.ts",
		allowed: [
			{
				where: "helpers/package-layout.test.ts",
				why: "the manifest installedEngine writes, read back",
			},
		],
	},
	{
		...TESTS,
		// The brand palette alone, under whatever name a suite gave it.
		helper: "BRAND_COLOR or BRAND_THEME (helpers/fixture-css.ts)",
		literal: /@color \{\s*brand: 0\.18 330;\s*\}/,
		home: "helpers/fixture-css.ts",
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
});
