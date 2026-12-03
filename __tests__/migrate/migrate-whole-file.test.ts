/**
 * The migration over a whole entry: the at-rules with no counterpart, the
 * summary it reports, a realistic entry, and Tailwind's own default theme.
 *
 * The other half of a migrator's bar is honesty about what it cannot do. One
 * that silently drops a plugin is worse than one that stops and says so, so
 * every unsupported construct has a case that it reaches the manual list.
 */

import { describe, expect, test } from "vitest";
import { installedTailwindTheme } from "../../scripts/lib/tailwind-install.mjs";
import { codesOf } from "../helpers/diagnostics.js";
import { PRESET } from "../helpers/preset.js";
import type { MigrationResult } from "../../src/migrate/tailwind.js";
import { expectActionable, expectMigrated, expectStep, migrate } from "./helpers.js";

describe("at-rules with no counterpart", () => {
	test("@plugin and @config are reported as manual", () => {
		const result = migrate(`@plugin "@tailwindcss/typography";
@config "./tailwind.config.js";`);
		expect(result.manual).toHaveLength(2);
		expectStep(result, "@plugin", { kind: "at-rule/plugin" });
		expectStep(result, "@config", { kind: "at-rule/config" });
		// And neither survives into the output, where it would break the build.
		expect(result.css).not.toContain("@plugin");
		expect(result.css).not.toContain("@config");
	});

	test("`@theme inline` is flagged, because the emitted values differ", () => {
		const result = migrate("@theme inline { --color-brand: red; }");
		expectStep(result, "@theme inline", { kind: "theme/inline" });
		// The tokens still translate.
		expect(result.css).toContain("brand: red;");
	});

	test("the project's own rules survive, in source order", () => {
		const result = migrate(`@import "tailwindcss";
@theme { --color-brand: red; }
.a { color: var(--color-brand); }
.b { color: blue; }`);
		expect(result.css.indexOf(".a")).toBeLessThan(result.css.indexOf(".b"));
		expect(result.css).toContain("color: var(--color-brand)");
	});
});

describe("the summary", () => {
	test("lists directives only, under their own names", () => {
		const result = migrate(`@custom-variant stylus (@media (pointer: fine));
@theme { --color-brand: oklch(0.6 0.2 250); --my-own-thing: 4px; }`);
		expect(result.translated).toEqual([
			{ directive: "@color", entries: 1 },
			{ directive: "@custom", entries: 1 },
		]);
	});
});

describe("a realistic entry", () => {
	const INPUT = `@import "tailwindcss";
@plugin "@tailwindcss/forms";
@custom-variant dark (&:where(.dark, .dark *));

@theme {
	--color-brand-500: oklch(0.66 0.21 329);
	--color-brand-700: oklch(0.49 0.15 329);
	--font-display: "Satoshi", sans-serif;
	--text-hero: 3rem;
	--text-hero--line-height: 1.1;
	--radius-card: 0.75rem;
	--breakpoint-tablet: 48rem;
	--drop-shadow-glow: 0 0 8px oklch(0.66 0.21 329);
	--animate-shimmer: shimmer 2s linear infinite;
}

@keyframes shimmer {
	from { background-position: 200% 0; }
	to { background-position: -200% 0; }
}

@utility card { border-radius: var(--radius-card); }

.prose { max-width: 65ch; }
`;

	test("translates every namespace it can and reports the rest", () => {
		const result = migrate(INPUT);
		const directives = result.translated.map((t) => t.directive).sort();
		expect(directives).toEqual([
			"@animate",
			"@breakpoint",
			"@color",
			"@font",
			"@rounded",
			"@text",
			"@utility",
		]);
		// Only the plugin needs a person.
		expect(result.manual.map((m) => m.found.split(":")[0].trim())).toEqual([
			'@plugin "@tailwindcss/forms"',
		]);
	});

	test("the result compiles with no warnings and keeps the classes working", () => {
		expectMigrated(migrate(INPUT).css, {
			resolves: [
				"bg-brand-500",
				"text-brand-700",
				"font-display",
				"text-hero",
				"rounded-card",
				"tablet:flex",
				"animate-shimmer",
				"drop-shadow-glow",
				"card",
				"dark:bg-brand-700",
			],
		});
	});
});

/**
 * The real thing, and the only test here that is not a fixture I wrote.
 *
 * A migrator validated against its author's idea of the input passes for
 * exactly as long as that idea is right. Tailwind ships its default theme as a
 * 510-line stylesheet — the benchmark harness has it installed — and running
 * the migrator over it found three defects no hand-written fixture had: its
 * `@keyframes` live *inside* the `@theme` block, so every keyframe declaration
 * was read as a theme token; its font stacks wrap across lines, so
 * `--font-sans` arrived with no value at all; and `--shadow` / `--radius` /
 * `--blur` with no suffix are the DEFAULT tokens, which fell through to
 * `:root`.
 */
