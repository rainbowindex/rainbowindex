/**
 * One class's compile (engine/class-entry.ts): the entry it makes — a rule, a
 * marker, an unknown utility or an unknown variant, each carrying what the
 * compile loop replays for it — the RI-1002 reading of an arbitrary value
 * nothing takes, and the memo that keeps one entry per (theme, class).
 */

import { assert, describe, expect, it } from "vitest";
import { diagnostic } from "../../src/diagnostics.js";
import { CLASS_COMPILE_MEMO_CAP, compileClassMemo } from "../../src/engine/class-entry.js";
import { createCompiler } from "../../src/engine/index.js";
import { codesOf, withCode } from "../helpers/kit/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { compileClasses, rulesOf } from "../helpers/engine/rules.js";
import { shippedDefaults, themeOf, withFixtures } from "../helpers/engine/theme.js";
import { DEMAND_FAMILIES } from "../../src/theme/tokens/token-refs.js";

/** A text size and a shadow, so a class can record a token and a support row. */
const TOKENS = "@text { lg: 1.25rem, 1.4; }\n@shadow { md: 0 4px 8px oklch(0 0 0 / 0.15); }";

describe("the entry a class makes", () => {
	it("is a rule that says everything the loop replays for it", () => {
		const theme = themeOf(TOKENS);
		const entry = compileClassMemo("hover:shadow-md", theme);
		assert(entry.kind === "rule");
		expect(entry.rule.selector).toBe(".hover\\:shadow-md:hover");
		expect(entry.declarations.some((d) => d.property === "box-shadow")).toBe(true);
		// A shadow's value is inlined, so the class records no token; the shadow
		// family's slots are a support row, which it does record.
		expect(entry.recorded).toBeNull();
		expect(entry.support.length).toBeGreaterThan(0);
		// A class reading a token keeps what it recorded, and nothing else.
		const text = compileClassMemo("text-lg", theme);
		assert(text.kind === "rule");
		expect([...(text.recorded?.usedTextSizes ?? [])]).toEqual(["lg"]);
		// The loop replays that same entry: its rule, by identity.
		const result = createCompiler().compile(["hover:shadow-md"], theme);
		expect(result.rules[0]).toBe(entry.rule);
		expect(result.registrations).toEqual(
			expect.arrayContaining([...entry.support[0].registrations]),
		);
	});

	it("says why a class has no rule, each reason with what it needs", () => {
		const theme = themeOf(TOKENS);
		expect(compileClassMemo("hovr:p-4", theme)).toMatchObject({
			kind: "unknown-variant",
			variant: "hovr",
		});
		expect(compileClassMemo("group/item", theme)).toMatchObject({ kind: "marker" });
		expect(compileClassMemo("foo-[3px]", theme)).toMatchObject({
			kind: "unknown-utility",
			arbitraryWarning: { code: "RI-1002" },
		});
	});

	it("is reported for its variant alone when the variant is unknown, whatever its arbitrary value", () => {
		// The utility resolved — `p-[3px]` is a padding — so the class is not an
		// arbitrary value that failed, and RI-1002 saying it could not resolve
		// one sends the reader after the wrong half of the class.
		const theme = shippedDefaults();
		for (const cls of ["hovr:p-[3px]", "hovr:bg-[red]"]) {
			expect(compileClassMemo(cls, theme), cls).toMatchObject({
				kind: "unknown-variant",
				variant: "hovr",
			});
			expect(compileClasses([cls], theme).codes, cls).toEqual(["RI-1004"]);
		}
	});
});

