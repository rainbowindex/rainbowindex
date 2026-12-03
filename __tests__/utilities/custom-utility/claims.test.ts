/**
 * What a custom utility claims, for `ri()` and for the diagnostics: the name it
 * takes from a built-in (RI-1032), the properties it claims, and what `ri()`
 * merges on those claims.
 *
 * The claim is read from the theme snapshot (engine/theme-snapshot.ts), apart
 * from the resolution that emits the rule, so every claim here is held to the
 * one rule: a class claims exactly the properties its rule sets at the root.
 * A class the body applies claims what that class claims, which for a built-in
 * with a claim override is less than it sets: engine/theme-snapshot.test.ts.
 * A fork is invisible elsewhere — `ri()` drops a class over a property the
 * emitted rule does not set, and nothing downstream can correct it.
 */

import { describe, expect, it } from "vitest";
import { createThemeSnapshot } from "../../../src/engine/theme-snapshot.js";
import { NAMES_WITH_NO_NEGATIVE } from "../../../src/merge/claim-tables.js";
import { withCode } from "../../helpers/diagnostics.js";
import { claimsFor, riFor } from "../../helpers/merge.js";
import { resolveClass } from "../../helpers/resolve.js";
import { compileStylesheet } from "../../helpers/stylesheet.js";
import { readTheme, themeOf } from "../../helpers/theme.js";
import { SHEETS, sheetTheme } from "./sheets.js";

/**
 * What `cls` claims for `ri()` under the theme `css` declares, once it is held
 * to the properties the engine emits for it at the root.
 */
function claimOf(css: string, cls: string): readonly string[] {
	const theme = sheetTheme(css);
	const claim = claimsFor(theme)(cls);
	expect(new Set(claim), `${cls} claims the properties it emits`).toEqual(
		new Set(resolveClass(cls, theme).order),
	);
	return claim;
}

