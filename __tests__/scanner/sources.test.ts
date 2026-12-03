/**
 * A project's sources (scanner/sources.ts): which files a scan reads — the
 * default patterns, the `@source` globs that replace or narrow them, the
 * dependency globs safelist discovery found — and what scanning them yields:
 * their classes, the `@source inline(…)` classes, and what reading raised.
 */

import { join, relative } from "node:path";
import { describe, expect, test } from "vitest";
import { isSourceFile } from "../../src/scanner/source-files.js";
import type { ScanCache } from "../../src/scanner/scan-cache.js";
import {
	collectProjectClasses,
	globSource,
	MAX_INLINE_SOURCE_SIZE,
	resolveSourceFilesAsync,
} from "../../src/scanner/sources.js";
import { discoverPackageSafelistSources } from "../../src/scanner/package-discovery.js";
import { compareCodeUnits } from "../../src/text.js";
import type { SourceDirective } from "../../src/theme/resolved-theme.js";
import { DiagnosticSink } from "../../src/sink.js";
import { PATH_DATA, pastLineLimit } from "../helpers/candidates.js";
import { codesOf, withCode } from "../helpers/diagnostics.js";
import { consumer, dependency } from "../helpers/package-layout.js";
import { entry, testProject, write } from "../helpers/test-project.js";
import { readTheme } from "../helpers/theme.js";

/** A `@source` glob, as `globSource` builds one, or its `not` form. */
const glob = (pattern: string, negated = false): SourceDirective =>
	negated ? { kind: "glob", pattern, negated } : globSource(pattern);
const inline = (...classes: string[]): SourceDirective => ({ kind: "inline", classes });

/**
 * What a build's scan of `sources` under `root` yields (`collectProjectClasses`):
 * the classes, and what the scan raised, deduplicated and held to a budget as a
 * compile's warnings are. The project safelists no dependency, so `sources` are
 * all it reads.
 */
async function scanProject(sources: readonly SourceDirective[], root: string, cache?: ScanCache) {
	const sink = new DiagnosticSink();
	const scanned = await collectProjectClasses(sources, [], root, sink, cache);
	return { ...scanned, diagnostics: sink.diagnostics };
}

/** The files a resolution listed, relative to `root`, after asserting it reported nothing. */
async function listed(
	sources: SourceDirective[],
	root: string,
	dependencies?: readonly string[],
): Promise<string[]> {
	const resolved = await resolveSourceFilesAsync(sources, root, { dependencies });
	expect(codesOf(resolved)).toEqual([]);
	return resolved.files.map((file) => relative(root, file));
}

/** A small project: two components and a page under `src/`, a layout under `app/`. */
const PROJECT = {
	"src/page.tsx": '<div class="flex">',
	"src/components/Button.tsx": '<button class="p-4">',
	"src/utils.ts": "export const x = 1;",
	"app/layout.tsx": '<main class="min-h-screen">',
};

describe("the default patterns", () => {
	test("read the root's pages and every source type under src/, and nothing else", async () => {
		const root = testProject({
			"index.html": "",
			"about.html": "",
			"a.tsx": "",
			"docs/page.html": "",
			"app/layout.tsx": "",
			...Object.fromEntries(
				["html", "js", "jsx", "ts", "tsx", "mdx", "vue", "svelte", "astro"].map((ext) => [
					`src/a.${ext}`,
					"",
				]),
			),
			// A project's docs live beside its code: Markdown is read where a glob names it.
			"src/notes.md": "",
			"src/index.php": "",
			"src/vite.config.ts": "",
			"src/env.d.ts": "",
		});
		expect(await listed([], root)).toEqual(
			[
				"about.html",
				"index.html",
				"src/a.astro",
				"src/a.html",
				"src/a.js",
				"src/a.jsx",
				"src/a.mdx",
				"src/a.svelte",
				"src/a.ts",
				"src/a.tsx",
				"src/a.vue",
			].sort(compareCodeUnits),
		);
	});

	test("name the files a dev server recompiles on", () => {
		// `.astro` is one: that is what makes the dev server recompile on save
		// rather than waiting for the CSS entry to change.
		for (const file of ["/tmp/src/App.tsx", "/tmp/src/App.vue", "/tmp/src/page.astro"]) {
			expect(isSourceFile(file), file).toBe(true);
		}
		expect(isSourceFile("/tmp/src/index.php")).toBe(false);
	});

	test.each([
		["inline classes", [inline("underline", "text-red-500")]],
		["a negated glob", [glob("app/**/*", true)]],
	])("stay in force beside %s, which names no files to read", async (_case, sources) => {
		const root = testProject(PROJECT);
		const files = await listed(sources, root);
		expect(files).toContain("src/page.tsx");
		expect(files.some((file) => file.startsWith("app/"))).toBe(false);
	});
});

