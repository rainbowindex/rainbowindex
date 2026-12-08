/**
 * A Tailwind `@theme`'s tokens, each namespace into the directive that holds
 * it (migrate/theme.ts) — checked through the real compiler, since a
 * translation that emits a stylesheet nobody can build is the failure worth
 * testing for — and the keys with no plain counterpart, each reported with
 * what to do rather than dropped. migrate-theme-clears.test.ts holds the
 * `initial` clears.
 */

import { describe, expect, test } from "vitest";
import { compiled, expectActionable, expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("theme namespaces", () => {
	test("every mapped namespace produces classes that resolve", () => {
		const result = migrate(`@import "tailwindcss";
@theme {
	--color-brand-500: oklch(0.66 0.21 329);
	--breakpoint-tablet: 48rem;
	--radius-card: 0.75rem;
	--shadow-card: 0 1px 2px rgb(0 0 0 / 0.1);
	--blur-soft: 6px;
	--ease-snap: cubic-bezier(0.2, 0, 0, 1);
	--font-weight-chunky: 850;
	--tracking-loose: 0.05em;
	--leading-airy: 2;
	--text-huge: 4rem;
	--spacing: 0.3rem;
}`);
		expectMigrated(result.css, {
			resolves: [
				"bg-brand-500",
				"tablet:flex",
				"rounded-card",
				"shadow-card",
				"blur-soft",
				"ease-snap",
				"font-chunky",
				"tracking-loose",
				"leading-airy",
				"text-huge",
			],
		});
	});

	test("the migrated stylesheet has no diagnostics of its own", () => {
		const result = migrate(`@import "tailwindcss";
@theme { --color-brand-500: oklch(0.66 0.21 329); --radius-card: 0.75rem; }`);
		expectMigrated(result.css);
	});

	test("longest prefix wins: a weight is not a font", () => {
		const result = migrate(
			"@theme { --font-display: Satoshi, sans-serif; --font-weight-chunky: 850; }",
		);
		expectMigrated(result.css, { resolves: ["font-display", "font-chunky"] });
		// And neither leaked into the other's directive.
		expect(result.css).toMatch(/@weight \{[^}]*chunky/);
		expect(result.css).toMatch(/@font \{[^}]*display/);
	});

	test("a text size and its line height become one entry", () => {
		const result = migrate("@theme { --text-lg: 1.125rem; --text-lg--line-height: 1.75rem; }");
		expect(result.css).toContain("lg: 1.125rem, 1.75rem;");
		expectMigrated(result.css, { resolves: ["text-lg"] });
	});

	test("`--spacing` becomes the spacing base", () => {
		const result = migrate("@theme { --spacing: 0.3rem; }");
		expect(result.css).toContain("@spacing {\n\tbase: 0.3rem;\n}");
	});

	test("an animation is joined to its keyframes", () => {
		const result = migrate(`@theme { --animate-shimmer: shimmer 2s linear infinite; }
@keyframes shimmer { from { opacity: 0; } to { opacity: 1; } }`);
		expect(result.css).toContain("animation: shimmer 2s linear infinite;");
		expect(result.css).toContain("@keyframes shimmer {");
		expect(result.css).toContain("opacity: 0");
		expectMigrated(result.css, { resolves: ["animate-shimmer"] });
	});

	test("an animation with no keyframes is reported, not emitted broken", () => {
		const result = migrate("@theme { --animate-ghost: ghost 1s linear; }");
		expect(result.css).not.toContain("@animate");
		expectSteps(result, [{ found: "--animate-ghost", kind: "animate/no-keyframes" }]);
	});

	test("a namespace with no counterpart is reported with what to do", () => {
		const result = migrate(`@theme {
	--max-width-prose: 65ch;
	--perspective-near: 300px;
	--aspect-golden: 1.618;
	--container-prose: 40rem;
}`);
		expectSteps(result, [
			{ found: "--max-width-prose", kind: "namespace/max-width" },
			{ found: "--perspective-near", kind: "namespace/perspective" },
			{ found: "--aspect-golden", kind: "namespace/aspect" },
			{ found: "--container-prose", kind: "namespace/container" },
		]);
		expectActionable(result);
	});

	test("an unnamespaced custom property is carried into :root, not dropped", () => {
		const result = migrate("@theme { --my-own-thing: 4px; }");
		expect(result.css).toContain(":root {\n\t--my-own-thing: 4px;\n}");
	});
});

describe("theme keys with no plain counterpart", () => {
	test("named spacing is reported, and kept in :root where the file's own CSS reads it", () => {
		// No utility reads `--spacing-header` — that is what the manual step is
		// for — but Tailwind emitted it as a real custom property, so a rule in
		// the same entry may. Dropping the declaration made that rule invalid.
		const result = migrate(`@theme { --spacing: 0.25rem; --spacing-header: 4rem; }
.site-header { height: var(--spacing-header); }`);
		expect(result.css).toContain(":root {\n\t--spacing-header: 4rem;\n}");
		expectSteps(result, [
			{ found: "--spacing-header", kind: "namespace/spacing", action: "kept in `:root`" },
		]);
		expect(result.css).toContain("base: 0.25rem;");
		expect(result.css).toContain(".site-header { height: var(--spacing-header); }");
		expectMigrated(result.css);
	});

	test("a duplicate line height is last-wins, not appended twice", () => {
		// Two `@theme` blocks setting the same modifier is a shape Tailwind
		// merges. Appending both gave `lg: 1.125rem, 1.5rem, 2rem`, which
		// compiles to a line height the browser drops.
		const result = migrate(`@import "tailwindcss";
@theme { --text-lg: 1.125rem; --text-lg--line-height: 1.5rem; }
@theme { --text-lg--line-height: 2rem; }`);
		expect(result.css).toContain("lg: 1.125rem, 2rem;");
		expectSteps(result, []);
		expect(compiled(expectMigrated(result.css), ["text-lg"]).css).toContain(
			"--text-lg-leading: 2rem;",
		);
	});

	test("a duplicate modifier with no entry to land on is reported once", () => {
		const result = migrate(`@theme { --text-base--line-height: 1.5rem; }
@theme { --text-base--line-height: 1.75rem; }`);
		expectSteps(result, [
			{
				found: "--text-base--line-height: 1.75rem",
				kind: "modifier/no-entry",
				action: "base: <size>, 1.75rem;",
			},
		]);
	});

	test("a line height whose size is not in the file is reported", () => {
		const result = migrate("@theme { --text-base--line-height: 1.75rem; }");
		expectSteps(result, [
			{
				found: "--text-base--line-height",
				kind: "modifier/no-entry",
				action: "base: <size>, 1.75rem;",
			},
		]);
	});

	test("per-font feature and variation settings become the slot's options", () => {
		const result = migrate(`@theme {
	--font-display: "Satoshi", sans-serif;
	--font-display--font-feature-settings: "ss01";
	--font-display--font-variation-settings: "opsz" 32;
}`);
		expectSteps(result, []);
		expect(result.css).toContain(
			'@font {\n\tdisplay {\n\t\tfamily: "Satoshi", sans-serif;\n\t\tfeatures: "ss01";\n\t\tvariation: "opsz" 32;\n\t}\n}',
		);
		const rendered = compiled(expectMigrated(result.css), ["font-display"]).css;
		expect(rendered).toContain("font-feature-settings: var(--font-display--features);");
		expect(rendered).toContain('--font-display--features: "ss01";');
	});

	test("a slot's feature setting is asked about as the file writes it", () => {
		// The `@font` reader reads a slot's options as well as its family, so the
		// question is the nested entry the file holds, not its first line.
		const result = migrate(`@theme {
	--font-display: Inter, sans-serif;
	--font-display--font-feature-settings: {ss01};
}`);
		expectSteps(result, [
			{
				found: "--font-display: Inter",
				kind: "theme/font-reads-differently",
				reason: '"features"',
			},
		]);
	});

	test("a per-size modifier with no @text place is still reported", () => {
		const result = migrate("@theme { --text-hero: 3rem; --text-hero--letter-spacing: -0.02em; }");
		expectSteps(result, [{ found: "--text-hero--letter-spacing", kind: "modifier/no-equivalent" }]);
	});
});
