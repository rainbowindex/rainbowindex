/**
 * `@custom-variant` (migrate/variants.ts): `dark` becomes the theme's dark
 * strategy, `@color dark`, and every other one a `@custom` variant — but for
 * one a built-in already answers, which a `@custom` cannot take over.
 */

import { describe, expect, test } from "vitest";
import { detectTailwind } from "../../src/migrate/detect.js";
import { buildReport } from "../../src/migrate/report.js";
import type { ManualStepKind } from "../../src/migrate/steps.js";
import type { MigrationResult } from "../../src/migrate/tailwind.js";
import { compiled, expectMigrated, inspectorFor, migrate, expectStep } from "./helpers.js";
import { ACTIVATE } from "../helpers/test-project.js";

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
 * means the built-in. The translation decides by what the variant says.
 */
interface ShadowRow {
	readonly case: string;
	readonly input: string;
	/** The variant's name. */
	readonly name: string;
	/**
	 * Which of `name` and `custom-<name>` the migrated file declares as `@custom`:
	 * `name` when no built-in answers it after all, `custom-<name>` when it says
	 * something else than the built-in and is renamed — or when that name was the
	 * file's own already — and neither when the built-in says the same.
	 */
	readonly declares: readonly string[];
	/**
	 * The manual step about its declaration, or null when a person has nothing
	 * to do: its kind, and the classes it says to change, since the migration
	 * rewrites no markup.
	 */
	readonly step: { readonly kind: ManualStepKind; readonly says: readonly string[] } | null;
	/** Whether the file says the declaration was dropped because the built-in does the same. */
	readonly note: boolean;
	/** The name its classes now carry it under, and what one of them compiles to. */
	readonly meaning?: { readonly variant: string; readonly emits: string };
}

const SHADOW_ROWS: readonly ShadowRow[] = [
	{
		case: "a built-in's own condition",
		input: "@custom-variant pointer-fine (@media (pointer: fine));",
		name: "pointer-fine",
		declares: [],
		step: null,
		note: true,
		meaning: { variant: "pointer-fine", emits: "@media (pointer: fine)" },
	},
	{
		case: "a built-in's own selector, in the block form",
		input: "@custom-variant hover {\n\t&:hover {\n\t\t@slot;\n\t}\n}",
		name: "hover",
		declares: [],
		step: null,
		note: true,
		meaning: { variant: "hover", emits: ":hover" },
	},
	{
		case: "a condition the built-in does not test",
		input: "@custom-variant pointer-fine (@media (any-pointer: fine));",
		name: "pointer-fine",
		declares: ["custom-pointer-fine"],
		step: { kind: "variant/built-in-renamed", says: ["`pointer-fine:`", "`custom-pointer-fine:`"] },
		note: false,
		meaning: { variant: "custom-pointer-fine", emits: "@media (any-pointer: fine)" },
	},
	{
		case: "Tailwind's hover, which tests hover support as well",
		input:
			"@custom-variant hover {\n\t@media (hover: hover) {\n\t\t&:hover {\n\t\t\t@slot;\n\t\t}\n\t}\n}",
		name: "hover",
		declares: ["custom-hover"],
		step: { kind: "variant/built-in-renamed", says: ["`hover:`", "`custom-hover:`"] },
		note: false,
		meaning: { variant: "custom-hover", emits: "@media (hover: hover)" },
	},
	{
		case: "a data-* name, which the attribute family answers",
		input: '@custom-variant data-open (&[data-state="open"]);',
		name: "data-open",
		declares: ["custom-data-open"],
		step: { kind: "variant/built-in-renamed", says: ["`data-open:`", "`custom-data-open:`"] },
		note: false,
		meaning: { variant: "custom-data-open", emits: '[data-state="open"]' },
	},
	{
		case: "a data-* name that tests its own attribute",
		input: "@custom-variant data-open (&[data-open]);",
		name: "data-open",
		declares: [],
		step: null,
		note: true,
		meaning: { variant: "data-open", emits: "[data-open]" },
	},
	{
		case: "a breakpoint the migrated theme declares",
		input:
			"@theme { --breakpoint-tablet: 40rem; }\n@custom-variant tablet (@media (hover: hover));",
		name: "tablet",
		declares: ["custom-tablet"],
		step: { kind: "variant/built-in-renamed", says: ["`tablet:`", "`custom-tablet:`"] },
		note: false,
		meaning: { variant: "custom-tablet", emits: "@media (hover: hover)" },
	},
	{
		case: "a breakpoint, tested at its own length",
		input:
			"@theme { --breakpoint-tablet: 40rem; }\n@custom-variant tablet (@media (min-width: 40rem));",
		name: "tablet",
		declares: [],
		step: null,
		note: true,
		meaning: { variant: "tablet", emits: "@media (min-width: 40rem)" },
	},
	{
		case: "a breakpoint of the preset, tested at the preset's own length",
		input: "@custom-variant md (@media (min-width: 48rem));",
		name: "md",
		declares: [],
		step: null,
		note: true,
		meaning: { variant: "md", emits: "@media (min-width: 48rem)" },
	},
	{
		case: "a breakpoint of the preset, tested at another length",
		input: "@custom-variant md (@media (min-width: 50rem));",
		name: "md",
		declares: ["custom-md"],
		step: { kind: "variant/built-in-renamed", says: ["`md:`", "`custom-md:`"] },
		note: false,
		meaning: { variant: "custom-md", emits: "@media (min-width: 50rem)" },
	},
	{
		case: "a breakpoint of the preset the file redeclares, at the length the file gives",
		input: "@theme { --breakpoint-md: 50rem; }\n@custom-variant md (@media (min-width: 50rem));",
		name: "md",
		declares: [],
		step: null,
		note: true,
		meaning: { variant: "md", emits: "@media (min-width: 50rem)" },
	},
	{
		case: "a preset breakpoint the file removes, which is no built-in any more",
		input: "@theme { --breakpoint-md: initial; }\n@custom-variant md (@media (hover: hover));",
		name: "md",
		declares: ["md"],
		step: null,
		note: false,
		meaning: { variant: "md", emits: "@media (hover: hover)" },
	},
	{
		case: "a name the built-in group- answers, once its inner variant is the file's own",
		input: "@custom-variant stylus (&:hover);\n@custom-variant group-stylus (&:focus);",
		name: "group-stylus",
		declares: ["custom-group-stylus"],
		step: { kind: "variant/built-in-renamed", says: ["`group-stylus:`", "`custom-group-stylus:`"] },
		note: false,
		meaning: { variant: "custom-group-stylus", emits: ":focus" },
	},
	{
		case: "a variant whose new name the file already declares",
		input:
			"@custom-variant hover (&:hover:not(:disabled));\n@custom-variant custom-hover (&:focus);",
		name: "hover",
		declares: ["custom-hover"],
		step: { kind: "variant/built-in-taken", says: ["`hover:`"] },
		note: false,
	},
];