describe("an @source glob", () => {
	test("replaces the default patterns", async () => {
		const root = testProject(PROJECT);
		expect(await listed([glob("src/**/*.tsx")], root)).toEqual([
			"src/components/Button.tsx",
			"src/page.tsx",
		]);
		expect(await listed([glob("app/**/*.tsx")], root)).toEqual(["app/layout.tsx"]);
	});

	test("is narrowed by a negated one", async () => {
		const root = testProject(PROJECT);
		expect(await listed([glob("src/**/*.tsx"), glob("src/components/**/*", true)], root)).toEqual([
			"src/page.tsx",
		]);
	});

	test("lists its files in codepoint order, whatever order they were written in", async () => {
		// "B" sorts before "a" by codepoint, and after it by locale.
		const root = testProject();
		for (const name of ["zebra", "alpha", "Beta"]) write(root, `src/${name}.tsx`, "");
		expect(await listed([glob("src/**/*.tsx")], root)).toEqual([
			"src/Beta.tsx",
			"src/alpha.tsx",
			"src/zebra.tsx",
		]);
	});

	test("into node_modules reads past the default exclude, and is still narrowed", async () => {
		const root = testProject({
			"node_modules/some-lib/dist/index.js": 'var c=safelist("stroke-cap-round");',
			"node_modules/some-lib/dist/skip.js": "// skip",
		});
		const sources = [glob("node_modules/some-lib/dist/**/*.js")];
		const { classes, diagnostics } = await scanProject(sources, root);
		expect(codesOf(diagnostics)).toEqual([]);
		expect(classes).toContain("stroke-cap-round");
		expect(
			await listed([...sources, glob("node_modules/some-lib/dist/skip.js", true)], root),
		).toEqual(["node_modules/some-lib/dist/index.js"]);
	});

	test("written with brace expansion in a stylesheet resolves its files", async () => {
		const root = testProject({
			"src/Button.tsx": '<button class="p-4">',
			"src/classes.ts": 'const c = safelist("stroke-cap-round");',
			"src/skip.css": ".x { color: red; }",
		});
		const { theme, codes } = readTheme(entry('@source "src/**/*.{ts,tsx}";'));
		expect(codes).toEqual([]);
		expect(theme.sources).toEqual([glob("src/**/*.{ts,tsx}")]);
		const { classes, diagnostics } = await scanProject([...theme.sources], root);
		expect(codesOf(diagnostics)).toEqual([]);
		expect([...classes]).toEqual(expect.arrayContaining(["p-4", "stroke-cap-round"]));
	});

	test("that matches nothing is RI-1401, inline classes or not", async () => {
		const root = testProject();
		for (const sources of [
			[glob("nonexistent/**/*.tsx")],
			[inline("flex"), glob("missing/**/*.tsx")],
		]) {
			const { diagnostics } = await scanProject(sources, root);
			expect(codesOf(diagnostics)).toEqual(["RI-1401"]);
		}
		expect((await scanProject([glob("nonexistent/**/*.tsx")], root)).classes.size).toBe(0);
	});
});

describe("@source inline(…)", () => {
	test("adds its classes to the files' classes", async () => {
		const root = testProject({ "src/App.tsx": '<div className="flex">' });
		const { classes } = await scanProject(
			[glob("src/**/*.tsx"), inline("underline", "font-bold")],
			root,
		);
		expect([...classes]).toEqual(expect.arrayContaining(["flex", "underline", "font-bold"]));
	});

	test("alone, and producing classes, is no RI-1401", async () => {
		const { classes, diagnostics } = await scanProject([inline("flex")], testProject());
		expect(classes).toContain("flex");
		expect(codesOf(diagnostics)).toEqual([]);
	});

	test("past the size limit is dropped with RI-1406, and the others kept", async () => {
		const { classes, diagnostics } = await scanProject(
			[inline("x".repeat(MAX_INLINE_SOURCE_SIZE + 1)), inline("underline", "font-bold")],
			testProject(),
		);
		expect(codesOf(diagnostics)).toEqual(["RI-1406"]);
		expect(classes).toEqual(new Set(["underline", "font-bold"]));
	});
});