describe("a custom utility that shadows a built-in (RI-1032)", () => {
	// Each entry is the start of one RI-1032 message, in the order they are
	// reported. A project owns the name it declares, statics included: the
	// diagnostic says so, and the utility wins the name.
	it.each([
		["@utility flex { gap: 4px; }", ['@utility "flex" shadows the built-in "flex" utility']],
		["@utility { flex { gap: 4px; } }", ['@utility "flex" shadows the built-in "flex" utility']],
		// A static over a functional built-in value: `m-2` emits a colour and no margin.
		["@utility m-2 { color: red; }", ['@utility "m-2" shadows the built-in "m-2" utility']],
		// A static over a static only the parser knows.
		[
			"@utility w-full { width: 100cqw; }",
			['@utility "w-full" shadows the built-in "w-full" utility'],
		],
		// A sign written into the name is part of it: `-mt-4` had a built-in.
		["@utility -mt-4 { color: red; }", ['@utility "-mt-4" shadows the built-in "-mt-4" utility']],
		["@utility -zork { color: red; }", []],
		// A body that declares nothing at the root replaces nothing: the built-in stands.
		["@utility block { &::before { content: 'x'; } }", []],
		["@utility p-4 { &:hover { padding: 2rem; } }", []],
		// A prefix-family name: custom and built-in coexist.
		["@utility min-h { min-height: 50vh; }", []],
		["@utility card { background: red; }", []],
		// `p-zzz` is no class the built-ins answer, so there is nothing to shadow —
		// which is why the check asks the resolver rather than a prefix table.
		["@utility p-zzz { color: red; }", []],
		[
			"@utility flex { gap: 2px; }\n@utility card { color: red; }",
			['@utility "flex" shadows the built-in "flex" utility'],
		],
		[
			"@utility flex { gap: 2px; }\n@utility flex { gap: 4px; }",
			['@utility "flex" shadows the built-in "flex" utility'],
		],
		// A functional root takes over the family's values (`flex-2`, `flex-foo`),
		// not its exact statics, which is why the message names the family.
		[
			SHEETS.flexFamily,
			['@utility "flex-*" shadows the built-in "flex-*" family: every "flex-<value>" class'],
		],
		[
			"@utility p-* { color: red; }\n@utility p-* { color: blue; }\n@utility flex { gap: 1rem; }",
			[
				'@utility "p-*" shadows the built-in "p-*" family',
				'@utility "flex" shadows the built-in "flex" utility',
			],
		],
		["@utility glow-* { box-shadow: 0 0 var(--value) red; }", []],
		// Redeclaring a family in its own terms: every probe value emits what it did.
		["@utility tab-* { tab-size: var(--value); }", []],
		[SHEETS.nestedOnlyFlexFamily, []],
	])("%s reports %j", (css, shadows) => {
		const read = readTheme(css);
		expect(read.codes).toEqual(shadows.map(() => "RI-1032"));
		expect(withCode(read, "RI-1032")).toEqual(
			shadows.map((start) => expect.stringContaining(start)),
		);
	});

	it.each([
		["@utility flex { gap: 4px; }", "flex", ["flex"], { gap: "4px" }],
		["@utility { flex { gap: 4px; } }", "flex", ["flex"], { gap: "4px" }],
		["@utility m-2 { color: red; }", "m-2", ["m-2"], { color: "red" }],
		["@utility w-full { width: 100cqw; }", "w-full", ["w-full"], { width: "100cqw" }],
		[SHEETS.flexFamily, "flex-foo", ["flex"], { gap: "foo" }],
		// The exact statics of the family are untouched.
		[SHEETS.flexFamily, "flex-row", ["flex"], { "flex-direction": "row" }],
	])("keeps %s, so %s emits its body", (css, cls, names, decls) => {
		const theme = sheetTheme(css);
		expect(theme.customUtilities.map((utility) => utility.name)).toEqual(names);
		expect(resolveClass(cls, theme).decls).toEqual(decls);
	});

	it("is silenced by a pragma on the directive it belongs to, and only that one", async () => {
		// The warning is raised after the directive loop, so it carries its own
		// directive index, or a pragma would land on the wrong at-rule.
		const guarded = await compileStylesheet(
			"/* ri-disable-next-line RI-1032 */\n@utility flex { gap: 1rem; }",
		);
		expect(guarded.codes).toEqual([]);
		const misplaced = await compileStylesheet(
			"/* ri-disable-next-line RI-1032 */\n@utility card { color: red; }\n@utility flex { gap: 1rem; }",
		);
		expect(misplaced.codes).toEqual(["RI-1032"]);
	});
});

