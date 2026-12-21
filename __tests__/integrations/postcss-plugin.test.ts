/**
 * The PostCSS plugin as a project registers it: the options it checks when it
 * is created, when it activates and when it leaves a stylesheet alone, what a
 * Vite config does with it, the CSS functions it compiles in the user's own
 * rules, where a diagnostic about the tree stands, and how a failure reaches the
 * bundler.
 *
 * The plugin's other subjects have files of their own: postcss-rebuild (watched
 * rebuilds), postcss-imports, postcss-referencing (a stylesheet that only
 * applies classes, `@reference` included), postcss-entry-kind and postcss-decide
 * (which compile a stylesheet asks for). The refusal of an option it cannot use
 * is every integration's, so options.test.ts holds it; what an `@apply` in the
 * user's own rules expands to is apply/expansion.test.ts's.
 */

import { relative } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BRAND_COLOR, BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { compileScannedProject } from "../../src/compile/scan.js";
import { DiagnosticError, diagnostic } from "../../src/diagnostics.js";
import rainbowindex, { type RainbowIndexOptions } from "../../src/integrations/postcss/index.js";
import { compiledAs, declarationsOf, declared } from "../helpers/engine/compiled-css.js";
import { postcssSession, runPostcss } from "../helpers/engine/postcss.js";
import { entry, quietProject, testProject } from "../helpers/fs/test-project.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";

// The real scan, observed: the failure-wrapping cases make it reject, which no
// valid CSS input can.
vi.mock("../../src/compile/scan.js", async (original) =>
	(await import("./observed-scan.js")).observeScan(await original()),
);

/** An empty project, so the scan adds nothing to what a test compiles. */
const cwd = testProject();

/** The plugin over {@link cwd}, one processor for every run. */
const compile = postcssSession({ cwd });

/**
 * The plugin made with `options` as a JavaScript config hands them over —
 * unchecked by any type, which is why the plugin checks them itself.
 */
const create = (options: unknown) => () => rainbowindex(options as RainbowIndexOptions);

describe("PostCSS plugin — the options it is created with", () => {
	it("takes a key holding undefined as no option, as a config that spreads optional values writes", () => {
		expect(create({ cwd, aliases: undefined, sources: undefined })).not.toThrow();
	});

	it("takes a relative cwd, read from the directory the build runs in, and an empty one as none", async () => {
		const relativeCwd = relative(process.cwd(), cwd);
		expect(create({ cwd: relativeCwd })).not.toThrow();
		expect(create({ cwd: "" })).not.toThrow();
		const { codes } = await runPostcss(entry(), { cwd: relativeCwd, sources: ["src/**\0.tsx"] });
		expect(codes).toEqual(["RI-1404", "RI-1401"]);
	});

	// A misspelt key and a `cwd` of another type are every integration's
	// (options.test.ts); these are the values only this plugin's options take.
	it.each([
		["a cwd holding a null byte", { cwd: "/tmp/no\0pe" }, /"cwd" must be a path/],
		["sources that are a string", { sources: "src/**" }, /"sources" must be an array of strings/],
	])("refuses %s with RI-0002 where it is created", (_what, options, message) => {
		expect(create(options)).toThrow(throwsDiagnostic("RI-0002", message));
	});

	it.each([
		["a string", "src"],
		["a key with a star", { "@/*": "src" }],
		["a value that is not a path", { "@": 42 }],
		["an empty value", { "@": " " }],
	])("refuses `aliases` that are %s with RI-0002", (_what, aliases) => {
		expect(create({ cwd, aliases })).toThrow(throwsDiagnostic("RI-0002", '"aliases" must be'));
	});

	it("warns RI-1404 for an unusable `sources` pattern instead of failing the build", async () => {
		const { codes } = await runPostcss(entry(), { cwd, sources: ["src/**/*\0.tsx"] });
		// And RI-1401: with that pattern dropped, the empty project has nothing to scan.
		expect(codes).toEqual(["RI-1404", "RI-1401"]);
	});
});

describe("PostCSS plugin — import aliases", () => {
	// An entry whose token import goes through `@`. The option names the alias
	// in a JS config, where an absolute path is normal; without it the plugin
	// reads the project's own declarations — rainbowindex.json, then tsconfig.
	const BARREL = '@import "@/styles/tokens.css";\nh1 {\n\tfont-size: 2rem;\n}\n';
	const PROJECT = {
		"src/styles/tokens.css": BRAND_COLOR,
		"design/styles/tokens.css": "@color {\n\tbrand: 0.4 30;\n}\n",
		// A class that reads the token, so the compile declares it.
		"src/App.tsx": 'export const App = () => <h1 className="bg-brand-500" />;\n',
		"src/index.css": BARREL,
	};

	/** The barrel compiled as `src/index.css` in `dir`. */
	const barrel = (dir: string, aliases?: Record<string, string>) =>
		runPostcss(BARREL, { cwd: dir, from: "src/index.css", aliases });

	it.each([
		["relative to cwd", (_dir: string) => "./src"],
		["absolute", (dir: string) => `${dir}/src`],
	])("reads the `aliases` option, a value %s", async (_how, value) => {
		const dir = testProject(PROJECT);
		const { css, codes } = await barrel(dir, { "@": value(dir) });
		expect(compiledAs(css), "the barrel is the entry").toBe("entry");
		expect(declared(css, "color-brand-500")).toHaveLength(1);
		expect(css).toContain("font-size: 2rem");
		expect(codes).toEqual([]);
	});

	it("tries the option before rainbowindex.json and tsconfig, which it reads itself", async () => {
		const dir = testProject({
			...PROJECT,
			"rainbowindex.json": '{ "aliases": { "@": "src" } }\n',
			"tsconfig.json": '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }\n',
		});
		const fromFile = declared((await barrel(dir)).css, "color-brand-500");
		const fromOption = declared((await barrel(dir, { "@": "./design" })).css, "color-brand-500");
		expect(fromFile).toHaveLength(1);
		expect(fromOption).toHaveLength(1);
		expect(fromOption, "the option's file, not the project's").not.toEqual(fromFile);
	});
});

