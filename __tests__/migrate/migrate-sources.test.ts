/**
 * Tailwind's `@source` (migrate/sources.ts): patterns relative to the
 * stylesheet rebased to the project root this compiler reads them from, and the
 * default scan written out where one positive pattern would replace it.
 */

import { describe, expect, test } from "vitest";
import { expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("@source", () => {
	test("patterns are rebased from the stylesheet to the project root, and the defaults kept", () => {
		// `migrate` runs the translation again over what it wrote, which is an entry
		// migrated already: its patterns are rooted at the project, and are kept as
		// they are, or the second run would rebase them a second time.
		const result = migrate(
			`@import "tailwindcss";
@source "../lib";
@source "./components/**/*.tsx";
@source not "./legacy";`,
			{ entry: "src/app.css" },
		);
		const sources = result.css.split("\n").filter((line) => line.startsWith("@source"));
		expect(sources).toEqual([
			// One positive pattern replaces the default scan here, so it is written out.
			'@source "*.html";',
			'@source "src/**/*.{html,js,jsx,ts,tsx,mdx,vue,svelte,astro}";',
			// A directory matches no files as a glob, so it scans what the scanner reads.
			'@source "lib/**/*.{html,js,jsx,ts,tsx,md,mdx,vue,svelte,astro}";',
			'@source "src/components/**/*.tsx";',
			'@source not "src/legacy/**";',
		]);
		expectSteps(result, []);
		// And every pattern is one the scanner accepts.
		expectMigrated(result.css);
	});

	test("only a pattern that names files brings the defaults along", () => {
		const result = migrate('@source not "./legacy";', { entry: "src/app.css" });
		expect(result.css).not.toContain('@source "*.html"');
	});

	test("a pattern that leaves the project root is reported and removed", () => {
		const result = migrate('@source "../../packages/ui/src";', { entry: "app/app.css" });
		expect(result.css).not.toContain("@source");
		expectSteps(result, [{ found: "../../packages/ui/src", kind: "source/outside-root" }]);
	});

	test("without the entry's location, a pattern is carried through and reported", () => {
		const result = migrate('@source "../components";');
		expect(result.css).toContain('@source "../components";');
		expectSteps(result, [{ found: "../components", kind: "source/no-base" }]);
	});

	test("inline forms with no counterpart are reported", () => {
		const result = migrate(
			'@source inline("underline");\n@source inline("{hover:,}bg-red-500");\n@source not inline("container");',
			{ entry: "src/app.css" },
		);
		expect(result.css).toContain('@source inline("underline");');
		expect(result.css).not.toContain("not inline");
		expectSteps(result, [
			{ found: '@source inline("{hover:,}bg-red-500")', kind: "source/inline-braces" },
			{ found: '@source not inline("container")', kind: "source/not-inline" },
		]);
	});
});