describe("a custom utility claims what it emits at the root", () => {
	it.each([
		// A shadowed name claims the custom body, as the engine emits it.
		["@utility flex { gap: 1rem; }", "flex", ["gap"]],
		["@utility p-4 { color: red; }", "p-4", ["color"]],
		["@utility m-2 { color: red; }", "m-2", ["color"]],
		["@utility w-full { width: 100cqw; }", "w-full", ["width"]],
		// A name carrying the sign is claimed whole, built-in or not.
		["@utility -mt-4 { color: red; }", "-mt-4", ["color"]],
		["@utility -zork { color: red; }", "-zork", ["color"]],
		["@utility -inset-auto { color: red; }", "-inset-auto", ["color"]],
		// A body with nothing at the root leaves the built-in rule standing, and
		// its claim: `p-4` still sets padding, so it still claims it.
		["@utility block { &::before { content: 'x'; } }", "block", ["display"]],
		["@utility p-4 { &:hover { padding: 2rem; } }", "p-4", ["padding"]],
		[SHEETS.flexFamily, "flex-2", ["gap"]],
		["@utility flex-* { gap: var(--value); &:hover { outline: 0; } }", "flex-2", ["gap"]],
		[SHEETS.nestedOnlyFlexFamily, "flex-2", ["flex"]],
		[SHEETS.nestedOnlyFlexFamily, "flex-9", ["flex"]],
		[
			"@color { red: 0.2 25; }\n@utility text-* { &:hover { opacity: 1; } }",
			"text-red-500",
			["color"],
		],
		["@utility text-* { &:hover { opacity: 1; } }", "text-center", ["text-align"]],
		// A nested-only body the built-ins never answered claims nothing.
		["@utility bg-grain-* { &::before { opacity: 0.5; } }", "bg-grain-4", []],
		[SHEETS.bgNoise, "bg-noise", []],
		// `space-x-4` sets margin on the children, not on the element, so the
		// class claims nothing: deferring would claim the children's margins.
		[SHEETS.nestedOnlySpaceX, "space-x-4", []],
		// The sign decides a nested-only static's claim: `inset-auto` has a
		// built-in rule under the hover block, `-inset-auto` none (`auto` has no
		// negative), so the claim must not follow the sign into a class that
		// emits nothing.
		[SHEETS.nestedOnlyInsetAuto, "inset-auto", ["inset"]],
		[SHEETS.nestedOnlyInsetAuto, "-inset-auto", []],
		// A root-declaring static does emit for `-inset-auto`, so it keeps its claim.
		[SHEETS.rootInsetAuto, "-inset-auto", ["color"]],
		// The gate decides every built-in reading of `-flex`, the nested-only one included.
		["@utility -flex { &:hover { color: red; } }", "-flex", []],
		["@utility flex { gap: 1rem; }", "-flex", []],
		// A functional root never answers a negated class: `-inset-4` is the
		// built-in negative inset.
		[SHEETS.insetFamily, "-inset-4", ["inset"]],
		[SHEETS.insetFamily, "inset-4", ["gap"]],
		// The engine matches the exact static first, so what stands under the
		// hover block is the built-in padding, not the sibling root's colour.
		[SHEETS.pFamilyBesideNestedP4, "p-4", ["padding"]],
		// The longest root answers: `p-4` defers to the built-in padding rather
		// than falling through to `p-fluid-*`.
		[SHEETS.fluidBesideNestedP, "p-4", ["padding"]],
		[SHEETS.fluidBesideNestedP, "p-fluid-4", ["color"]],
		["@utility glow-* { box-shadow: 0 0 var(--value) gold; }", "glow-4", ["box-shadow"]],
	])("under %s, %s claims %j", (css, cls, claim) => {
		expect(claimOf(css, cls)).toEqual(claim);
	});

	it.each([...NAMES_WITH_NO_NEGATIVE])(
		"a nested-only @utility %s claims nothing for its `-` spelling",
		(name) => {
			// Null where the body defers to the built-in, which has no rule under
			// the sign; an empty claim where the built-in writes under a selector of
			// its own (`space-x-reverse`), so the body answers the class and declares
			// nothing at its root. Either way nothing is claimed.
			expect(claimOf(`@utility ${name} { &:hover { color: red; } }`, `-${name}`) ?? []).toEqual([]);
		},
	);

	it("claims a body's root-level properties and applied classes, not its nested ones", () => {
		const snapshot = createThemeSnapshot(
			themeOf(
				"@utility card { color: red; @apply px-8; &:hover { box-shadow: none; @apply py-2; } }",
			),
		);
		expect(snapshot.customStaticProps.card).toEqual({
			kind: "props",
			props: ["color", "padding-inline"],
		});
	});

	it("records each kind of claim in the snapshot's tables, the longest functional root first", () => {
		// The serialized form `ri()` reads in the browser: a name the claim states
		// outright, and one that defers to the built-in rule standing under it.
		const snapshot = createThemeSnapshot(
			sheetTheme(
				[
					"@utility flex { gap: 4px; }",
					SHEETS.nestedOnlyInsetAuto,
					'@utility bg-noise { &::before { content: ""; } }',
					SHEETS.nestedOnlyFlexFamily,
					"@utility p-fluid-* { color: var(--value); }",
					"@utility bg-grain-* { &::before { opacity: 0.5; } }",
				].join("\n"),
			),
		);
		// A deferring root also defers its family's statics (`flex-row`, …); the
		// three named here are the statics the stylesheet declares.
		expect(snapshot.customStaticProps).toMatchObject({
			flex: { kind: "props", props: ["gap"] },
			"inset-auto": { kind: "defer" },
			"bg-noise": { kind: "props", props: [] },
		});
		expect(snapshot.customFunctionalProps).toEqual([
			["bg-grain", { kind: "props", props: [] }],
			["p-fluid", { kind: "props", props: ["color"] }],
			["flex", { kind: "defer" }],
		]);
	});
});

