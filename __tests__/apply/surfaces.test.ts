/**
 * One `@apply`, on every surface that reads it: the PostCSS pass, which
 * expands it where the stylesheet wrote it, and the engine's own text path —
 * `compileProject`, which the CLI and an editor render take, and a class
 * compiled by `createCompiler`, which expands a `@utility` body. The two have
 * to resolve the same classes and report them in the same words, or one
 * stylesheet gets two answers depending on which surface built it.
 */

import { describe, expect, it } from "vitest";
import { applyTo } from "../helpers/apply.js";
import { collapse } from "../helpers/compiled-css.js";
import { messagesOf } from "../helpers/diagnostics.js";
import { compileClasses } from "../helpers/rules.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import {
	APPLY_ENTRY,
	applyDepthLimit,
	applyRun,
	circularApply,
	markupBody,
	scalesTheme,
	unknownInApply,
	utilityRule,
} from "./kit.js";

/** What the PostCSS plugin reports building `css`. */
const pluginSays = async (css: string) => (await applyRun(css)).warnings;
/** What `compileProject` reports building `css` — no PostCSS in sight. */
const textPathSays = async (css: string) => (await compileStylesheet(css)).warnings;

// The PostCSS pass reported an unresolved `@apply` class and `compileProject`
// did not, so a compile that does not go through that pass dropped the typo in
// silence. An unknown *variant* in the same statement was already reported on
// both, which is the asymmetry these pin.
describe("a stylesheet @apply", () => {
	it.each([
		[
			".card { @apply zzz; }",
			'[RI-1005] Unknown utility "zzz" in @apply. Correct the class name. The class was skipped.',
		],
		[
			".card { @apply px-4 zzz; }",
			'[RI-1005] Unknown utility "zzz" in @apply. Correct the class name. The class was skipped.',
		],
		[
			".card { @apply hover:zzz; }",
			'[RI-1005] Unknown utility "hover:zzz" in @apply. Correct the class name. The class was skipped.',
		],
	])("%s reports RI-1005 on both paths, in the same words", async (rule, expected) => {
		expect(await textPathSays(`${APPLY_ENTRY}${rule}`)).toEqual([expected]);
		expect(await pluginSays(`${APPLY_ENTRY}${rule}`)).toEqual([expected]);
	});

	it.each([
		// A marker emits nothing by design, on either path.
		[".card { @apply group; }", []],
		[".card { @apply peer flex; }", []],
		// The class resolves; only its variant does not, and that is RI-1004.
		[".card { @apply nosuchvariant:p-1; }", ["RI-1004"]],
		// An arbitrary property resolves without any utility behind it.
		[".card { @apply [foo:bar]; }", []],
	])("%s raises no RI-1005 on either path", async (rule, codes) => {
		const text = await compileStylesheet(`${APPLY_ENTRY}${rule}`);
		expect(text.codes).toEqual(codes);
		expect((await applyRun(`${APPLY_ENTRY}${rule}`)).codes).toEqual(codes);
	});

	it("reports one unknown utility once, however many surfaces look at it", async () => {
		// In an entry the compile resolves every `@apply` and reports it; the
		// plugin's pass resolves it again only to write it.
		expect((await applyRun(`${APPLY_ENTRY}.card { @apply zzz; }`)).codes).toEqual(["RI-1005"]);
	});

	it("is reported by the compile alone in an entry, whatever words the expansion would use", () => {
		// What the expansion still says is what only it can see: an `@apply`
		// outside a rule. Not a resolution the compile already reported, so no
		// warning depends on two readers wording it the same.
		const css = ".card { @apply zzz nosuchvariant:flex; }\n@apply flex;";
		expect(applyTo(css, undefined, { resolved: true }).codes).toEqual(["RI-1006"]);
		expect(applyTo(css).codes).toEqual(expect.arrayContaining(["RI-1005", "RI-1004", "RI-1006"]));
	});

	// Both readers word an unknown variant as `@apply` does — `in "x:flex" in
	// @apply`, never a class in markup's `in "x:flex".` — so a stylesheet the
	// compile does not resolve (a referencing one) says it in the same words.
	it("reports one unknown variant once, as it reports one unknown utility", async () => {
		expect((await applyRun(`${APPLY_ENTRY}.x { @apply nosuchvariant:flex; }`)).warnings).toEqual([
			expect.stringContaining('Unknown variant "nosuchvariant" in "nosuchvariant:flex" in @apply.'),
		]);
		expect(await textPathSays(`${APPLY_ENTRY}.x { @apply nosuchvariant:flex; }`)).toEqual([
			expect.stringContaining('Unknown variant "nosuchvariant" in "nosuchvariant:flex" in @apply.'),
		]);
	});

	it("still reports the class in markup's words when the markup names it too", async () => {
		const result = await compileStylesheet(`${APPLY_ENTRY}.x { @apply nosuchvariant:flex; }`, [
			"nosuchvariant:flex",
		]);
		expect(result.warnings).toEqual([
			expect.stringContaining('in "nosuchvariant:flex" in @apply.'),
			expect.stringContaining('in "nosuchvariant:flex". '),
		]);
	});

	it("is silenced by the entry's own ri-disable, as every compile warning is", async () => {
		expect(
			await textPathSays(`${APPLY_ENTRY}/* ri-disable RI-1005 */\n.card { @apply zzz; }`),
		).toEqual([]);
	});

	it("names an unknown class the same way when the pass runs on its own", () => {
		expect(applyTo(".x { @apply nope-4; }", scalesTheme("")).warnings).toEqual([
			unknownInApply("nope-4"),
		]);
	});
});

