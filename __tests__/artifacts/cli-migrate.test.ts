/**
 * `rainbowindex migrate tailwind` with the built CLI, on a project shaped like
 * a real Tailwind v4 app.
 *
 * The suites in `__tests__/migrate/` prove the translation, and
 * `__tests__/migrate/migrate-project.test.ts` the command in process; this
 * proves it through the bundle — entry detection, the preset resolving through
 * an installed package (helpers/checkout/dist.ts), the dual build against real source
 * files, what gets written, and above all that **nothing is overwritten
 * without `--write`**. Each test has a project of its own: `--write` replaces
 * the Tailwind entry every other test needs to find.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { expectRules, rulesFor } from "../helpers/engine/compiled-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { linkedConsumer, runDistOk, runDistStatus } from "../helpers/checkout/dist.js";
import { ACTIVATE, entry, read, testProject } from "../helpers/fs/test-project.js";

const ENTRY = `@import "tailwindcss";
@plugin "@tailwindcss/typography";
@custom-variant dark (&:where(.dark, .dark *));

@theme {
	--color-brand-500: oklch(0.66 0.21 329);
	--color-brand-700: oklch(0.49 0.15 329);
	--font-display: "Satoshi", sans-serif;
	--text-hero: 3rem;
	--text-hero--line-height: 1.1;
	--radius-card: 0.75rem;
	--breakpoint-tablet: 48rem;
	--animate-shimmer: shimmer 2s linear infinite;

	@keyframes shimmer {
		from { background-position: 200% 0; }
		to { background-position: -200% 0; }
	}
}

.prose { max-width: 65ch; }
`;

const APP = `export const App = () => (
  <div className="flex items-center gap-3 rounded-card bg-brand-500 px-4 py-2 text-hero font-display tablet:gap-6 dark:bg-brand-700 animate-shimmer prose-lg">
    <span className="text-sm font-bold shadow-md">Hi</span>
  </div>
);
`;

let project: string;

beforeEach(() => {
	project = linkedConsumer({
		"package.json": JSON.stringify({
			name: "tw-app",
			private: true,
			devDependencies: { "@tailwindcss/vite": "^4.0.0", tailwindcss: "^4.0.0" },
		}),
		"src/index.css": ENTRY,
		"src/App.tsx": APP,
	});
});

describe("migrate tailwind", () => {
	it("translates without touching the original", () => {
		const out = runDistOk(project, ["migrate", "tailwind", "src/**/*.tsx"]).stdout;
		expect(out).toContain("Migrated src/index.css");
		expect(out).toContain("Nothing was overwritten");

		// The entry is untouched, and the preview sits beside it.
		expect(read(project, "src/index.css")).toBe(ENTRY);
		const migrated = read(project, "src/index.rainbowindex.css");
		expect(migrated).toContain(ACTIVATE.trimEnd());
		expect(migrated).toContain('@import "rainbowindex/tailwind.css";');
		expect(migrated).toContain("brand-500: oklch(0.66 0.21 329);");
		expect(migrated).toContain("hero: 3rem, 1.1;");
		expect(migrated).toContain('variant: selector(".dark");');
		// The project's own CSS survives.
		expect(migrated).toContain(".prose { max-width: 65ch; }");
	});

	it("checks the project's real classes against the migrated theme", () => {
		const out = runDistOk(project, ["migrate", "tailwind", "src/**/*.tsx"]).stdout;
		// Only `prose-lg` should fail — it comes from the typography plugin,
		// which the report already lists as needing a person.
		expect(out).toMatch(/1 of \d+ classes in your source don't resolve/);

		const report = read(project, "migration-report.md");
		expect(report).toContain("`prose-lg`");
		expect(report).toContain("@plugin");
		expect(report).not.toContain("`text-sm`");
		expect(report).not.toContain("`shadow-md`");
		// Scanner noise must not appear as a failing class.
		expect(report).not.toContain("`const`");
		expect(report).not.toContain("`export`");
	});

	it("leaves an entry that builds", () => {
		runDistOk(project, ["migrate", "tailwind", "src/**/*.tsx"]);
		const css = runDistOk(project, [
			"build",
			"src/**/*.tsx",
			"--css",
			"src/index.rainbowindex.css",
		]).stdout;
		expectRules(css, [
			"bg-brand-500",
			"rounded-card",
			"text-hero",
			"font-display",
			"shadow-md",
			"animate-shimmer",
		]);
		// The dark strategy came across: `dark:` follows the class, not the media
		// query, which is what the Tailwind project had.
		const dark = rulesFor(css, "dark:bg-brand-700");
		expect(dark.map(({ wrappers, selector }) => ({ wrappers, selector }))).toEqual([
			{ wrappers: [], selector: ":where(.dark, .dark *) .dark\\:bg-brand-700" },
		]);
	});

	it("--write applies it and keeps the original", () => {
		const out = runDistOk(project, ["migrate", "tailwind", "--write"]).stdout;
		expect(out).toContain("Applied.");
		expect(read(project, "src/index.css")).toContain(ACTIVATE.trimEnd());
		expect(read(project, "src/index.css.tailwind.bak")).toBe(ENTRY);
	});

	it.each([
		[
			"stops when there is nothing to migrate",
			["tailwind"],
			"RI-1624",
			"No Tailwind CSS entry found",
		],
		["refuses an unknown source", ["bootstrap"], "RI-1621", 'Unknown migration source "bootstrap"'],
	])("%s", (_name, args, code, message) => {
		const root = args[0] === "tailwind" ? testProject({ "src/index.css": entry() }) : project;
		const run = runDistStatus(root, ["migrate", ...args]);
		// Exit 1, a stop, and not 70, a crash: said once, with its code.
		expect([run.status, run.printedCodes()]).toEqual([1, [code]]);
		expect(withCode(run.printed(), code)).toEqual([expect.stringContaining(message)]);
	});
});