describe("ri() merges custom utilities on those claims", () => {
	const DIRECTIVES =
		"@utility glow-* { box-shadow: 0 0 var(--value) gold; }\n@utility card { padding: 1rem; }";

	it.each([
		["@utility flex { gap: 4px; }", "flex gap-2", "gap-2"],
		["@utility flex { gap: 4px; }", "flex block", "flex block"],
		["@utility m-2 { color: red; }", "m-2 m-4", "m-2 m-4"],
		["@utility block { &::before { content: 'x'; } }", "block hidden", "hidden"],
		["@utility p-4 { &:hover { padding: 2rem; } }", "p-8 p-4", "p-4"],
		["@utility p-4 { &:hover { padding: 2rem; } }", "p-4 p-8", "p-8"],
		// A custom root owns the family it declares.
		[SHEETS.flexFamily, "gap-4 flex-2", "flex-2"],
		[SHEETS.flexFamily, "flex-2 gap-4", "gap-4"],
		[SHEETS.flexFamily, "gap-4 flex-row", "gap-4 flex-row"],
		[SHEETS.nestedOnlyFlexFamily, "flex-2 flex-3", "flex-3"],
		[SHEETS.nestedOnlyFlexFamily, "flex-row flex-col", "flex-col"],
		[SHEETS.nestedOnlyFlexFamily, "flex-2 gap-4", "flex-2 gap-4"],
		[
			"@utility bg-grain-* { &::before { opacity: 0.5; } }",
			"bg-grain-4 bg-red-500",
			"bg-grain-4 bg-red-500",
		],
		[SHEETS.bgNoise, "bg-brand bg-noise", "bg-brand bg-noise"],
		[SHEETS.nestedOnlySpaceX, "space-x-4 space-x-8", "space-x-4 space-x-8"],
		[SHEETS.nestedOnlyInsetAuto, "inset-4 -inset-auto", "inset-4 -inset-auto"],
		[SHEETS.nestedOnlyInsetAuto, "-inset-auto inset-4", "-inset-auto inset-4"],
		[SHEETS.nestedOnlyInsetAuto, "inset-4 inset-auto", "inset-auto"],
		[SHEETS.rootInsetAuto, "text-red-500 -inset-auto", "-inset-auto"],
		[SHEETS.insetFamily, "gap-4 -inset-4", "gap-4 -inset-4"],
		[SHEETS.insetFamily, "-inset-4 gap-4", "-inset-4 gap-4"],
		[SHEETS.insetFamily, "-inset-4 -inset-8", "-inset-8"],
		[SHEETS.fluidBesideNestedP, "p-4 p-8", "p-8"],
		[SHEETS.fluidBesideNestedP, "p-fluid-4 text-red-500", "text-red-500"],
		// Two suffixes of one functional root conflict; a static beside it does not.
		[DIRECTIVES, "glow-4 glow-8", "glow-8"],
		[DIRECTIVES, "glow-4 card", "glow-4 card"],
	])("under %s, ri(%j) is %j", (css, classes, merged) => {
		expect(riFor(sheetTheme(css))(classes)).toBe(merged);
	});
});