describe("an arbitrary value nothing takes (RI-1002)", () => {
	it("is reported, naming the class, under a known variant or none", () => {
		const result = compileClasses(["xyzunknown-[notavalue]"]);
		expect(withCode(result, "RI-1002")).toEqual([
			expect.stringContaining("xyzunknown-[notavalue]"),
		]);
		expect(compileClasses(["hover:foo-[3px]"]).codes).toEqual(["RI-1002"]);
	});

	it("is not said for a value a utility takes, nor for a bracket that is an attribute", () => {
		expect(compileClasses(["p-[20px]"]).codes).toEqual([]);
		expect(compileClasses(["data-[state=active]"]).codes).toEqual([]);
	});

	it.each([
		"border-[foo:bar]",
		"p-[foo:bar]",
		"border-(foo:--x)",
		"border-[foo:bar]/7",
		"border-(foo:--x)/7",
		"text-[foo:bar]/50",
	])("names the hint when a hint naming no type is why %s did not resolve", (cls) => {
		// The generic advice sends the reader looking for a CSS property, which is
		// not the problem: `border-[foo:bar]` is an arbitrary *value* whose hint
		// names no type, so the class has asked for a reading no family has.
		// Every spelling, because the hint is written in a different place in each:
		// the parser takes it off `[foo:bar]` and `(foo:--x)`, while a value
		// carrying a `/modifier` keeps it in the name.
		const [said, ...more] = withCode(compileClasses([cls]), "RI-1002");
		expect(more).toEqual([]);
		expect(said).toContain("`foo` is no type");
		expect(said).toContain("line-width");
		expect(said).not.toContain("known CSS property");
	});

	it("keeps the general advice when the hint does name a type", () => {
		// What refused the class is the family, not the hint.
		expect(withCode(compileClasses(["scrollbar-thumb-[length:var(--x)]"]), "RI-1002")).toEqual([
			expect.stringContaining("known CSS property"),
		]);
	});

	it.each([
		["border-[FOO:bar]", "border-(FOO:--x)"],
		["border-[foo2:bar]", "border-(foo2:--x)"],
		["border-[--x:bar]", "border-(--x:--y)"],
		["border-[:bar]", "border-(:--x)"],
	])("reads %s and %s, whose hint is no lowercase identifier, alike", (...spellings) => {
		// An uppercase letter, a digit, a leading `--` or no name at all is no
		// hint grammar knows; both spellings refuse the class rather than hand the
		// value to the family's own slot, which wrote `border-color: FOO:bar`.
		for (const cls of spellings) {
			const result = compileClasses([cls]);
			expect(result.css, cls).toBe("");
			expect(result.codes, cls).toEqual(["RI-1002"]);
		}
	});

	it.each([
		["a no-break space", "[a\u00a0b]"],
		["a vertical tab", "[a\u000bb]"],
	])(
		"reads %s in a bracket as part of the value, and reports the class as [ab] is",
		(_what, cls) => {
			// Only CSS whitespace is what a script leaves between classes: `\s` also
			// took these two, so the class was read as scanner noise and said nothing.
			expect(compileClasses(["[ab]"]).codes).toEqual(["RI-1002"]);
			const result = compileClasses([cls]);
			expect(result.rules).toEqual([]);
			expect(withCode(result, "RI-1002")).toEqual([expect.stringContaining(`"${cls}"`)]);
			// An ASCII space is that whitespace: no class attribute holds one, so the
			// bracket is a fragment of a split, and stays unsaid.
			expect(compileClasses(["[a b]"]).codes).toEqual([]);
		},
	);

	it("reads a value that only looks hinted: the colon has to be its first, outside any function", () => {
		expect(compileClasses(["bg-[url(https://x/a.png)]"]).rules).toHaveLength(1);
		expect(compileClasses(["content-['a:b']"]).rules).toHaveLength(1);
	});
});