describe("an @apply in an @utility body", () => {
	// Each row states the body once, and both paths are held to it: the engine
	// compiles it on `.card`, and the plugin applies `card` on `.x`.
	const BRAND = "@color { brand: oklch(0.5 0.1 250); }\n";
	it.each([
		[
			"a declaration after it",
			"@utility card { @apply p-4; padding-top: 0; }",
			`${markupBody("p-4")}; padding-top: 0`,
		],
		[
			"a variant, as a nested block",
			`${BRAND}@utility card { @apply hover:bg-brand; }`,
			`&:hover { ${markupBody("bg-brand", scalesTheme(BRAND))} }`,
		],
		[
			"a variant group, as the spelled-out classes",
			"@utility card { @apply p-4 hover:(underline); }",
			`${markupBody("p-4")}; &:hover { ${markupBody("underline")} }`,
		],
	])("expands the same on both paths, with %s", (_with, css, body) => {
		const theme = scalesTheme(css);
		expect(utilityRule("card", theme)).toBe(`.card { ${body} }`);
		const applied = applyTo(".x { @apply card; }", theme);
		expect(applied.warnings).toEqual([]);
		expect(collapse(applied.css)).toBe(`.x { ${body} }`);
	});

	it("is a project's own utility before it is a marker, on both paths", () => {
		// The PostCSS path answered `group` from a hard-coded set before the
		// resolvers ran, so a project that named a utility `group` never saw it.
		const theme = scalesTheme("@utility group { gap: 1rem; }");
		const applied = applyTo(".x { @apply group; }", theme);
		expect(applied.warnings).toEqual([]);
		expect(collapse(applied.css)).toBe(".x { gap: 1rem }");
		expect(utilityRule("group", theme)).toBe(".group { gap: 1rem }");
	});

	it("reports a class nothing resolves the way a stylesheet @apply does, and applies the rest", () => {
		// A typo inside a `@utility` body that took the body with it would leave
		// no rule, no declaration and not a word.
		const { css, diagnostics } = compileClasses(
			["card"],
			scalesTheme("@utility card { @apply p-4 nope-4; }"),
		);
		expect(messagesOf(diagnostics)).toEqual([unknownInApply("nope-4", "card")]);
		expect(collapse(css)).toBe(`.card { ${markupBody("p-4")} }`);
	});

	it("reports no marker, which emits nothing by design", () => {
		expect(
			compileClasses(["card"], scalesTheme("@utility card { @apply group peer group/item p-4; }"))
				.codes,
		).toEqual([]);
	});
});

// The sentences every other `@apply` suite builds through the kit (./kit.ts),
// pinned here once, in full, where the wording is the point.
describe("the @apply diagnostics' sentences", () => {
	it.each([
		[
			unknownInApply("zzz"),
			'[RI-1005] Unknown utility "zzz" in @apply. Correct the class name. The class was skipped.',
		],
		[
			unknownInApply("nope-4", "card"),
			'[RI-1005] Unknown utility "nope-4" in @apply in @utility "card". Correct the class name. The class was skipped.',
		],
		[
			circularApply("loop-a"),
			'[RI-1005] Circular @apply in @utility "loop-a". Break the cycle. The inner @apply was skipped.',
		],
		[
			applyDepthLimit("d5"),
			'[RI-1005] @apply recursion depth limit reached in @utility "d5". Shorten the chain. The inner @apply was skipped.',
		],
	])("%s", (built, pinned) => {
		expect(built).toBe(pinned);
	});
});