describe("PostCSS plugin — activation and limits", () => {
	it("leaves CSS without an activating import untouched", async () => {
		const { css } = await compile(`.x { color: red; }`);
		expect(css).toBe(`.x { color: red; }`);
		expect(compileScannedProject).not.toHaveBeenCalled();
	});

	it("warns RI-1019 and skips input past the 5 MB directive limit", async () => {
		const filler = `/* ${"x".repeat(5_242_880)} */\n`;
		const { css, codes } = await compile(entry(`${filler}.x { color: red; }`));
		expect(codes).toEqual(["RI-1019"]);
		// Nothing was generated, and the activating import survives untouched.
		expect(css).toContain('@import "rainbowindex"');
		expect(compileScannedProject).not.toHaveBeenCalled();
	});

	it("takes out an activating import written in any case, as CSS reads an @import", async () => {
		// `@IMPORT` is an import to CSS and to the bundler that reads what is left;
		// left in, it would ask that bundler for a stylesheet named `rainbowindex`.
		const { css, codes } = await compile(
			`${BRAND_THEME}@IMPORT "rainbowindex";\n.a { color: red; }\n`,
		);
		// RI-1401 alone: the empty project has nothing to scan.
		expect(codes).toEqual(["RI-1401"]);
		expect(css).not.toMatch(/@import/i);
		expect(css).toContain(".a { color: red; }");
	});
});

describe("PostCSS plugin — what a Vite config does with it", () => {
	// The default export is the PostCSS plugin. A common mistake is to drop it into
	// Vite's `plugins: []` array, where it has no Vite hooks and would silently do
	// nothing. The plugin carries a `name` + `config` facade so Vite fails loudly
	// (RI-1606) instead — while remaining a fully valid, inert-guard PostCSS plugin.

	it("exposes a Vite-recognizable name so Vite treats it as a plugin", () => {
		const plugin = rainbowindex() as { name?: unknown };
		expect(plugin.name).toBe("rainbowindex");
	});

	it("throws an actionable RI-1606 when Vite invokes its config hook", () => {
		const plugin = rainbowindex() as { config?: () => unknown };
		expect(typeof plugin.config).toBe("function");
		expect(() => plugin.config?.()).toThrow(throwsDiagnostic("RI-1606"));
		expect(() => plugin.config?.()).toThrow(/rainbowindex\/vite/);
	});

	it("the guard is inert under PostCSS — normal compilation is unaffected", async () => {
		// `config`/`name` are never dispatched by PostCSS (it only fires visitor
		// keys derived from node names), so a real run must succeed and, notably,
		// a `config:` declaration must NOT trigger the guard.
		const { css } = await compile(`.x { config: 1; transform: none; }`);
		expect(css).toBe(`.x { config: 1; transform: none; }`);
	});
});

describe("PostCSS plugin — CSS functions in the project's own rules", () => {
	it("resolves --spacing() in a declaration", async () => {
		const { css } = await compile(entry(`.x { padding: --spacing(4); }`));
		expect(declarationsOf(css, ".x")).toEqual({ padding: "calc(4 * var(--spacing))" });
	});

	it("resolves --alpha() against a theme color", async () => {
		const { css } = await compile(
			entry(`${BRAND_COLOR}.x { color: --alpha(var(--color-brand) / 50%); }\n`),
		);
		expect(declarationsOf(css, ".x")).toEqual({
			color: "color-mix(in oklab, var(--color-brand) 50%, transparent)",
		});
	});
});

describe("PostCSS plugin — a diagnostic about a node of the tree", () => {
	it("is reported at the node", async () => {
		// A project whose scan finds nothing, so the diagnostic is the only one.
		const { diagnostics } = await runPostcss(entry(`.a {\n\tcolor: red;\n}\n@slot;\n`), {
			cwd: quietProject(),
		});
		expect(diagnostics).toEqual([expect.objectContaining({ code: "RI-1037", line: 5, column: 1 })]);
	});
});

describe("PostCSS plugin — failure wrapping", () => {
	const fail = (reason: unknown) => {
		vi.mocked(compileScannedProject).mockRejectedValueOnce(reason);
		return compile(entry());
	};

	it("passes a coded failure through unchanged", async () => {
		const coded = new DiagnosticError(diagnostic("RI-1613", "something specific went wrong"));
		await expect(fail(coded)).rejects.toBe(coded);
	});

	it("wraps an unlabelled failure as RI-0001 with the source file, keeping it as `cause`", async () => {
		const original = new Error("boom");
		const failed = fail(original);
		await expect(failed).rejects.toThrow(throwsDiagnostic("RI-0001", /failed at.*: boom/s));
		await expect(failed).rejects.toMatchObject({ cause: original });
	});

	it("adds line/column and a syntax hint for a CssSyntaxError", async () => {
		const syntax = Object.assign(new Error("Unclosed block"), {
			name: "CssSyntaxError",
			line: 7,
			column: 12,
		});
		await expect(fail(syntax)).rejects.toThrow(/:7:12.*CSS syntax error/s);
	});

	it("guesses no hint from the words of a failure", async () => {
		await expect(fail(new Error("bad glob given"))).rejects.toThrow(/: bad glob given$/);
	});

	it("stringifies a non-Error rejection", async () => {
		await expect(fail("just a string")).rejects.toThrow(
			throwsDiagnostic("RI-0001", "just a string"),
		);
	});
});
