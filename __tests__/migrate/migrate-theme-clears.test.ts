/**
 * Tailwind's `--namespace-*: initial` and per-token `initial` clears.
 *
 * A removal only means something against the scale it removes from, and the
 * migrated file imports one: `@import "rainbowindex/tailwind.css"` is
 * Tailwind's own theme. So a clear becomes one `initial` removal per preset
 * token (migrate/preset-scales.ts), and these cases compile the result with
 * the real preset standing where its import does. A clear no removal can say
 * is reported instead.
 */

import { describe, expect, test } from "vitest";
import { BUILT_IN_CLEARS, SHIPPED_SCALES } from "../../src/migrate/preset-scales.js";
import { target } from "../../src/migrate/theme.js";
import { DEFAULT_SHADOWS } from "../../src/theme/elevation.js";
import { compiled, expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("a cleared namespace", () => {
	test("`--namespace-*: initial` clears the scale the migrated file imports", () => {
		// Not a no-op: the migrated file's own header ships a scale —
		// `@import "rainbowindex/tailwind.css"` is Tailwind's palette — so dropping
		// the clear would hand a project that cleared `--color-*` to restrict its
		// palette the whole of it back. One `initial` removal per preset token is
		// the only spelling that keeps the clear.
		const result = migrate("@theme { --color-*: initial; --color-brand: red; }");
		expect(result.css).toContain("brand: red;");
		expect(result.css).toContain("red-500: initial;");
		expect(result.css).toContain("taupe-950: initial;");
		// With a note, because a wall of removals with nothing to explain it reads
		// like a generator that lost its mind.
		expect(result.css).toContain("`--color-*: initial` cleared this scale.");
		// And the theme it produces is the one the Tailwind project had.
		expectMigrated(result.css, {
			preset: true,
			resolves: ["bg-brand", "text-lg"],
			rejects: ["bg-red-500"],
		});
	});

	test("a token the file redeclares wins over the namespace's removal", () => {
		const result = migrate("@theme { --color-*: initial; --color-red-500: oklch(0.6 0.2 25); }");
		expect(result.css).toContain("red-500: oklch(0.6 0.2 25);");
		expect(result.css).not.toContain("red-500: initial;");
		expect(result.css).toContain("red-400: initial;");
	});

	test("a per-token clear becomes the removal of that token", () => {
		const result = migrate("@theme { --color-red-500: initial; --text-lg: initial; }");
		expect(result.css).toContain("red-500: initial;");
		expect(result.css).toContain("lg: initial;");
		expectMigrated(result.css, {
			preset: true,
			resolves: ["bg-red-600", "text-xl"],
			rejects: ["bg-red-500", "text-lg"],
		});
	});

	test("`--shadow-*: initial` removes the elevation shadows Rainbow Index ships, with the preset's", () => {
		// `shadow-px` and `shadow-1` to `shadow-7` ship without the preset, and no
		// Tailwind class names them, but the clear asked for a scale that holds only
		// what the file declares. Left standing, they would be the one exception.
		const result = migrate("@theme { --shadow-*: initial; --shadow-card: 0 1px 2px black; }");
		expect(result.css).toContain("card: 0 1px 2px black;");
		expect(result.css).toContain("md: initial;");
		expect(result.css).toContain("px: initial;");
		// A step's name begins with a digit, so it is written the way a formatter reads it.
		expect(result.css).toContain("\\31 : initial;");
		expect(result.css).toContain("\\32 -inset: initial;");
		expect(result.css).toContain("The preset above ships it, and so does Rainbow Index");
		expectSteps(result, []);
		expectMigrated(result.css, {
			preset: true,
			resolves: ["shadow-card"],
			// The preset's DEFAULT and `md`, and every elevation step.
			rejects: [
				"shadow",
				"shadow-md",
				...Object.keys(DEFAULT_SHADOWS).map((step) => `shadow-${step}`),
			],
		});
	});

	test("a step the file redeclares wins over the shadow clear's removal", () => {
		const result = migrate("@theme { --shadow-*: initial; --shadow-1: 0 1px 2px black; }");
		expect(result.css).toContain("\\31 : 0 1px 2px black;");
		expect(result.css).not.toContain("\\31 : initial;");
		expectMigrated(result.css, { preset: true, resolves: ["shadow-1"], rejects: ["shadow-2"] });
	});

	test("a cleared namespace nothing ships stays a no-op", () => {
		// `@z` has no preset tokens and none of its own, so there is nothing for the
		// clear to fight and nothing to write.
		const result = migrate("@theme { --z-*: initial; --color-brand: red; }");
		expect(result.css).not.toContain("@z");
		expectSteps(result, []);
	});

	test("a cleared namespace with no removal is reported, naming the preset", () => {
		// The three shadow families are `@utility` blocks in the preset, and an
		// `@utility` is deleted rather than removed.
		const result = migrate("@theme { --drop-shadow-*: initial; }");
		expectSteps(result, [
			{
				found: "--drop-shadow-*: initial",
				kind: "clear/shadow-family",
				reason: "rainbowindex/tailwind.css",
			},
		]);
	});

	test("`--*: initial` reports the preset import, which is what it cleared", () => {
		// No removal spells "the whole default theme": the equivalent is not
		// importing the preset, and taking the import out would make a second run of
		// the translation put it back.
		const result = migrate("@theme { --*: initial; --color-brand: red; }");
		expectSteps(result, [
			{ found: "--*: initial", kind: "clear/all", action: "Delete that `@import`" },
		]);
		expect(result.css).toContain("brand: red;");
	});

	test("`--*: initial` removes the elevation shadows, which deleting the preset import leaves", () => {
		// The step says to delete the import, after which only what Rainbow Index
		// ships itself is left: the elevation shadows, which no removal of the
		// preset's reaches. So their removals are written here, and nothing else.
		const result = migrate("@theme { --*: initial; --color-brand: red; }");
		expect(result.css).toMatch(/@shadow \{\n\t\/\* `--\*: initial` cleared the whole theme\./);
		expect(result.css).toContain("px: initial;");
		expect(result.css).toContain("\\37 : initial;");
		expect(result.css).not.toContain("md: initial;");
		expectSteps(result, [{ found: "--*: initial", kind: "clear/all" }]);
		expectMigrated(result.css, {
			resolves: ["bg-brand"],
			rejects: ["shadow-px", "shadow-3", "shadow-7", "shadow-2-inset"],
		});
	});

	test("`--animate-*: initial` writes the removals, and reports nothing", () => {
		// A removal is not an animation waiting for its keyframes: read as one, it
		// finds none named `initial`, is dropped, and is reported as a step telling
		// the author to write keyframes for the token they had just removed —
		// leaving the note explaining the removals at top level with nothing under
		// it, and all four animations resolving.
		const result = migrate('@import "tailwindcss";\n@theme { --animate-*: initial; }');
		expect(result.css).toMatch(/@animate \{[^}]*\n\tspin: initial;\n/);
		for (const token of ["spin", "ping", "pulse", "bounce"]) {
			expect(result.css).toContain(`${token}: initial;`);
		}
		expectSteps(result, []);
		// The note belongs to the removals, inside the block it explains.
		expect(result.css).toMatch(/@animate \{\n\t\/\* `--animate-\*: initial` cleared this scale\./);
		expectMigrated(result.css, {
			preset: true,
			rejects: ["animate-spin", "animate-ping", "animate-pulse", "animate-bounce"],
		});
	});

	test("a per-token `--animate-…: initial` removes that animation and no other", () => {
		const result = migrate('@import "tailwindcss";\n@theme { --animate-spin: initial; }');
		expect(result.css).toMatch(/@animate \{\n\tspin: initial;\n\}/);
		expectSteps(result, []);
		expectMigrated(result.css, {
			preset: true,
			resolves: ["animate-pulse"],
			rejects: ["animate-spin"],
		});
	});

	test("a cleared animate scale keeps the file's own animation, keyframes and all", () => {
		const result = migrate(`@import "tailwindcss";
@theme { --animate-*: initial; --animate-wiggle: wiggle 1s linear infinite; }
@keyframes wiggle { to { rotate: 3deg; } }`);
		expect(result.css).toContain("spin: initial;");
		expect(result.css).toMatch(/\twiggle \{\n\t\t*animation: wiggle 1s linear infinite;/);
		expectSteps(result, []);
		const migrated = expectMigrated(result.css, {
			preset: true,
			resolves: ["animate-wiggle"],
			rejects: ["animate-spin"],
		});
		expect(compiled(migrated, ["animate-wiggle"]).css).toContain("@keyframes wiggle");
	});

	test("a clear this compiler builds in past is reported, not undone in silence", () => {
		// `white` and `black` are colour keywords rather than `@color` entries, so
		// the preset's 286 removals do not reach them: `bg-white` goes on resolving
		// where Tailwind emits nothing, and `white: initial` would only warn
		// RI-1103. Reported, since no removal says it.
		const result = migrate('@import "tailwindcss";\n@theme { --color-*: initial; }');
		expect(result.css).toContain("red-500: initial;");
		expectSteps(result, [
			{ found: "--color-*: initial", kind: "clear/built-in/color", reason: "color keywords" },
		]);
		expectMigrated(result.css, { preset: true, resolves: ["bg-white"], rejects: ["bg-red-500"] });
	});

	// `@font` falls back to the system stacks, `@spacing` has a built-in base
	// step, the container ladder is built in: Tailwind emits nothing for
	// `font-sans`, `p-4` and `max-w-sm` under these clears, and nothing here can
	// remove them. A removal for one of them is inert at best (`sans: initial`)
	// and a warning at worst (`white: initial`), so none is written.
	test.each([
		["--font-*", "font-sans", "clear/built-in/font"],
		["--font-sans", "font-sans", "clear/built-in/font"],
		["--container-*", "max-w-sm", "clear/built-in/container"],
		["--spacing", "p-4", "clear/built-in/spacing"],
		["--spacing-*", "p-4", "clear/built-in/spacing"],
		["--color-white", "bg-white", "clear/built-in/color"],
	] as const)(
		"a built-in namespace clear, %s, is reported, none is written, and %s resolves",
		(key, className, kind) => {
			const result = migrate(`@import "tailwindcss";\n@theme { ${key}: initial; }`);
			expectSteps(result, [{ found: `${key}: initial`, kind }]);
			expect(result.css).not.toContain("initial");
			expectMigrated(result.css, { preset: true, resolves: [className] });
		},
	);

	test.each([
		"--max-width-prose",
		"--perspective-near",
		"--aspect-video",
		"--default-font-family",
		"--container-sm",
	])(
		"a per-token clear in a namespace with no counterpart, %s, is reported and writes nothing",
		(key) => {
			// Nothing here reads the namespace, so nothing restores the token the
			// clear took away: there is nothing to remove, and the step says so
			// rather than the namespace's advice for a value.
			const result = migrate(`@theme {\n\t/* why */\n\t${key}: initial;\n}`);
			expectSteps(result, [
				{
					found: `${key}: initial`,
					reason: "so there's nothing to remove",
					action: "Nothing to do: no utility here reads that namespace.",
				},
			]);
			expect(result.css).not.toContain("initial");
			// The comment stays where the block was.
			expect(result.css).toContain("/* why */");
		},
	);

	test("a per-token clear in a namespace kept in `:root` is reported, and kept as written", () => {
		// `--spacing-*` is carried into `:root` whatever its value, since your own
		// `var(--spacing-header)` may read it, and the clear is no exception.
		const result = migrate("@theme {\n\t/* why */\n\t--spacing-header: initial;\n}");
		expectSteps(result, [
			{ found: "--spacing-header: initial", reason: "so there's nothing to remove" },
		]);
		expect(result.css).toContain(":root {\n\t/* why */\n\t--spacing-header: initial;\n}");
	});

	test("a wildcard with any other value clears nothing, writes nothing and says nothing", () => {
		// Only `initial` clears a namespace: `--color-*: red` is a property no
		// utility can name, and Tailwind emits nothing for it.
		const result = migrate(
			"@theme {\n\t/* why */\n\t--color-*: red; /* note */\n\t--color-brand: blue;\n\t--*: red;\n}",
		);
		expectSteps(result, []);
		expect(result.css).toContain("@color {\n\tbrand: blue;\n}");
		expect(result.css).not.toContain("initial");
		expect(result.css).not.toContain(": red");
		// Its comments stay where the block was.
		expect(result.css).toContain("/* why */\n/* note */");
	});

	test.each([
		["its namespace", "--text-*: initial;"],
		["itself", "--text-lg: initial;"],
	])(
		"a modifier of a token cleared by %s leaves the clear standing, and is reported",
		(_, clear) => {
			const result = migrate(
				`@import "tailwindcss";\n@theme { ${clear} --text-lg--line-height: 1.5; }`,
			);
			expect(result.css).toContain("lg: initial;");
			expect(result.css).not.toContain("initial,");
			expectSteps(result, [{ found: "--text-lg--line-height: 1.5", kind: "modifier/no-entry" }]);
			expectMigrated(result.css, { preset: true, rejects: ["text-lg"] });
		},
	);

	test("a modifier cleared on its own is reported, not appended to the entry", () => {
		// `@text` carries the size and its line height in one entry, so there is no
		// half of an entry to remove — and `lg: 1.125rem, initial` would compile to a
		// line height the browser drops.
		const result = migrate("@theme { --text-lg: 1.125rem; --text-lg--line-height: initial; }");
		expect(result.css).toContain("lg: 1.125rem;");
		expect(result.css).not.toContain("initial");
		expectSteps(result, [{ found: "--text-lg--line-height: initial", kind: "modifier/cleared" }]);
	});
});

describe("what a clear is placed as", () => {
	test("every built-in clear names a token or a namespace, the two places that report one", () => {
		// A clear of something built in is reported where its key lands: on a
		// directive's token, or on the namespace it clears. A key of any other
		// kind would be placed as a clear and never said.
		const kinds = [...BUILT_IN_CLEARS.keys()].map((key) => [key, target(key).kind]);
		expect(kinds.filter(([, kind]) => kind !== "entry" && kind !== "namespace")).toEqual([]);
	});

	test("`--*: initial` names the blocks that remove what Rainbow Index ships", () => {
		expectSteps(migrate("@theme { --*: initial; }"), [
			{
				found: "--*: initial",
				kind: "clear/all",
				action: [...SHIPPED_SCALES.keys()].map((directive) => `this file's \`@${directive}\``),
			},
		]);
	});
});
