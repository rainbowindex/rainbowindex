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
 *
 * For one sheet the shadow report, the claim and the merge are one fact seen
 * three ways, so the suite is one table keyed by sheet, and each question reads
 * its own column of it: an edited sheet reaches every question at once.
 */

import { describe, expect, it } from "vitest";
import { createThemeSnapshot } from "../../../src/engine/theme-snapshot.js";
import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { withCode } from "../../helpers/kit/diagnostics.js";
import { claimsFor, riFor } from "../../helpers/engine/merge.js";
import type { Emitted } from "../../helpers/engine/resolve.js";
import { resolveClass } from "../../helpers/engine/resolve.js";
import { rows } from "../../helpers/kit/rows.js";
import { emitted } from "../../helpers/engine/emits.js";
import { compileStylesheet } from "../../helpers/engine/stylesheet.js";
import { readTheme, themeOf } from "../../helpers/engine/theme.js";
import { SHEETS, sheetTheme } from "./sheets.js";

/** What one sheet is asked: a column per question, left out where the sheet is not asked it. */
interface Case {
	/** The start of each RI-1032 message reading the sheet reports, in the order reported. */
	readonly shadows?: readonly string[];
	/** The custom utilities the sheet keeps, by name, and what a class emits under it (null: nothing answers it). */
	readonly keeps?: {
		readonly names: readonly string[];
		readonly emits: Readonly<Record<string, readonly Emitted[] | null>>;
	};
	/** What each class claims for `ri()`: the properties its rule sets at the root. */
	readonly claims?: Readonly<Record<string, readonly string[]>>;
	/** What `ri()` keeps of each class list. */
	readonly merges?: Readonly<Record<string, string>>;
}

const FLEX = '@utility "flex" shadows the built-in "flex" utility';