/** The manual step about `name`'s declaration, if there is one. */
const stepFor = (result: MigrationResult, name: string) =>
	result.manual.find((step) => step.found.startsWith(`@custom-variant ${name} `));

describe("a custom variant named like a built-in", () => {
	test.each(SHADOW_ROWS)("$case", ({ input, name, declares, step, note, meaning }) => {
		const result = migrate(input);
		// Never the declaration RI-1017 skips, which would leave the built-in
		// answering in silence; the preset is read, so a shadow it makes counts.
		expect(
			[name, `custom-${name}`].filter((variant) =>
				new RegExp(`^@custom ${variant}[ {]`, "m").test(result.css),
			),
		).toEqual(declares);
		expectMigrated(result.css, { preset: true });
		const said = stepFor(result, name);
		expect(said?.kind ?? null).toBe(step?.kind ?? null);
		for (const text of step?.says ?? []) expect(said?.action).toContain(text);
		expect(result.css.includes(`\`${name}:\` is built in here`)).toBe(note);
		if (meaning !== undefined) {
			expectMigrated(result.css, { preset: true, resolves: [`${meaning.variant}:flex`] });
			expect(compiled(result.css, [`${meaning.variant}:flex`], { preset: true }).css).toContain(
				meaning.emits,
			);
		}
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
		const { analysis } = inspectorFor(result.css);
		expect(analysis.theme.darkConfig.variant).toEqual({
			kind: "selector",
			selector: "[data-theme=dark]",
		});
		expect(compiled(result.css, ["dark:bg-brand"]).css).toContain(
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
		expectStep(result, "@custom-variant dark", { kind: "variant/dark-shape" });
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
		const input = `${ACTIVATE}@color dark {
	variant: selector([data-theme="dark"]);
	chroma-boost: 0.02;
	hue-shift: -4;
	mode: off;
}
`;
		const result = migrate(input);
		expect(result.css).toContain(
			'@color dark {\n\tvariant: selector([data-theme="dark"]);\n\tchroma-boost: 0.02;\n\thue-shift: -4;\n\tmode: off;\n}',
		);
		expect(result.css.match(/@color dark/g)).toHaveLength(1);
	});
});
