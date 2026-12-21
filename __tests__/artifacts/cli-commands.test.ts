/**
 * The built CLI, run as its `bin` runs — `node dist/cli.mjs` — in a project of
 * its own for each test. Every case is one command's wiring through the
 * bundle: that it loads, parses its flags, runs, and writes or prints what it
 * should. What each command does is held by its in-process suite
 * (__tests__/cli/cli-<command>.test.ts); the documented first run is
 * cli-quickstart.test.ts's, and `migrate tailwind` cli-migrate.test.ts's.
 */

import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { expectRules } from "../helpers/engine/compiled-css.js";
import { withCode } from "../helpers/kit/diagnostics.js";
import { runDistOk, runDistStatus, spawnDist } from "../helpers/checkout/dist.js";
import { eventually } from "../helpers/kit/eventually.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { entry, read, testProject } from "../helpers/fs/test-project.js";

/** A page, and a stylesheet that is an entry by its `@source` alone. */
const APP = {
	"src/App.tsx": `<div className="flex items-center p-4 bg-theme-500 text-white">
	<h1 className="text-xl font-bold">Hello</h1>
</div>`,
	"src/styles.css": '@source "./src/**/*.tsx";\n',
};

/** Build `APP` with `args` after its glob and entry: the CSS it wrote to stdout. */
const buildApp = (root: string, ...args: string[]) =>
	runDistOk(root, ["src/**/*.tsx", "--css", "src/styles.css", ...args]).stdout;