const tailwindTheme = ((): string | null => {
	try {
		// Resolved from bench/'s manifest, as the preset generator resolves it
		// (scripts/lib/tailwind-install.mjs): one install, one version.
		return installedTailwindTheme().source;
	} catch {
		return null;
	}
})();

// The theme comes from bench/'s install of tailwindcss. A checkout without it
// skips the describe below, so CI, which always has it, says when it is gone
// rather than running the suite with these cases quietly off.
test.runIf(process.env.CI !== undefined)("finds Tailwind's own theme through bench/", () => {
	expect(tailwindTheme).not.toBeNull();
});

describe.skipIf(tailwindTheme === null)("Tailwind's own default theme", () => {
	// Migrated once, on first use (twice, with the fixed-point check), for every
	// case below to read.
	let once: MigrationResult | undefined;
	const result = () => {
		once ??= migrate(tailwindTheme as string);
		return once;
	};

	test("every scale Rainbow Index has is filled", () => {
		const byDirective = new Map(result().translated.map((t) => [t.directive, t.entries]));
		// The counts are Tailwind's, so a change upstream moves them; the
		// assertion is that each scale is populated, not that it is this size.
		for (const directive of [
			"@color",
			"@font",
			"@text",
			"@weight",
			"@tracking",
			"@leading",
			"@breakpoint",
			"@rounded",
			"@shadow",
			"@blur",
			"@ease",
			"@animate",
			"@spacing",
		]) {
			expect(byDirective.get(directive) ?? 0, directive).toBeGreaterThan(0);
		}
		expect(byDirective.get("@color")).toBeGreaterThan(200);
	});

	test("the classes a Tailwind project actually writes all resolve", () => {
		// Not clean: it warns the two RI-1124s the case below pins.
		expectMigrated(result().css, {
			clean: false,
			resolves: [
				"bg-red-500",
				"text-blue-700",
				"font-sans",
				"font-serif",
				"font-mono",
				"text-lg",
				"rounded-lg",
				"shadow-md",
				"blur-sm",
				"ease-in",
				"tracking-tight",
				"leading-snug",
				"font-bold",
				"sm:flex",
				"animate-spin",
				"animate-ping",
				"animate-pulse",
				"animate-bounce",
				// The DEFAULT tokens, which Tailwind spells with no suffix.
				"rounded",
				"shadow",
				"blur",
			],
		});
	});

	test("writes the bare tokens under the key a formatter keeps", () => {
		// `DEFAULT:` is folded to `default:` by Biome, Prettier and Oxfmt alike,
		// which unbinds the bare class; `--DEFAULT:` is kept as written.
		const migrated = result();
		expect(migrated.css).toMatch(/\t--DEFAULT: /);
		expect(migrated.css).not.toMatch(/(^|[^-])DEFAULT: /m);
	});

	test("a bare shadow-family token is the family's bare utility, not carried to :root", () => {
		// Tailwind's theme has a bare `--drop-shadow` alongside `--drop-shadow-*`.
		// It is the same family and goes the same way, or it lands in `:root` as a
		// custom property nothing reads.
		const migrated = result();
		expect(migrated.css).toContain("@utility drop-shadow {");
		expect(migrated.manual.some((step) => step.found.startsWith("--drop-shadow"))).toBe(false);
		expect(migrated.css).not.toMatch(/^\t--drop-shadow: /m);
	});

	test("writes each shadow-family size as the utility the preset writes", () => {
		// The preset generator reads the same theme through the same translator,
		// so a size the migration writes is the preset's own block.
		const blocks = (css: string, family: string) =>
			[...css.matchAll(new RegExp(`^@utility ${family}-md \\{\\n[^}]*\\}`, "gm"))].map(
				([block]) => block,
			);
		for (const family of ["drop-shadow", "text-shadow"]) {
			expect(blocks(result().css, family), family).toEqual(blocks(PRESET, family));
		}
		expect(result().css).toContain("@utility inset-shadow-sm {");
	});

	test("nothing from inside a @keyframes block leaks into the theme", () => {
		// The declarations in `@keyframes spin { to { transform: rotate(…) } }`
		// are not tokens, and a reader that walks the body straight through
		// files them as if they were.
		const css = result().css;
		expect(css).not.toMatch(/^\ttransform: /m);
		expect(css).not.toMatch(/^\topacity: /m);
	});

	test("the migrated theme compiles with only the two warnings it should", () => {
		const { analysis } = expectMigrated(result().css, { clean: false });
		// `black` and `white` shadow built-in utilities — a real heads-up
		// (RI-1124) that a Tailwind project inherits, not a migration defect.
		expect(codesOf(analysis)).toEqual(["RI-1124", "RI-1124"]);
	});

	test("every manual step names something with no counterpart, and says what to do", () => {
		const manual = result().manual;
		expect(manual.length).toBeGreaterThan(0);
		expectActionable(result());
		// Nothing that *does* have a counterpart should be in here.
		for (const step of manual) {
			expect(step.found, step.found).not.toMatch(/^--(?:color|breakpoint|radius|ease)-/);
		}
	});
});
