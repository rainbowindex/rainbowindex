/**
 * `@custom-variant` (migrate/variants.ts): `dark` becomes the theme's dark
 * strategy, `@color dark`, and every other one a `@custom` variant — but for
 * one a built-in already answers, which a `@custom` cannot take over.
 */

import { describe, expect, test } from "vitest";
import { detectTailwind } from "../../src/migrate/detect.js";
import { buildReport } from "../../src/migrate/report.js";
import type { ManualStepKind } from "../../src/migrate/steps.js";
import { entry } from "../helpers/fs/test-project.js";
import { occurrences } from "../helpers/kit/text.js";
import { compiled, expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("a custom variant", () => {
	test("a dark custom variant becomes the theme's dark strategy", () => {
		const result = migrate(
			'@import "tailwindcss";\n@custom-variant dark (&:where(.dark, .dark *));',
		);
		expect(result.dark).toEqual({ kind: "selector", selector: ".dark" });
		// Quoted, which is the canonical spelling: Biome cannot parse the bare
		// form, and a migrated file has to be one its owner can still format.
		expect(result.css).toContain('@color dark {\n\tvariant: selector(".dark");\n}');
		// And it is not also carried through as a custom variant, which would
		// fight the built-in `dark:`.
		expect(result.css).not.toContain("@custom dark");
	});

	test("a media-query dark variant is recognised as the default strategy", () => {
		const result = migrate("@custom-variant dark (@media (prefers-color-scheme: dark));");
		expect(result.dark).toEqual({ kind: "media" });
		// `media` is already the default, so no dark block is emitted.
		expect(result.css).not.toContain("@color dark");
	});

	test("any other custom variant becomes @custom", () => {
		// A name no built-in answers. One a built-in does — `pointer-fine`, which
		// this used — resolves whether the `@custom` applies or not, so it proves
		// nothing here; the table below holds those.
		const result = migrate("@custom-variant stylus (@media (pointer: fine));");
		expect(result.css).toContain("@custom stylus (@media (pointer: fine));");
		expectMigrated(result.css, { resolves: ["stylus:flex"] });
	});
});

/**
 * A Tailwind `@custom-variant` may take over a built-in's name — Tailwind's
 * own docs override `hover` that way — where a built-in here is asked first,
 * so a `@custom` of that name never applies ([RI-1017]) and the class silently
 * means the built-in. The translation decides by what the variant says, and
 * the decision is one of four outcomes:
 *
 * - `same`: it says what the built-in says, so its declaration is dropped,
 *   with a note, and its classes mean the built-in.
 * - `renamed`: it says something else, so it is kept as `@custom
 *   custom-<name>`, and a step says which classes to change, since the
 *   migration rewrites no markup.
 * - `kept`: no built-in answers its name after all, so it stays as written.
 * - `taken`: it says something else, and `custom-<name>` is the file's own
 *   already, so it is left out, and a step says to name it.
 */
type Outcome = "same" | "renamed" | "kept" | "taken";

/** What an outcome makes of the variant `name`. */
interface Decided {
	/** Which of `name` and `custom-<name>` the migrated file declares as `@custom`. */
	readonly declares: readonly string[];
	/** The manual step about its declaration, or null: its kind, and the classes its action names. */
	readonly step: { readonly kind: ManualStepKind; readonly says: readonly string[] } | null;
	/** Whether the file says the declaration was dropped because the built-in does the same. */
	readonly note: boolean;
	/** The name its classes carry it under now, or null when it was left out. */
	readonly variant: string | null;
}

const OUTCOMES: Readonly<Record<Outcome, (name: string) => Decided>> = {
	same: (name) => ({ declares: [], step: null, note: true, variant: name }),
	renamed: (name) => ({
		declares: [`custom-${name}`],
		step: { kind: "variant/built-in-renamed", says: [`\`${name}:\``, `\`custom-${name}:\``] },
		note: false,
		variant: `custom-${name}`,
	}),
	kept: (name) => ({ declares: [name], step: null, note: false, variant: name }),
	taken: (name) => ({
		declares: [`custom-${name}`],
		step: { kind: "variant/built-in-taken", says: [`\`${name}:\``] },
		note: false,
		variant: null,
	}),
};

/** A case: the file, the variant's name, its outcome, and what a class of it compiles to, when it has one. */
type ShadowRow = [what: string, input: string, name: string, outcome: Outcome, emits?: string];

const SHADOW_ROWS: readonly ShadowRow[] = [
	[
		"a built-in's own condition",
		"@custom-variant pointer-fine (@media (pointer: fine));",
		"pointer-fine",
		"same",
		"@media (pointer: fine)",
	],
	[
		"a built-in's own selector, in the block form",
		"@custom-variant hover {\n\t&:hover {\n\t\t@slot;\n\t}\n}",
		"hover",
		"same",
		":hover",
	],
	[
		"a condition the built-in does not test",
		"@custom-variant pointer-fine (@media (any-pointer: fine));",
		"pointer-fine",
		"renamed",
		"@media (any-pointer: fine)",
	],
	[
		"Tailwind's hover, which tests hover support as well",
		"@custom-variant hover {\n\t@media (hover: hover) {\n\t\t&:hover {\n\t\t\t@slot;\n\t\t}\n\t}\n}",
		"hover",
		"renamed",
		"@media (hover: hover)",
	],
	[
		"a data-* name, which the attribute family answers",
		'@custom-variant data-open (&[data-state="open"]);',
		"data-open",
		"renamed",
		'[data-state="open"]',
	],
	[
		"a data-* name that tests its own attribute",
		"@custom-variant data-open (&[data-open]);",
		"data-open",
		"same",
		"[data-open]",
	],
	[
		"a breakpoint the migrated theme declares",
		"@theme { --breakpoint-tablet: 40rem; }\n@custom-variant tablet (@media (hover: hover));",
		"tablet",
		"renamed",
		"@media (hover: hover)",
	],
	[
		"a breakpoint, tested at its own length",
		"@theme { --breakpoint-tablet: 40rem; }\n@custom-variant tablet (@media (min-width: 40rem));",
		"tablet",
		"same",
		"@media (min-width: 40rem)",
	],
	[
		"a breakpoint of the preset, tested at the preset's own length",
		"@custom-variant md (@media (min-width: 48rem));",
		"md",
		"same",
		"@media (min-width: 48rem)",
	],
	[
		"a breakpoint of the preset, tested at another length",
		"@custom-variant md (@media (min-width: 50rem));",
		"md",
		"renamed",
		"@media (min-width: 50rem)",
	],
	[
		"a breakpoint of the preset the file redeclares, at the length the file gives",
		"@theme { --breakpoint-md: 50rem; }\n@custom-variant md (@media (min-width: 50rem));",
		"md",
		"same",
		"@media (min-width: 50rem)",
	],
	[
		"a preset breakpoint the file removes, which is no built-in any more",
		"@theme { --breakpoint-md: initial; }\n@custom-variant md (@media (hover: hover));",
		"md",
		"kept",
		"@media (hover: hover)",
	],
	[
		"a name the built-in group- answers, once its inner variant is the file's own",
		"@custom-variant stylus (&:hover);\n@custom-variant group-stylus (&:focus);",
		"group-stylus",
		"renamed",
		":focus",
	],
	[
		"a variant whose new name the file already declares",
		"@custom-variant hover (&:hover:not(:disabled));\n@custom-variant custom-hover (&:focus);",
		"hover",
		"taken",
	],
];

describe("a custom variant named like a built-in", () => {
	test.each(SHADOW_ROWS)("%s", (_what, input, name, outcome, emits) => {
		const { declares, step, note, variant } = OUTCOMES[outcome](name);
		const result = migrate(input);
		// Never the declaration RI-1017 skips, which would leave the built-in
		// answering in silence; the preset is read, so a shadow it makes counts.
		expect(
			[name, `custom-${name}`].filter((declared) =>
				new RegExp(`^@custom ${declared}[ {]`, "m").test(result.css),
			),
		).toEqual(declares);
		expectSteps(
			result,
			step === null
				? []
				: [{ found: `@custom-variant ${name} `, kind: step.kind, action: step.says }],
		);
		expect(result.css.includes(`\`${name}:\` is built in here`)).toBe(note);
		const classes = variant === null ? [] : [`${variant}:flex`];
		const migrated = expectMigrated(result.css, { preset: true, resolves: classes });
		if (variant !== null) expect(compiled(migrated, classes).css).toContain(emits);
	});

	test("a renamed variant keeps the comments written above it", () => {
		const result = migrate(
			'@import "tailwindcss";\n/* Touch screens have no hover. */\n@custom-variant hover (@media (hover: hover));',
		);
		expect(result.css).toContain(
			"/* Touch screens have no hover. */\n@custom custom-hover (@media (hover: hover));",
		);
		expect(result.translated).toContainEqual({ directive: "@custom", entries: 1 });
	});
});

describe("dark variant", () => {
	test("the selector a dark variant used is the one the theme follows", () => {
		const result = migrate(
			'@import "tailwindcss";\n@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));\n@theme { --color-brand: oklch(0.6 0.2 250); }',
		);
		expect(result.dark).toEqual({ kind: "selector", selector: "[data-theme=dark]" });
		expect(result.css).toContain('variant: selector("[data-theme=dark]");');
		expect(result.css).not.toContain(".dark");
		const migrated = expectMigrated(result.css);
		expect(migrated.analysis.theme.darkConfig.variant).toEqual({
			kind: "selector",
			selector: "[data-theme=dark]",
		});
		expect(compiled(migrated, ["dark:bg-brand"]).css).toContain(
			":where([data-theme=dark], [data-theme=dark] *) .dark\\:bg-brand",
		);
	});

	test("shadcn's descendant-only form keeps its selector", () => {
		const result = migrate("@custom-variant dark (&:is(.dark *));");
		expect(result.dark).toEqual({ kind: "selector", selector: ".dark" });
		expect(result.css).toContain('variant: selector(".dark");');
	});

	test("the block forms are read by what their body says", () => {
		const media = migrate(
			"@custom-variant dark {\n\t@media (prefers-color-scheme: dark) {\n\t\t@slot;\n\t}\n}",
		);
		expect(media.dark).toEqual({ kind: "media" });
		expect(media.css).not.toContain("@color dark");

		const selector = migrate(
			"@custom-variant dark {\n\t&:where(.night, .night *) {\n\t\t@slot;\n\t}\n}",
		);
		expect(selector.dark).toEqual({ kind: "selector", selector: ".night" });
		expect(selector.css).toContain('variant: selector(".night");');
	});

	test("a dark variant @color dark cannot express is reported, not turned into .dark", () => {
		const result = migrate("@custom-variant dark (&:where(.dark, .dark *, [data-mode=dark]));");
		expect(result.dark).toBeNull();
		expect(result.css).not.toContain("@color dark");
		expect(result.css).not.toContain("@custom dark");
		expectSteps(result, [{ found: "@custom-variant dark", kind: "variant/dark-shape" }]);
	});

	test.each([
		[".dark", 'selector(".dark");'],
		['[data-theme="dark"]', "selector('[data-theme=\"dark\"]');"],
	])("the report states the setting %s became, as the file writes it", (selector, written) => {
		const result = migrate(`@custom-variant dark (&:where(${selector}, ${selector} *));`);
		expect(result.css).toContain(`variant: ${written}`);
		const report = buildReport({
			entry: "src/app.css",
			detection: detectTailwind({ css: "@theme {}" }),
			result,
			check: { presetResolved: true, rejected: new Map(), scanned: 0, files: 0 },
		});
		expect(report).toContain(`@color dark { variant: ${written} }`);
	});

	test("an existing @color dark block is carried through with every setting", () => {
		// Re-emitted from one selector-or-media flag, a re-run would drop `mode`,
		// `chroma-boost` and `hue-shift`.
		const input = entry(`@color dark {
	variant: selector([data-theme="dark"]);
	chroma-boost: 0.02;
	hue-shift: -4;
	mode: off;
}
`);
		const result = migrate(input);
		expect(result.css).toContain(
			'@color dark {\n\tvariant: selector([data-theme="dark"]);\n\tchroma-boost: 0.02;\n\thue-shift: -4;\n\tmode: off;\n}',
		);
		expect(occurrences(result.css, "@color dark")).toBe(1);
	});
});
