/**
 * A stylesheet that only applies classes — a CSS module, a component's own
 * stylesheet — through the PostCSS plugin.
 *
 * It lands in the same bundle as the entry's output, after it, so it emits its
 * own rules and nothing an entry owns: no preflight, no base, no bare `:root`
 * (helpers/engine/compiled-css.ts reads that signature). What it does emit beside its
 * rules is a `:where(:root)` block of the tokens they read that the entry may
 * not declare — the one residual of the referencing model — written so it loses
 * to everything: the entry's `:root`, a `[data-theme]` override, the app's own
 * CSS. postcss-entry-kind.test.ts holds the line between the two compiles
 * when an `@import` draws it.
 *
 * Then `@reference`, the at-rule such a file names its theme with. In such a
 * file it settles the kind and is read; in an entry it names nothing and is
 * inert, which RI-1617 says; and where the theme it names disagrees with the
 * entry on a token the file emits, the page renders a value the file was not
 * compiled with, which RI-1618 says.
 */

import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BRAND_COLOR, BRAND_SPACING, BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { compileScannedProject } from "../../src/compile/scan.js";
import {
	compiledAs,
	declarationsOf,
	declared,
	ruleBody,
	ruleShapes,
	tokenLayer,
} from "../helpers/engine/compiled-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { postcssSession, type PostcssSession, runPostcss } from "../helpers/engine/postcss.js";
import { entry, testProject } from "../helpers/fs/test-project.js";

// The real scan, observed: a referencing compile emits nothing that depends on
// the classes the app uses — a partial with `@reference` beside its own
// `@utility` included — so it must not run it.
vi.mock("../../src/compile/scan.js", async (original) =>
	(await import("./observed-scan.js")).observeScan(await original()),
);

/** Where the CSS module a case compiles sits, as a bundler hands it over. */
const MODULE = "src/Button.module.css";

/**
 * A project with an entry where every command looks for one, and a second
 * theme off that path that only `@reference` could name.
 */
const project = testProject({
	"src/styles.css": entry(BRAND_SPACING),
	"design/tokens.css": entry(
		`@color {\n\tnavy: 0.3 250;\n}\n@utility stamp {\n\tcontent: "design";\n}\n`,
	),
});

/**
 * The plugin over `cwd`, one processor for every run, each compiling the CSS
 * module at {@link MODULE} unless it names another file.
 */
function moduleIn(cwd: string): PostcssSession {
	return postcssSession({ cwd }, { from: MODULE });
}

/** A CSS module of {@link project}. */
const asModule = moduleIn(project);