/** Every sheet the suite asks, once each, by its CSS. */
const CASES: Readonly<Record<string, Case>> = {
	// A project owns the name it declares, statics included: the diagnostic says
	// so, the utility wins the name, and the class claims the body.
	"@utility flex { gap: 4px; }": {
		shadows: [FLEX],
		// The sign gate decides every built-in reading of `-flex`.
		keeps: { names: ["flex"], emits: { flex: [["gap", "4px"]], "-flex": null } },
		claims: { flex: ["gap"], "-flex": [] },
		merges: { "flex gap-2": "gap-2", "flex block": "flex block" },
	},
	"@utility { flex { gap: 4px; } }": {
		shadows: [FLEX],
		keeps: { names: ["flex"], emits: { flex: [["gap", "4px"]] } },
	},
	"@utility flex { gap: 2px; }\n@utility card { color: red; }": { shadows: [FLEX] },
	"@utility flex { gap: 2px; }\n@utility flex { gap: 4px; }": { shadows: [FLEX] },
	// A static over a functional built-in value: `m-2` emits a colour and no margin.
	"@utility m-2 { color: red; }": {
		shadows: ['@utility "m-2" shadows the built-in "m-2" utility'],
		keeps: { names: ["m-2"], emits: { "m-2": [["color", "red"]] } },
		claims: { "m-2": ["color"] },
		merges: { "m-2 m-4": "m-2 m-4" },
	},
	"@utility p-4 { color: red; }": { claims: { "p-4": ["color"] } },
	// A static over a static only the parser knows.
	"@utility w-full { width: 100cqw; }": {
		shadows: ['@utility "w-full" shadows the built-in "w-full" utility'],
		keeps: { names: ["w-full"], emits: { "w-full": [["width", "100cqw"]] } },
		claims: { "w-full": ["width"] },
	},
	// A sign written into the name is part of it, and is claimed whole, built-in
	// or not: `-mt-4` had a built-in.
	"@utility -mt-4 { color: red; }": {
		shadows: ['@utility "-mt-4" shadows the built-in "-mt-4" utility'],
		claims: { "-mt-4": ["color"] },
	},
	"@utility -zork { color: red; }": { shadows: [], claims: { "-zork": ["color"] } },
	"@utility -inset-auto { color: red; }": { claims: { "-inset-auto": ["color"] } },
	// The gate decides every built-in reading of `-flex`, the nested-only one included.
	"@utility -flex { &:hover { color: red; } }": {
		keeps: { names: ["-flex"], emits: { "-flex": [] } },
		claims: { "-flex": [] },
	},
	// A body that declares nothing at the root replaces nothing: the built-in
	// rule stands, and so does its claim.
	[SHEETS.nestedOnlyBlock]: {
		shadows: [],
		claims: { block: ["display"] },
		merges: { "block hidden": "hidden" },
	},
	[SHEETS.nestedOnlyP4]: {
		shadows: [],
		claims: { "p-4": ["padding"] },
		merges: { "p-8 p-4": "p-4", "p-4 p-8": "p-8" },
	},
	// A prefix-family name: custom and built-in coexist.
	"@utility min-h { min-height: 50vh; }": { shadows: [] },
	"@utility card { background: red; }": { shadows: [] },
	// `p-zzz` is no class the built-ins answer, so there is nothing to shadow —
	// which is why the check asks the resolver rather than a prefix table.
	"@utility p-zzz { color: red; }": { shadows: [] },
	// A functional root takes over the family's values (`flex-2`, `flex-foo`),
	// not its exact statics, which is why the message names the family. A
	// custom root owns the family it declares.
	[SHEETS.flexFamily]: {
		shadows: ['@utility "flex-*" shadows the built-in "flex-*" family: every "flex-<value>" class'],
		keeps: {
			names: ["flex"],
			emits: { "flex-foo": [["gap", "foo"]], "flex-row": [["flex-direction", "row"]] },
		},
		claims: { "flex-2": ["gap"] },
		merges: {
			"gap-4 flex-2": "flex-2",
			"flex-2 gap-4": "gap-4",
			"gap-4 flex-row": "gap-4 flex-row",
		},
	},
	"@utility flex-* { gap: var(--value); &:hover { outline: 0; } }": {
		claims: { "flex-2": ["gap"] },
	},
	"@utility p-* { color: red; }\n@utility p-* { color: blue; }\n@utility flex { gap: 1rem; }": {
		shadows: ['@utility "p-*" shadows the built-in "p-*" family', FLEX],
	},
	"@utility glow-* { box-shadow: 0 0 var(--value) red; }": { shadows: [] },
	// Redeclaring a family in its own terms: every probe value emits what it did.
	"@utility tab-* { tab-size: var(--value); }": { shadows: [] },
	// A family body with nothing at the root defers to the built-in family.
	[SHEETS.nestedOnlyFlexFamily]: {
		shadows: [],
		claims: { "flex-2": ["flex"], "flex-9": ["flex"] },
		merges: {
			"flex-2 flex-3": "flex-3",
			"flex-row flex-col": "flex-col",
			"flex-2 gap-4": "flex-2 gap-4",
		},
	},
	"@color { red: 0.2 25; }\n@utility text-* { &:hover { opacity: 1; } }": {
		claims: { "text-red-500": ["color"] },
	},
	"@utility text-* { &:hover { opacity: 1; } }": { claims: { "text-center": ["text-align"] } },
	// A nested-only body the built-ins never answered claims nothing.
	"@utility bg-grain-* { &::before { opacity: 0.5; } }": {
		claims: { "bg-grain-4": [] },
		merges: { "bg-grain-4 bg-red-500": "bg-grain-4 bg-red-500" },
	},
	[SHEETS.bgNoise]: {
		claims: { "bg-noise": [] },
		merges: { "bg-brand bg-noise": "bg-brand bg-noise" },
	},
	// `space-x-4` sets margin on the children, not on the element, so the class
	// claims nothing: deferring would claim the children's margins.
	[SHEETS.nestedOnlySpaceX]: {
		claims: { "space-x-4": [] },
		merges: { "space-x-4 space-x-8": "space-x-4 space-x-8" },
	},
	// The sign decides a nested-only static's claim: `inset-auto` has a built-in
	// rule under the hover block, `-inset-auto` none (`auto` has no negative), so
	// the claim must not follow the sign into a class that emits nothing.
	[SHEETS.nestedOnlyInsetAuto]: {
		claims: { "inset-auto": ["inset"], "-inset-auto": [] },
		merges: {
			"inset-4 -inset-auto": "inset-4 -inset-auto",
			"-inset-auto inset-4": "-inset-auto inset-4",
			"inset-4 inset-auto": "inset-auto",
		},
	},
	// A root-declaring static does emit for `-inset-auto`, so it keeps its claim.
	[SHEETS.rootInsetAuto]: {
		claims: { "-inset-auto": ["color"] },
		merges: { "text-red-500 -inset-auto": "-inset-auto" },
	},
	// A functional root never answers a negated class: `-inset-4` is the
	// built-in negative inset.
	[SHEETS.insetFamily]: {
		claims: { "-inset-4": ["inset"], "inset-4": ["gap"] },
		merges: {
			"gap-4 -inset-4": "gap-4 -inset-4",
			"-inset-4 gap-4": "-inset-4 gap-4",
			"-inset-4 -inset-8": "-inset-8",
		},
	},
	// The engine matches the exact static first, so what stands under the hover
	// block is the built-in padding, not the sibling root's colour.
	[SHEETS.pFamilyBesideNestedP4]: { claims: { "p-4": ["padding"] } },
	// The longest root answers: `p-4` defers to the built-in padding rather than
	// falling through to `p-fluid-*`.
	"@utility p-fluid-* { color: var(--value); }\n@utility p-* { &:hover { outline: 0; } }": {
		claims: { "p-4": ["padding"], "p-fluid-4": ["color"] },
		merges: { "p-4 p-8": "p-8", "p-fluid-4 text-red-500": "text-red-500" },
	},
	"@utility glow-* { box-shadow: 0 0 var(--value) gold; }": {
		claims: { "glow-4": ["box-shadow"] },
	},
	// Two suffixes of one functional root conflict; a static beside it does not.
	"@utility glow-* { box-shadow: 0 0 var(--value) gold; }\n@utility card { padding: 1rem; }": {
		merges: { "glow-4 glow-8": "glow-8", "glow-4 card": "glow-4 card" },
	},
};