describe("help and version", () => {
	it("--version reports the version the build injected, not the source placeholder", () => {
		// The bundle loads with no top-level `node:module` import to fail on, and
		// `__RI_VERSION__` was replaced at build time.
		expect(runDistOk(testProject(), ["--version"]).stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it("--help shows the global screen, every command on it", () => {
		const output = runDistOk(testProject(), ["--help"]).stdout;
		expect(output).toContain("rainbowindex");
		expect(output).toContain("Usage:");
		expect(output).toContain("--output");
		expect(output).toContain("rainbowindex init");
		expect(output).toContain("rainbowindex create <dir>");
		expect(output).toContain("generate-tokens");
	});

	it("shows the help with no arguments", () => {
		expect(runDistOk(testProject(), []).stdout).toContain("Usage:");
	});
});

describe("build", () => {
	it("writes the CSS to stdout", () => {
		const output = buildApp(testProject(APP));
		expectRules(output, ["flex", "p-4", "text-white"]);
		expect(output).toContain(":root");
		expect(output).toContain("--color-theme-");
	});

	it("writes the CSS to -o, making the folders on the way", () => {
		const root = testProject(APP);
		buildApp(root, "-o", "dist/nested/deep/output.css");
		const css = read(root, "dist/nested/deep/output.css");
		expectRules(css, ["flex", "p-4"]);
	});

	it("finds the entry itself when --css is not given", () => {
		const root = testProject({
			"src/App.tsx": '<div className="bg-brand-500"></div>',
			"src/style.css": '@source "./src/**/*.tsx";\n@color { brand: 0.18 220; }\n',
		});
		expect(runDistOk(root, ["src/**/*.tsx"]).stdout).toContain("--color-brand-500");
	});

	it("--minify removes the comments, and keeps the whitespace math needs", () => {
		expect(buildApp(testProject(APP), "--minify")).not.toContain("/* preflight:");
		const math = testProject({
			"src/App.tsx": APP["src/App.tsx"],
			"src/math.css": ".calc { width: calc(var(--foo) - 1rem); }",
		});
		const css = runDistOk(math, ["src/**/*.tsx", "--css", "src/math.css", "--minify"]).stdout;
		expect(css).toContain("calc(var(--foo) - 1rem)");
		expect(css).not.toContain("calc(var(--foo)-1rem)");
	});

	it("runs the whole pipeline: preflight, colours, spacing, type, CSS functions", () => {
		const root = testProject({
			"src/e2e-full.tsx": `<div className="flex items-center p-4 bg-primary-500 text-white text-lg rounded-2 shadow-sm gap-2 hover:bg-primary-600">
	<span className="font-bold tracking-tight">E2E</span>
</div>`,
			"src/e2e-full.css": `@source "./src/e2e-full.tsx";
@color { primary: 0.18 220; }
@text { base: 1rem/1.5; lg: 1.125rem/1.75; }
@spacing { base: 0.25rem; }
@shadow { sm: 0 1px 2px 0 rgb(0 0 0 / 0.05); }
.spaced { padding: --spacing(4); }
`,
		});
		const output = runDistOk(root, ["src/e2e-full.tsx", "--css", "src/e2e-full.css"]).stdout;
		expect(output).toContain("box-sizing: border-box");
		expect(output).toContain("--color-primary-500");
		expectRules(output, [
			"flex",
			"p-4",
			"text-lg",
			"rounded-2",
			"shadow-sm",
			"gap-2",
			"hover:bg-primary-600",
		]);
		expect(output).toContain("--color-primary-600");
		expect(output).toContain("--spacing");
		// CSS functions reach the bundle's css-functions → suggest → theme chain.
		expect(output).toContain("calc(4 * var(--spacing))");
	});

	it("reports a @source glob it rejects, and builds what the rest finds", () => {
		const root = testProject({
			"src/App.tsx": APP["src/App.tsx"],
			"src/nullbyte.css": '@source "./src/\0**/*.tsx";\n',
		});
		const run = runDistOk(root, ["src/**/*.tsx", "--css", "src/nullbyte.css"]);
		expect(run.printedCodes()).toEqual(["RI-1404"]);
		expect(withCode(run.printed(), "RI-1404")).toEqual([expect.stringContaining("null byte")]);
		expectRules(run.stdout, ["flex"]);
	});
});

describe("build --watch", () => {
	it("builds once and writes the output before it starts watching", async () => {
		const root = testProject(APP);
		const child = spawnDist(root, [
			"src/**/*.tsx",
			"--css",
			"src/styles.css",
			"-o",
			"dist/watch.css",
			"--watch",
		]);
		let stderr = "";
		child.stderr?.on("data", (chunk) => {
			stderr += String(chunk);
		});
		const exited = new Promise((resolve) => child.once("exit", resolve));
		try {
			await eventually("the first build's output", () => existsSync(join(root, "dist/watch.css")), {
				detail: () => `exit code ${child.exitCode}, stderr: ${stderr}`,
			});
			const css = read(root, "dist/watch.css");
			expectRules(css, ["flex"]);
			expect(css).toContain(":root");
			expect(child.exitCode, "still watching").toBeNull();
		} finally {
			child.kill("SIGTERM");
			await exited;
		}
	}, 15_000);
});

describe("generate-types", () => {
	it("writes the declaration file, with the escape hatch", () => {
		const root = testProject(APP);
		runDistOk(root, ["generate-types", "--css", "src/styles.css"]);
		const types = read(root, "rainbowindex-env.d.ts");
		expect(types).toContain("type ColorName");
		expect(types).toContain("type TextSize");
		expect(types).toContain("type RainbowClass");
		expect(types).toContain("export function ri");
		expect(types).toContain("string & {}");
	});

	it("drops the escape hatch under --strict", () => {
		const root = testProject(APP);
		runDistOk(root, ["generate-types", "--strict", "--css", "src/styles.css"]);
		expect(read(root, "rainbowindex-env.d.ts")).not.toContain("string & {}");
	});
});

describe("preload-fonts", () => {
	it.each([
		["no fonts", '@source "./src/**/*.tsx";\n'],
		["a font from a CDN (google)", '@font { sans: "Inter" from google; }\n'],
	])("prints no links for a theme with %s", (_label, css) => {
		const root = testProject({ "src/app.css": css });
		const run = runDistOk(root, ["preload-fonts", "--css", "src/app.css"]);
		expect(run.stdout).toBe("");
		expect(run.printed()).toEqual(["[rainbowindex] No font preload links to generate."]);
	});
});

describe("scan", () => {
	it("prints the classes extracted from each file", () => {
		const out = runDistOk(testProject(APP), ["scan", "src/App.tsx"]).stdout;
		expect(out).toContain("src/App.tsx");
		expect(out).toContain("  flex");
		expect(out).toContain("  bg-theme-500");
	});

	it.each([
		["no file", [], "RI-1621", "scan requires at least one file or glob"],
		["a file that matches nothing", ["src/Nope.tsx"], "RI-1401", 'No files matched "src/Nope.tsx"'],
	])("stops, saying why, given %s", (_label, args, code, message) => {
		const run = runDistStatus(testProject(APP), ["scan", ...args]);
		// Exit 1, a stop, and not 70, a crash: said once, with its code.
		expect([run.status, run.printedCodes()]).toEqual([1, [code]]);
		expect(withCode(run.printed(), code)).toEqual([expect.stringContaining(message)]);
	});
});

describe("generate-tokens", () => {
	const THEME = entry(`${BRAND_COLOR}@breakpoint { sm: 40rem; }\n`);

	it("writes the token module and tokens.json", () => {
		const root = testProject({ "app.css": THEME });
		runDistOk(root, ["generate-tokens", "--css", "app.css"]);
		expect(read(root, "rainbowindex-tokens.ts")).toContain('"500": "var(--color-brand-500)"');
		expect(JSON.parse(read(root, "tokens.json")).breakpoint.sm).toEqual({
			$type: "dimension",
			$value: "40rem",
		});
	});

	it("follows -o: the module where it names, the JSON beside it", () => {
		const root = testProject({ "app.css": THEME });
		runDistOk(root, ["generate-tokens", "--css", "app.css", "-o", "gen/theme.ts"]);
		expect(existsSync(join(root, "gen/theme.ts"))).toBe(true);
		expect(existsSync(join(root, "gen/tokens.json"))).toBe(true);
	});
});
