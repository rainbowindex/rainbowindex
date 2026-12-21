/**
 * One `@apply`, on every surface that reads it: the PostCSS pass, which
 * expands it where the stylesheet wrote it, and the engine's own text path —
 * `compileProject`, which the CLI and an editor render take, and a class
 * compiled by `createCompiler`, which expands a `@utility` body. The two have
 * to resolve the same classes and report them in the same words, or one
 * stylesheet gets two answers depending on which surface built it.
 */

import { describe, expect, it } from "vitest";
import { applyTo } from "../helpers/engine/apply.js";
import { collapse } from "../helpers/engine/compiled-css.js";
import { messagesOf } from "../helpers/kit/diagnostics.js";
import { compileClasses } from "../helpers/engine/rules.js";
import {
	applyDepthLimit,
	applyEntry,
	applyEntryText,
	bothPaths,
	circularApply,
	inMarkup,
	inStylesheet,
	markupBody,
	scalesTheme,
	unknownInApply,
} from "./kit.js";

// The PostCSS pass reported an unresolved `@apply` class and `compileProject`
// did not, so a compile that does not go through that pass dropped the typo in
// silence. An unknown *variant* in the same statement was already reported on
// both, which is the asymmetry these pin.
describe("a stylesheet @apply", () => {
	it.each([
		[".card { @apply zzz; }", "zzz"],
		[".card { @apply px-4 zzz; }", "zzz"],
		[".card { @apply hover:zzz; }", "hover:zzz"],
	])("%s reports RI-1005 on both paths, in the same words", async (rule, unknown) => {
		const { plugin, text } = await bothPaths(rule);
		expect(text.warnings).toEqual([unknownInApply(unknown)]);
		expect(plugin.warnings).toEqual([unknownInApply(unknown)]);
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
		const { plugin, text } = await bothPaths(rule);
		expect(text.codes).toEqual(codes);
		expect(plugin.codes).toEqual(codes);
	});

	it("reports one unknown utility once, however many surfaces look at it", async () => {
		// In an entry the compile resolves every `@apply` and reports it; the
		// plugin's pass resolves it again only to write it.
		expect((await applyEntry(".card { @apply zzz; }")).codes).toEqual(["RI-1005"]);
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
		const { plugin, text } = await bothPaths(".x { @apply nosuchvariant:flex; }");
		const said = [
			expect.stringContaining('Unknown variant "nosuchvariant" in "nosuchvariant:flex" in @apply.'),
		];
		expect(plugin.warnings).toEqual(said);
		expect(text.warnings).toEqual(said);
	});

	it("still reports the class in markup's words when the markup names it too", async () => {
		const result = await applyEntryText(".x { @apply nosuchvariant:flex; }", [
			"nosuchvariant:flex",
		]);
		expect(result.warnings).toEqual([
			expect.stringContaining('in "nosuchvariant:flex" in @apply.'),
			expect.stringContaining('in "nosuchvariant:flex". '),
		]);
	});

	it("is silenced by the entry's own ri-disable, as every compile warning is", async () => {
		expect(
			(await applyEntryText("/* ri-disable RI-1005 */\n.card { @apply zzz; }")).warnings,
		).toEqual([]);
	});

	it("names an unknown class the same way when the pass runs on its own", () => {
		expect(applyTo(".x { @apply nope-4; }", scalesTheme("")).warnings).toEqual([
			unknownInApply("nope-4"),
		]);
	});
});

describe("an @utility body's @apply, read by the engine and the plugin alike", () => {
	// Each row states the body once, and both paths are held to it: the engine
	// compiles the class `card` in markup, and the plugin applies `card` on a
	// stylesheet rule — `.card` too, so the two print one rule.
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
	])("expands the same on both paths, with %s", (_with, theme, body) => {
		const written = [inMarkup("card", theme), inStylesheet("@apply card;", theme)];
		expect(written.map(({ codes }) => codes)).toEqual([[], []]);
		expect(written.map(({ css }) => collapse(css))).toEqual([
			`.card { ${body} }`,
			`.card { ${body} }`,
		]);
	});

	it("is a project's own utility before it is a marker, on both paths", () => {
		// The PostCSS path answered `group` from a hard-coded set before the
		// resolvers ran, so a project that named a utility `group` never saw it.
		const theme = "@utility group { gap: 1rem; }";
		const written = [inMarkup("group", theme), inStylesheet("@apply group;", theme)];
		expect(written.map(({ codes }) => codes)).toEqual([[], []]);
		expect(written.map(({ css }) => collapse(css))).toEqual([
			".group { gap: 1rem }",
			".card { gap: 1rem }",
		]);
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