describe("scanning the files", () => {
	test("reads their classes, and past a brace group", async () => {
		const root = testProject({
			"src/App.tsx": '<div className="flex items-center hover:{bg-blue-500 text-white}">',
		});
		const { classes } = await scanProject([glob("src/**/*.tsx")], root);
		expect([...classes].sort()).toEqual(["flex", "items-center"]);
	});

	test("reads the default patterns' files when no @source names any", async () => {
		const root = testProject({
			"src/App.tsx": `<div className="hidden bg-theme-500" />`,
		});
		const { classes } = await scanProject([], root);
		expect(classes).toContain("hidden");
		expect(classes).toContain("bg-theme-500");
	});

	test("reports a brace group once per place, naming the file (RI-1413)", async () => {
		// One sentence at two places is two problems (`placeKey`), on the build's
		// path as on the editor's.
		const group = "hover:{p-1 p-2}";
		const content = `<div className="${group}" />\n<span className="${group}" />`;
		const root = testProject({ "src/App.tsx": content });
		const { diagnostics } = await scanProject([glob("src/**/*.tsx")], root);
		expect(codesOf(diagnostics)).toEqual(["RI-1413", "RI-1413"]);
		expect(diagnostics.map(({ span }) => span?.[0])).toEqual([
			content.indexOf(group),
			content.lastIndexOf(group),
		]);
		expect(new Set(withCode(diagnostics, "RI-1413"))).toEqual(
			new Set([expect.stringContaining(join(root, "src", "App.tsx"))]),
		);
	});

	test("says nothing of a large file whose groups are its text, and reads none", async () => {
		// Over 500 KB of short lines, each kept by the line filter, none of them
		// in a class list.
		const root = testProject({ "src/App.tsx": "hover:{p-1}\n".repeat(50_000) });
		const { classes, diagnostics } = await scanProject([glob("src/**/*.tsx")], root);
		expect(codesOf(diagnostics)).toEqual([]);
		expect(classes.size).toBe(0);
	});

	test("reports the long lines of the project's files, and not a dependency's (RI-1411)", async () => {
		const long = pastLineLimit(PATH_DATA);
		const root = testProject({
			"src/App.tsx": `<path d="${long}" className="p-2" />`,
			"node_modules/lib/dist/index.js": `var p="${long}";`,
		});
		const { diagnostics } = await scanProject(
			[glob("src/**/*.tsx"), glob("node_modules/lib/dist/**/*.js")],
			root,
		);
		expect(codesOf(diagnostics)).toEqual(["RI-1411"]);
		expect(withCode(diagnostics, "RI-1411")).toEqual([expect.stringContaining("App.tsx")]);
	});
});

describe("the dependency globs", () => {
	/** A consumer with a component of its own, and a dependency that safelists its dist. */
	const WITH_DEPENDENCY = {
		...consumer({ lib: "1.0.0" }),
		"src/Header.tsx": 'export const x = <div className="rotate-180 fill-current" />;',
		...dependency("lib", ["./out/*.mjs"], {
			files: { "out/library.mjs": 'export const C = "stroke-cap-round";' },
		}),
	};

	test("add to the default patterns, which still read the project's own files", async () => {
		// A discovered glob is no `@source` of the consumer's: read as one, the
		// moment any installed dependency advertised `safelistSources` the
		// project's own classes silently left the build.
		const root = testProject(WITH_DEPENDENCY);
		const { globs, diagnostics } = discoverPackageSafelistSources(root);
		expect(diagnostics).toEqual([]);
		expect(await listed([], root, globs)).toEqual([
			"node_modules/lib/out/library.mjs",
			"src/Header.tsx",
		]);
	});

	test("are absolute, and are not held to the @source pattern rules (RI-1404)", async () => {
		const root = testProject(WITH_DEPENDENCY);
		const { globs } = discoverPackageSafelistSources(root);
		expect(globs.every((pattern) => pattern.startsWith(root))).toBe(true);
		const resolved = await resolveSourceFilesAsync([glob("src/**/*.tsx")], root, {
			dependencies: globs,
		});
		expect(codesOf(resolved)).toEqual([]);
		expect(resolved.files).toContain(join(root, "node_modules/lib/out/library.mjs"));
	});

	test("read a dependency whose install path holds glob syntax", async () => {
		// The dependency root is a filesystem path, and it becomes part of a glob.
		// Unescaped, `Dropbox (Personal)` or `site [v2]` in any parent directory
		// was read as pattern syntax: the glob matched nothing, the consumer's own
		// scan still found files so nothing warned, and every class the package
		// safelists was missing from the build.
		const names = [
			"Dropbox (Personal)",
			"site [v2]",
			"a{b,c}",
			"q?z",
			"c*d",
			"x!y",
			"@(v)",
			"+(w)",
		];
		const root = testProject(
			Object.assign(
				{},
				...names.map((name) => ({
					...consumer({ "ui-lib": "1.0.0" }, { at: `${name}/app` }),
					[`${name}/app/src/App.tsx`]: `export const A = () => <div className="p-4" />;`,
					...dependency("ui-lib", ["./dist/**/*.js"], {
						at: `${name}/app`,
						files: { "dist/index.js": `safelist("grid-cols-3 gap-4");` },
					}),
				})),
			),
		);
		for (const name of names) {
			const sink = new DiagnosticSink();
			const { classes } = await collectProjectClasses([], [], join(root, name, "app"), sink);
			expect(codesOf(sink), name).toEqual([]);
			expect([...classes], name).toEqual(expect.arrayContaining(["p-4", "grid-cols-3", "gap-4"]));
		}
	});
});