describe("PostCSS plugin — a stylesheet that only applies classes", () => {
	/** A project with no stylesheet that declares a theme at all. */
	const themeless = testProject({ "src/Button.module.css": ".btn {\n\t@apply px-4;\n}\n" });

	it("expands against the project's theme and emits only its own rules", async () => {
		const { css, codes, dependencies } = await asModule(".btn {\n\t@apply px-4 bg-brand-500;\n}\n");

		// The role resolves, which it cannot without the project's theme…
		expect(declarationsOf(css, ".btn")).toEqual({
			"background-color": "var(--color-brand-500)",
			"padding-inline": "calc(4 * var(--spacing))",
		});
		expect(codes).toEqual([]);
		// …and nothing generated comes with it but the tokens those rules read.
		// Preflight or a base here lands after the entry's in the bundle and resets
		// the project's own values across the whole app.
		expect(compiledAs(css)).toBe("referencing");
		expect(css).not.toContain(".flex");
		// The token the rule reads, and only that one: `--spacing` is in the
		// entry's `:root` whatever the entry uses, so this file does not repeat it.
		expect(tokenLayer(css)).toEqual([expect.stringMatching(/^--color-brand-500: light-dark\(/)]);
		// The theme it read is a file whose edits have to recompile this one.
		expect(dependencies).toEqual([join(project, "src/styles.css")]);
	});

	it("scans no source files for it", async () => {
		// Nothing it emits depends on the classes the app uses, so the scan — the
		// most expensive part of a compile — is skipped rather than thrown away.
		await asModule(".btn {\n\t@apply px-4;\n}\n");
		expect(compileScannedProject).not.toHaveBeenCalled();
	});

	it("reads the theme `@reference` names instead of the discovered entry", async () => {
		const { css, codes, dependencies } = await asModule(
			'@reference "../design/tokens.css";\n.btn {\n\t@apply bg-navy-500 stamp;\n}\n',
		);

		expect(declarationsOf(css, ".btn")).toEqual({
			"background-color": "var(--color-navy-500)",
			content: '"design"',
		});
		expect(css).not.toContain("@reference");
		expect(codes).toEqual([]);
		expect(dependencies).toEqual([join(project, "design/tokens.css")]);
	});

	it("resolves only the discovered entry's theme without one", async () => {
		// The mirror of the case above: the same classes, no `@reference`, and the
		// entry every command resolves is the theme — which has neither of them.
		const { codes } = await asModule(".btn {\n\t@apply bg-navy-500 stamp;\n}\n");
		expect(codes).toEqual(["RI-1005", "RI-1005"]);
	});

	it("warns RI-1616 when `@reference` does not resolve, and still emits its rules", async () => {
		const result = await asModule('@reference "./nowhere.css";\n.btn {\n\t@apply px-4;\n}\n');

		expect(result.codes).toEqual(["RI-1616"]);
		expect(withCode(result, "RI-1616")).toEqual([expect.stringContaining("./nowhere.css")]);
		expect(result.css).toContain("calc(4 * var(--spacing))");
		// No theme stylesheet was read, so nothing else in the bundle declares the
		// baseline this rule reads: the file has to carry it, at zero specificity.
		expect(declared(result.css, "spacing")).toEqual(["0.25rem"]);
		expect(compiledAs(result.css)).toBe("referencing");
	});

	it("reports what its own `@import`s could not read, as the entry's compile would", async () => {
		// A component whose import names a file that is not there. Nothing of its is
		// a theme — it expands against the project's entry — so the referencing
		// compile reads that import for nothing — yet the warning the inliner
		// produces for it is this file's, as the same import in an entry reports
		// RI-1041. docs/postcss-plugin.md promises it without saying which kind of
		// stylesheet holds the import.
		const missing = await asModule('@import "./nope/app.css";\n.btn {\n\t@apply px-4;\n}\n');
		expect(withCode(missing, "RI-1041")).toEqual([expect.stringContaining("./nope/app.css")]);
		expect(missing.css).toContain("calc(4 * var(--spacing))");
		expect(compiledAs(missing.css)).toBe("referencing");
	});

	it.each([
		['@import "../src/styles.css";', "design/button.css"],
		// A condition on the import is read the way a bundler reads it — inside the
		// at-rule it spells — so there is nothing unread to report either.
		['@import "../design/tokens.css" layer(base);', "src/Button.module.css"],
	])("says nothing about an `@import` it could read: %s", async (imported, path) => {
		// The warnings are about what was left unread, so the component that imports
		// the entry — the shape a referencing stylesheet is written in — hears
		// nothing, and pays the read only because it has an `@import` at all.
		const { css, codes } = await asModule(`${imported}\n.btn {\n\t@apply px-4;\n}\n`, path);
		expect(codes).toEqual([]);
		expect(compiledAs(css)).toBe("referencing");
	});

	it("warns RI-1615 when the project has no entry to expand against", async () => {
		const { css, codes } = await moduleIn(themeless)(".btn {\n\t@apply px-4;\n}\n");

		expect(codes).toEqual(["RI-1615"]);
		// The built-in defaults, so the file still compiles to something usable.
		expect(css).toContain("calc(4 * var(--spacing))");
		// And `--spacing` is declared, once, in the zero-specificity block: with no
		// entry found, the baseline an entry would have written is declared nowhere
		// else in the bundle, so subtracting it would leave this rule reading a
		// variable holding nothing and the padding rendering as nothing.
		expect(declared(css, "spacing")).toEqual(["0.25rem"]);
		expect(tokenLayer(css)).toContain("--spacing: 0.25rem;");
		expect(compiledAs(css)).toBe("referencing");
	});

	it("silences RI-1615 through the file's own ri-disable comment", async () => {
		const { codes } = await moduleIn(themeless)(
			"/* ri-disable RI-1615 */\n.btn {\n\t@apply px-4;\n}\n",
		);
		expect(codes).toEqual([]);
	});

	it("compiles an entry that only applies classes as the entry it is", async () => {
		// The line in the other direction, and the shape most entries have: the
		// marker import is activation that no dependent stylesheet carries, so
		// `@import "rainbowindex"` with nothing but an `@apply` under it is still
		// a stylesheet of its own, base and all.
		const { css } = await asModule(entry(`.btn {\n\t@apply px-4;\n}\n`));
		expect(compiledAs(css)).toBe("entry");
		expect(compileScannedProject).toHaveBeenCalled();
	});

	it("compiles a stylesheet that declares anything of its own as the entry it is", async () => {
		// The line between the two compiles: one directive of its own — here a
		// `@utility` the file applies — and it owns a theme and a stylesheet.
		const { css, codes } = await asModule(
			'@utility stamp {\n\tcontent: "own";\n}\n.btn {\n\t@apply stamp;\n}\n',
		);
		expect(compiledAs(css)).toBe("entry");
		expect(css).toContain('content: "own"');
		expect(codes).not.toContain("RI-1005");
		expect(compileScannedProject).toHaveBeenCalled();
	});
});

describe("PostCSS plugin — the tokens a referencing stylesheet reads", () => {
	const THEME = entry(
		`@color {\n\tbrand: 0.18 330;\n\tduo: tomato / darkred;\n}\n@text {\n\thuge: 4rem, 1.1;\n}\n@weight {\n\tfat: 850;\n}\n@rounded {\n\tblob: 2rem;\n}\n`,
	);
	const project = testProject({ "src/styles.css": THEME });
	const asModule = moduleIn(project);
	const BRAND_500 =
		"--color-brand-500: light-dark(oklch(0.663 0.209 329.365), oklch(0.663 0.209 329.365));";

	it("declares the theme's value for every family the entry emits on demand", async () => {
		const { css, codes } = await asModule(
			".btn {\n\t@apply bg-brand-500 text-huge;\n\tfont-weight: var(--weight-fat);\n}\n",
		);
		expect(codes).toEqual([]);
		expect(tokenLayer(css)).toEqual([
			BRAND_500,
			"--text-huge: 4rem;",
			"--text-huge-leading: 1.1;",
			"--weight-fat: 850;",
		]);
	});

	it("reads what the project's own CSS names, not only what `@apply` wrote", async () => {
		// A hand-written `var()` in a CSS module has the same hole in it, and the
		// demand is read off the compiled file rather than off the expansion.
		const { css } = await asModule(".btn {\n\tcolor: var(--color-duo);\n\t@apply flex;\n}\n");
		expect(tokenLayer(css)).toEqual(["--color-duo: light-dark(tomato, darkred);"]);
	});

	it("leaves out what the entry declares whatever it uses", async () => {
		// `--spacing`, the radii and the semantic colours are in the entry's
		// `:root` unconditionally, so repeating them is noise at best and a second
		// answer at worst. The baseline is rendered, not listed, so a family that
		// stops being demand-gated needs no change here.
		const { css } = await asModule(
			".btn {\n\t@apply p-4 rounded-blob;\n\tcolor: var(--color-ink);\n}\n",
		);
		expect(tokenLayer(css)).toEqual([]);
		expect(css).not.toContain("--rounded-blob");
		expect(css).not.toContain("--color-ink:");
	});

	it("declares a radius no entry's `:root` holds: a `@reference`d theme's, or its own", async () => {
		// The baseline it leaves out is the one the bundle's entry writes, and these
		// two radii are only in another theme's.
		const dir = testProject({
			"src/styles.css": THEME,
			"design/tokens.css": entry("@rounded {\n\tpill: 3rem;\n\tunread: 4rem;\n}\n"),
		});
		const asModule = moduleIn(dir);
		const named = await asModule(
			'@reference "../design/tokens.css";\n.btn {\n\t@apply p-4;\n\tborder-radius: var(--rounded-pill);\n}\n',
		);
		expect(tokenLayer(named.css)).toEqual(["--rounded-pill: 3rem;"]);
		const own = await asModule(
			'@reference "./styles.css";\n@rounded {\n\tchip: 3px;\n}\n.btn {\n\t@apply p-4;\n\tborder-radius: var(--rounded-chip);\n}\n',
		);
		expect(tokenLayer(own.css)).toEqual(["--rounded-chip: 3px;"]);
	});

	it("emits nothing at all for a file that reads no token", async () => {
		const { css } = await asModule(".btn {\n\t@apply flex;\n}\n");
		expect(css.trim()).toBe(".btn {\n\tdisplay: flex;\n}");
	});

	it("follows a token whose own value reads another token", async () => {
		// `@color { link: var(--color-brand-500) }` is one hop: the alias is what
		// the rule reads, and its value is what needs the stop. The entry closes
		// its own `:root` the same way, over what it used.
		const dir = testProject({
			"src/styles.css": entry(`@color {\n\tbrand: 0.18 330;\n\tlink: var(--color-brand-500);\n}\n`),
		});
		const { css } = await moduleIn(dir)(".btn {\n\t@apply flex;\n\tcolor: var(--color-link);\n}\n");
		expect(tokenLayer(css)).toEqual([BRAND_500, "--color-link: var(--color-brand-500);"]);
	});

	it("writes them inside the theme's layer, with the entry's own layer statement", async () => {
		// Unlayered CSS beats layered CSS whatever the specificity, so a block
		// outside the layer the entry's `:root` is in would win instead of lose.
		const dir = testProject({
			"src/styles.css": entry(`@cascade rainbowindex;\n${BRAND_COLOR}`),
		});
		const { css } = await moduleIn(dir)(".btn {\n\t@apply bg-brand-500;\n}\n");
		expect(css).toContain("@layer rainbowindex;");
		expect(
			ruleShapes(css)
				.filter(({ selector }) => selector === ":where(:root)")
				.map(({ wrappers }) => wrappers),
		).toEqual([["@layer rainbowindex"]]);
		expect(tokenLayer(css)).toEqual([BRAND_500]);
	});

	it("declares nothing for an entry, which writes its own `:root`", async () => {
		const { css } = await asModule(`${BRAND_THEME}.btn {\n\t@apply bg-brand-500;\n}\n`);
		expect(compiledAs(css)).toBe("entry");
		expect(tokenLayer(css)).toEqual([]);
	});
});

describe("PostCSS plugin — `@reference` in an entry", () => {
	it("warns RI-1617, where it is inert", async () => {
		// The mirror of RI-1615/RI-1616: the at-rule names the theme a stylesheet
		// that only applies classes expands against, so in an entry it is stripped
		// and read by nothing.
		const result = await asModule(
			entry(`@reference "../design/tokens.css";\n.btn {\n\t@apply px-4;\n}\n`),
		);
		expect(withCode(result, "RI-1617")).toEqual([expect.stringContaining("../design/tokens.css")]);
		expect(result.css).not.toContain("@reference");
		// Still an entry, and still compiled as one.
		expect(compiledAs(result.css)).toBe("entry");
	});

	it("says nothing where it belongs", async () => {
		const { codes } = await asModule(
			'@reference "../design/tokens.css";\n.btn {\n\t@apply px-4;\n}\n',
		);
		expect(codes).toEqual([]);
	});

	it("says nothing about one in a partial the entry inlines either", async () => {
		// The partial keeps its `@reference` for the compile the bundler gives it
		// on its own; inlined into the entry it names nothing and is dropped, so
		// the entry does not report an at-rule it never wrote — which no project
		// could act on without breaking that standalone compile.
		const dir = testProject({
			"src/card.css": '@reference "./styles.css";\n.card {\n\t@apply px-4;\n}\n',
			"src/styles.css": entry(BRAND_SPACING),
		});
		const { css, codes } = await runPostcss(entry(`@import "./card.css";\n`), {
			cwd: dir,
			from: "src/styles.css",
		});
		expect(codes).not.toContain("RI-1617");
		expect(css).toContain("padding-inline:");
		expect(css).not.toContain("@reference");
	});

	it("names the at-rule that made the stylesheet an entry in RI-1617", async () => {
		// A stylesheet with directives of its own and nothing it applies: still an
		// entry, so the `@reference` is still inert, and the message says which
		// at-rule made it one rather than leaving the author to find it.
		const result = await asModule(
			'@reference "../design/tokens.css";\n@color {\n\tmine: 0.4 120;\n}\n.btn {\n\tcolor: red;\n}\n',
		);
		expect(withCode(result, "RI-1617")).toEqual([expect.stringContaining("`@color`")]);
		expect(compiledAs(result.css)).toBe("entry");
	});

	it("keeps an entry an entry when the `@reference` sits beside a package import", async () => {
		// The one shape that must not flip: the marker import is the unambiguous
		// "build a stylesheet here", so a `@reference` next to it is the mistake
		// RI-1617 reports.
		const result = await asModule(
			entry(
				`@reference "../design/tokens.css";\n@utility local-pad {\n\tpadding: 3rem;\n}\n.x {\n\t@apply local-pad;\n}\n`,
			),
		);
		expect(withCode(result, "RI-1617")).toHaveLength(1);
		expect(compiledAs(result.css)).toBe("entry");
	});
});

describe("PostCSS plugin — `@reference` beside directives of the file's own", () => {
	it("reads a `@reference` beside a local `@utility` as the partial it is", async () => {
		// Tailwind's own component pattern, which docs/postcss-plugin.md promises
		// keeps working: `@reference` names the theme, a `@utility` of the file's own
		// sits beside it, and the rule applies both. Read by entry activation alone
		// this file is an entry, and compiling it as one is the whole defect
		// `@reference` exists to remove — a second `:root` and a second preflight
		// landing after the entry's in the bundle, with the project's own roles
		// unknown. The at-rule settles it.
		const { css, codes } = await asModule(
			'@reference "../design/tokens.css";\n@utility local-pad {\n\tpadding: 3rem;\n}\n.x {\n\t@apply local-pad bg-navy-500;\n}\n',
		);

		// The local utility applied, and the referenced theme's role resolved.
		expect(declarationsOf(css, ".x")).toEqual({
			"background-color": "var(--color-navy-500)",
			padding: "3rem",
		});
		expect(declared(css, "color-navy-500")).toHaveLength(1);
		// And none of what an entry owns.
		expect(compiledAs(css)).toBe("referencing");
		expect(codes).toEqual([]);
		expect(compileScannedProject).not.toHaveBeenCalled();
	});

	it("resolves a `@custom` variant the partial declares beside its `@reference`", async () => {
		const { css, codes } = await asModule(
			'@reference "../design/tokens.css";\n@custom hocus (&:hover, &:focus);\n.x {\n\t@apply hocus:px-4 bg-navy-500;\n}\n',
		);

		// Both sides of the variant it declared, on its own rule.
		expect(ruleBody(css, ".x:hover, .x:focus")).toBe("padding-inline: calc(4 * var(--spacing));");
		expect(declarationsOf(css, ".x")).toEqual({ "background-color": "var(--color-navy-500)" });
		expect(codes).toEqual([]);
		expect(compiledAs(css)).toBe("referencing");
	});
});

describe("PostCSS plugin — a `@reference` that disagrees with the entry", () => {
	/** The entry's brand, and another stylesheet's; the second declares `mint` as well. */
	const disagreeing = (other: string) =>
		testProject({
			"src/styles.css": BRAND_THEME,
			"src/other.css": other,
		});

	it("warns RI-1618 on a token the file emits", async () => {
		// `@reference` decides what the file compiles against; the entry decides what
		// the page renders, because this file's copy lands at zero specificity. When
		// the two name different values for a token the file reads, the rule renders
		// a value it was not compiled with, and nothing in the output shows it.
		const dir = disagreeing("@color {\n\tbrand: 0.7 30;\n}\n");
		const result = await moduleIn(dir)(
			'@reference "./other.css";\n.btn {\n\t@apply bg-brand-500;\n}\n',
		);

		const [reported, ...more] = withCode(result, "RI-1618");
		expect(more).toEqual([]);
		expect(reported).toContain("--color-brand-500");
		expect(reported).toContain("./other.css");
		expect(reported).toContain(join(dir, "src/styles.css"));
		// The referenced theme is what the file compiled against, as documented.
		expect(declared(result.css, "color-brand-500")[0]).toContain("29.365");
	});

	it("says nothing when the `@reference` names the entry itself", async () => {
		const dir = disagreeing("@color {\n\tbrand: 0.7 30;\n}\n");
		const { codes } = await moduleIn(dir)(
			'@reference "./styles.css";\n.btn {\n\t@apply bg-brand-500;\n}\n',
		);
		expect(codes).toEqual([]);
	});

	it("says nothing when a token the file emits is one the entry does not have", async () => {
		// The ordinary case this token layer exists for: a stop only the module
		// applies fills a hole, and there is nothing for it to disagree with.
		const dir = disagreeing("@color {\n\tbrand: 0.18 330;\n\tmint: 0.8 160;\n}\n");
		const { codes } = await moduleIn(dir)(
			'@reference "./other.css";\n.btn {\n\t@apply bg-mint-500;\n}\n',
		);
		expect(codes).toEqual([]);
	});
});