describe("the per-class memo", () => {
	const classes = ["p-4", "text-lg", "rounded-4", "shadow-md", "hover:p-2", "notavariant:p-4"];

	it("is one entry per (theme, class)", () => {
		const theme = themeOf(TOKENS);
		expect(compileClassMemo("hover:shadow-md", theme)).toBe(
			compileClassMemo("hover:shadow-md", theme),
		);
		// Another theme object is another memo.
		expect(compileClassMemo("hover:shadow-md", { ...theme })).not.toBe(
			compileClassMemo("hover:shadow-md", theme),
		);
	});

	it("replays a class's rule, warnings, tokens and support blocks on a hit", () => {
		// text-lg and shadow-md must resolve for the token-usage replay to have
		// anything to assert, and neither scale ships.
		const theme = themeOf(TOKENS);
		const compiler = createCompiler();
		const r1 = compiler.compile(classes, theme);
		const r2 = compiler.compile(classes, theme);

		expect(r1.rules.length).toBeGreaterThan(0);
		expect(rulesOf(r2)).toBe(rulesOf(r1));
		// Rule objects are memoized per (theme, class) — identity is reused.
		expect(r2.rules[0]).toBe(r1.rules[0]);
		// Warnings are said on a hit, not only on the first compile.
		expect(codesOf(r1)).toEqual(["RI-1004"]);
		expect(r2.diagnostics).toEqual(r1.diagnostics);
		expect(r1.usedTextSizes.size + r1.usedShadows.size).toBeGreaterThan(0);
		// Every usage set the compile records, one per demand family.
		for (const { write } of DEMAND_FAMILIES) {
			expect(r2[write.demand], write.demand).toEqual(r1[write.demand]);
		}
		expect(r2.usedTextColorNames).toEqual(r1.usedTextColorNames);
		expect(r2.keyframes).toEqual(r1.keyframes);
		expect(r2.registrations).toEqual(r1.registrations);
	});

	it("gives each class only what it recorded itself, whatever compiled before it", () => {
		// A token or a warning kept from one class would be charged to every class
		// compiled after it.
		const css = `${TOKENS}\n${BRAND_COLOR}`;
		const mixed = ["p-4", "text-lg", "flex", "notavariant:p-4", "m-2", "bg-brand-500", "grid"];
		const together = createCompiler().compile(mixed, themeOf(css));
		for (const cls of ["p-4", "flex", "m-2", "grid"]) {
			// A fresh theme misses the memo, so the class compiles on its own.
			const alone = createCompiler().compile([cls], themeOf(`${css}\n/* ${cls} */`));
			expect(alone.diagnostics, cls).toEqual([]);
			expect([...alone.usedTextSizes, ...alone.usedColorNames], cls).toEqual([]);
		}
		expect([...together.usedTextSizes]).toEqual(["lg"]);
		expect([...together.usedColorNames]).toEqual(["brand-500"]);
		expect(codesOf(together)).toEqual(["RI-1004"]);

		// Replayed from the memo in another order, the same classes record the same.
		const theme = themeOf(`${css}\n/* reordered */`);
		const compiler = createCompiler();
		const first = compiler.compile([...mixed].reverse(), theme);
		const hits = compiler.compile(["flex", "grid"], theme);
		expect([...first.usedTextSizes]).toEqual(["lg"]);
		expect(hits.usedTextSizes.size + hits.usedColorNames.size + hits.diagnostics.length).toBe(0);
	});

	it("keeps a caller's change to a result out of every later compile", () => {
		const theme = themeOf();
		const compiler = createCompiler();
		const r1 = compiler.compile(["p-4"], theme);
		const ruleCount = r1.rules.length;
		r1.rules.push({ selector: ".junk", css: ".junk {}" });
		r1.diagnostics.push(diagnostic("RI-1004", "junk"));
		r1.usedShadows.add("junk");
		const r2 = compiler.compile(["p-4"], theme);
		expect(r2.rules.length).toBe(ruleCount);
		expect(r2.diagnostics).toEqual([]);
		expect(r2.usedShadows.has("junk")).toBe(false);
	});

	it("compiles a changed class set against the same theme", () => {
		const theme = themeOf();
		const compiler = createCompiler();
		expect(compiler.compile(["p-4"], theme).rules.map((r) => r.selector)).toEqual([".p-4"]);
		expect(
			compiler
				.compile(["p-4", "m-2"], theme)
				.rules.map((r) => r.selector)
				.sort(),
		).toEqual([".m-2", ".p-4"]);
		expect(compiler.compile(["m-2"], theme).rules.map((r) => r.selector)).toEqual([".m-2"]);
	});

	it("shares no entry between two theme objects", () => {
		const t1 = themeOf();
		const t2 = themeOf(BRAND_COLOR);
		const compiler = createCompiler();
		expect(compiler.compile(["bg-brand-500"], t1).rules).toHaveLength(0);
		expect(compiler.compile(["bg-brand-500"], t2).rules).toHaveLength(1);
		expect(compiler.compile(["bg-brand-500"], t1).rules).toHaveLength(0);
	});

	it("compiles correctly while it clears at its cap, in that compile and in later ones", () => {
		// The cap is crossed by flooding; the clear itself is root/memo.test.ts's
		// `BoundedMap`. A broken clear skips the branch rather than hanging, so the
		// results below are still checked.
		const MORE_THAN_THE_CAP = CLASS_COMPILE_MEMO_CAP + 1;
		const theme = withFixtures(["colors"]);
		const compiler = createCompiler();
		expect(compiler.compile(["p-4"], theme).rules).toHaveLength(1);

		const junk = Array.from({ length: MORE_THAN_THE_CAP }, (_, i) => `junk-${i}`);
		const flood = compiler.compile([...junk, "p-4", "flex"], theme);
		expect(flood.rules).toHaveLength(2);
		expect(rulesOf(flood)).toContain("calc(4 * var(--spacing))");
		expect(rulesOf(flood)).toContain("display: flex");

		const after = compiler.compile(["p-4", "text-error-500"], theme);
		expect(after.rules).toHaveLength(2);
		expect(rulesOf(after)).toContain("calc(4 * var(--spacing))");
		expect(rulesOf(after)).toContain("var(--color-error-500)");
	});
});