/** The sheets asked `question`, each with its column. */
function asked<K extends keyof Case>(question: K): [css: string, answer: NonNullable<Case[K]>][] {
	return Object.entries(CASES).flatMap(([css, answers]) => {
		const answer = answers[question];
		return answer === undefined ? [] : [[css, answer as NonNullable<Case[K]>]];
	});
}

/** What `cls` claims for `ri()` under `theme`, once it is held to what the engine emits for it at the root. */
function claimOf(theme: ResolvedTheme, cls: string): readonly string[] {
	const claim = claimsFor(theme)(cls) ?? [];
	expect(new Set(claim), `${cls} claims the properties it emits`).toEqual(
		new Set(resolveClass(cls, theme).order),
	);
	return claim;
}

/** `answers`' keys, each with what `read` answers for it. */
const answering = <T>(answers: Readonly<Record<string, unknown>>, read: (key: string) => T) =>
	Object.fromEntries(Object.keys(answers).map((key) => [key, read(key)]));

describe("a custom utility that shadows a built-in (RI-1032)", () => {
	rows(asked("shadows"), (css, shadows) => {
		const read = readTheme(css);
		expect(read.codes).toEqual(shadows.map(() => "RI-1032"));
		expect(withCode(read, "RI-1032")).toEqual(
			shadows.map((start) => expect.stringContaining(start)),
		);
	});

	describe("wins the name, and its class emits the body", () => {
		rows(asked("keeps"), (css, { names, emits }) => {
			const theme = sheetTheme(css);
			expect(theme.customUtilities.map((utility) => utility.name)).toEqual(names);
			expect(answering(emits, (cls) => emitted(cls, theme))).toEqual(emits);
		});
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
	rows(asked("claims"), (css, claims) => {
		const theme = sheetTheme(css);
		expect(answering(claims, (cls) => claimOf(theme, cls))).toEqual(claims);
	});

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
	rows(asked("merges"), (css, merges) => {
		const ri = riFor(sheetTheme(css));
		expect(answering(merges, (classes) => ri(classes))).toEqual(merges);
	});
});
