/**
 * The entry an alias hides, and the ways a project says where its entry is: a
 * named `cssFile`, a fallback, a token file the entry does not reach. The setup
 * and the history of the lookup are surfaces.ts's.
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { compileProject } from "../../../src/compile/index.js";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { nodeReading } from "../../../src/project/project.js";
import { findCSSEntry } from "../../helpers/entry-kind.js";
import { entryOnDisk, entryPathOf } from "../../helpers/entry-lookup.js";
import { DISCARD } from "../../../src/report.js";
import { captureTerminal, consoleFromHere } from "../../helpers/console.js";
import type { RiCode } from "../../../src/diagnostics.js";
import { codesOf, throwsDiagnostic, withCode } from "../../helpers/diagnostics.js";
import { ACTIVATE, read, testProject, write, entry } from "../../helpers/test-project.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "../entry-model.shapes.js";
import { asANewProcess, expectAliasFix, expectSecondEntry, surfacesOf, THEME } from "./surfaces.js";

const out = captureTerminal();

let root: string;

beforeEach(() => {
	root = testProject({}, { perTest: true });
});

const { printed, runBuild, postcssPass, writeBarrelProject } = surfacesOf(() => root, out);

describe("the entry an alias hides, and the ways a project says where it is", () => {
	// A1: the entry's token import goes through `@`, which only the bundler
	// knew. Read where the project declares it — tsconfig `paths`, rainbowindex
	// .json `aliases` — the barrel reaches its theme and is the entry everywhere;
	// named with `css`, it is the entry although its import stays unread.

	/**
	 * RI-1041 about the entry's own import, written as an alias: where to declare
	 * it — and not `css`, which already names the file the import is in.
	 */
	function namesWhereToDeclare(message: string | undefined): void {
		expect(message).toContain('"@/styles/tokens.css"');
		expectAliasFix(message);
	}

	beforeEach(writeBarrelProject);

	// Read through tsconfig `paths` or rainbowindex.json `aliases`, or named with
	// `css` and its import left unread, the barrel is a row of the entry-model
	// table, which asks every surface — the lookups, `build`, each PostCSS pass,
	// the lint session — the same questions. The cases here are what no row
	// says.

	it("named with `css`, its unread alias says where to declare it in a headless compile too", async () => {
		// `compileProject` reads no project, so the table's row "a barrel whose
		// token import goes through an alias nothing declares, named the entry by
		// `css`" does not ask it.
		const api = await compileProject({ css: ALIAS_BARREL, cssPath: join(root, "src/index.css") });
		namesWhereToDeclare(withCode(api, "RI-1041")[0]);
	});

	it("an alias nothing declares, in a file the entry imports, names where to declare it", async () => {
		write(root, "src/index.css", entry('@import "./styles/fonts.css";\n'));
		write(root, "src/styles/fonts.css", '@import "@/fonts/inter.css";\n');
		rmSync(join(root, "src/styles/tokens.css"));
		const fonts = join(root, "src/styles/fonts.css");
		const build = await runBuild();
		expect(build.cssFile).toBe(join(root, "src/index.css"));
		const unread = withCode(printed(), "RI-1041")[0];
		expect(unread).toContain(`"@/fonts/inter.css" from "${fonts}"`);
		expectAliasFix(unread);
	});

	it("an alias that is declared and points where no file is names itself, rather than asking to be declared", async () => {
		// The typo: `token.css`, through the `@/*` the project declares.
		write(root, "tsconfig.json", '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }\n');
		write(root, "src/index.css", '@import "@/styles/token.css";\nh1 {\n\tfont-size: 2rem;\n}\n');
		const barrel = join(root, "src/index.css");
		const says = (message: string | undefined) => {
			expect(message).toContain('the alias "@/*"');
			expect(message).toContain(`declared in "${join(root, "tsconfig.json")}"`);
			expect(message).toContain(`to "${join(root, "src/styles/token.css")}", and no file is there`);
			expect(message).not.toContain("declare the alias");
		};
		// The lookup passes the barrel over for the token file it meant: RI-1620,
		// from the command, the lint session and the barrel's own pass.
		expect((await runBuild()).cssFile).toBe(join(root, "src/styles/tokens.css"));
		says(withCode(printed(), "RI-1620")[0]);
		asANewProcess();
		const session = getProjectTheme({ cwd: root });
		says(withCode(session?.diagnostics ?? [], "RI-1620")[0]);
		says(withCode(await postcssPass(read(root, "src/index.css"), barrel), "RI-1620")[0]);
		// Named the entry, its compile says it of the import: RI-1041.
		write(root, "rainbowindex.json", '{ "css": "src/index.css" }\n');
		expect((await runBuild()).cssFile).toBe(barrel);
		says(withCode(printed(), "RI-1041")[0]);
	});

	it("a scoped name no package answers is said to be either one", async () => {
		write(root, "src/index.css", entry('@import "@styles/tokens.css";\n'));
		await runBuild();
		expect(withCode(printed(), "RI-1041")[0]).toContain(
			'install the package, or, if "@styles/tokens.css" is an alias, declare the alias where the compiler reads one',
		);
	});

	it("css-loader's `~` in front of a declared alias reads the alias", async () => {
		write(root, "tsconfig.json", '{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }\n');
		write(root, "src/index.css", '@import "~@/styles/tokens.css";\nh1 {\n\tfont-size: 2rem;\n}\n');
		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.cssFile).toBe(join(root, "src/index.css"));
		expect(build.css).toContain("--color-brand-500:");
		expect(codesOf(printed())).toEqual([]);
	});

	it("an app's own config holds its files, so a project it references lends it no `paths`", async () => {
		// apps/web includes its src and references packages/ui for the build;
		// TypeScript reads none of ui's options for web's files, and neither does
		// this: `@/styles/tokens.css` is unread, and the app's own token file is
		// the entry the walk finds.
		write(
			root,
			"apps/web/tsconfig.json",
			'{ "include": ["src"], "references": [{ "path": "../../packages/ui" }] }\n',
		);
		write(
			root,
			"apps/web/src/index.css",
			'@import "@/styles/tokens.css";\nh1 {\n\tfont-size: 2rem;\n}\n',
		);
		write(root, "apps/web/src/styles/tokens.css", ALIAS_TOKENS);
		write(root, "apps/web/src/App.tsx", '<div className="bg-brand-500" />');
		write(
			root,
			"packages/ui/tsconfig.json",
			'{ "compilerOptions": { "composite": true, "paths": { "@/*": ["./src/*"] } } }\n',
		);
		write(root, "packages/ui/src/styles/tokens.css", "@color {\n\tui-only: 0.3 120;\n}\n");
		const web = join(root, "apps/web");
		const build = await runBuild({ globs: ["src/**/*.tsx"] }, web);
		expect(build.cssFile).toBe(join(web, "src/styles/tokens.css"));
		expect(build.css).toContain("--color-brand-500:");
		expect(build.css).not.toContain("--color-ui-only-500:");
		expect(codesOf(printed())).toContain("RI-1620");
	});
});

describe("an entry the project names, beside a token file it does not reach", () => {
	// The barrel and its token file again, the alias declared nowhere: named,
	// the barrel is the entry as it stands, its import unread — and the token
	// file, a stylesheet it does not reach, is a second entry (RI-1619).
	beforeEach(writeBarrelProject);

	/** What the lint rules' session for the project reports, and its entry. */
	const lintSession = (css?: string) => {
		const session = getProjectTheme({ cwd: root, css });
		return {
			entry: entryPathOf(
				nodeReading(root, { named: css, namedBy: "the `css` option" }).project().lookup,
			),
			reported: session?.diagnostics.map((found) => found.message) ?? [],
		};
	};

	it.each([
		[
			"--css",
			async () => ({
				entry: (await runBuild({ cssFile: "src/index.css" })).cssFile,
				reported: printed(),
			}),
		],
		["the lint rules' `css` option", async () => lintSession("src/index.css")],
		[
			"`css` in rainbowindex.json, to build",
			async () => {
				write(root, "rainbowindex.json", '{ "css": "src/index.css" }\n');
				return {
					entry: (await runBuild()).cssFile,
					reported: printed(),
				};
			},
		],
		[
			"`css` in rainbowindex.json, to the lint rules",
			async () => {
				write(root, "rainbowindex.json", '{ "css": "src/index.css" }\n');
				return lintSession();
			},
		],
		[
			"`css` in rainbowindex.json, to the PostCSS plugin",
			async () => {
				write(root, "rainbowindex.json", '{ "css": "src/index.css" }\n');
				const from = join(root, "src/index.css");
				const pass = await postcssPass(ALIAS_BARREL, from);
				return {
					entry: pass.css.includes("box-sizing") ? from : null,
					reported: pass.warnings,
				};
			},
		],
	])(
		"named by %s, the barrel is the entry as it stands, and the token file beside it is reported",
		async (_how, read) => {
			const barrel = join(root, "src/index.css");
			const { entry, reported } = await read();
			expect(entry).toBe(barrel);
			expectSecondEntry(reported, barrel, [join(root, "src/styles/tokens.css")]);
		},
	);

	it("named, the entry is compared with the set's entries: not their partials, not their components", async () => {
		write(root, "rainbowindex.json", '{ "css": "src/index.css" }\n');
		write(root, "src/styles/tokens.css", `@import "./radii.css";\n${ALIAS_TOKENS}`);
		write(root, "src/styles/radii.css", "@rounded {\n\tpill: 99rem;\n}\n");
		write(root, "src/admin/admin.css", entry("@color {\n\tadmin: 0.2 30;\n}\n"));
		write(
			root,
			"src/admin/card.css",
			'@import "./admin.css";\n.card {\n\t@apply bg-admin-500;\n}\n',
		);
		expect((await runBuild()).cssFile).toBe(join(root, "src/index.css"));
		expectSecondEntry(printed(), join(root, "src/index.css"), [
			join(root, "src/admin/admin.css"),
			join(root, "src/styles/tokens.css"),
		]);
		const [second] = withCode(printed(), "RI-1619");
		expect(second, "a partial of a second entry is not one").not.toContain("radii.css");
		expect(second, "nor is a component of one").not.toContain("card.css");
	});

	it.each([
		["the walk finds", "src/theme.css", "./styles/tokens.css"],
		// A hidden folder, which the walk never enters: what the entry reaches is
		// read from the named file itself.
		["the walk does not reach", ".storybook/theme.css", "../src/styles/tokens.css"],
	])(
		"named where %s, an entry that reaches the token file leaves nothing to report",
		async (_where, named, tokens) => {
			write(root, named, `${ACTIVATE}@import "${tokens}";\n`);
			rmSync(join(root, "src/index.css"));
			const build = await runBuild({ cssFile: named });
			expect(build.cssFile).toBe(join(root, named));
			expect(build.css).toContain("--color-brand-500:");
			expect(codesOf(printed())).not.toContain("RI-1619");
		},
	);

	/** A project with one theme at `named` and another the walk finds, the barrel gone. */
	function twoThemes(named: string): void {
		rmSync(join(root, "src/index.css"));
		rmSync(join(root, "src/styles/tokens.css"));
		write(root, named, THEME);
		write(root, "src/admin/admin.css", entry("@color {\n\tadmin: 0.2 30;\n}\n"));
	}

	it("named on a candidate path that settles the entry, the entry is compared with nothing the walk finds", async () => {
		// The walk is not read there, as it is not for the same file found there,
		// so a second theme only the walk finds is not named.
		const devConsole = consoleFromHere();
		twoThemes("src/app.css");
		expect((await runBuild({ cssFile: "src/app.css" })).cssFile).toBe(join(root, "src/app.css"));
		expect(withCode(printed(), "RI-1619")).toEqual([]);
		// Found there rather than named, it says the same.
		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "src/app.css"));
		expect(withCode(devConsole.warns, "RI-1619")).toEqual([]);
	});

	it("named off the candidate paths, the entry is compared with what the walk finds", async () => {
		// The walk is read, as it is to find an entry there, and the second theme
		// it holds is named.
		twoThemes("lib/theme.css");
		expect((await runBuild({ cssFile: "lib/theme.css" })).cssFile).toBe(
			join(root, "lib/theme.css"),
		);
		expectSecondEntry(printed(), join(root, "lib/theme.css"), [join(root, "src/admin/admin.css")]);
	});

	it("a flag beats `css`, which beats every candidate path and the walk", async () => {
		write(root, "rainbowindex.json", '{ "css": "src/styles/tokens.css" }\n');
		write(root, "src/app.css", ACTIVATE);
		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "src/styles/tokens.css"));
		expect(entryOnDisk(root, DISCARD, { named: "src/app.css" })).toBe(join(root, "src/app.css"));
		asANewProcess();
		expect(findCSSEntry(root)).toBe(join(root, "src/styles/tokens.css"));
	});

	it.each<[string, string, RiCode, RegExp]>([
		[
			"a `css` that names no file",
			'{ "css": "src/gone.css" }\n',
			"RI-1605",
			/CSS input file not found: .*gone\.css \(`css` in rainbowindex\.json\)/,
		],
		[
			"a `css` that names a folder",
			'{ "css": "src" }\n',
			"RI-1605",
			/CSS input file not found: .*src \(`css` in rainbowindex\.json\)/,
		],
		["a rainbowindex.json that is not JSON", "{ not json\n", "RI-1613", /rainbowindex\.json/],
		[
			"a rainbowindex.json with an absolute alias",
			'{ "aliases": { "@": "/absolute/src" } }\n',
			"RI-1613",
			/absolute path/,
		],
	])(
		"%s stops every command, and the lint session says why rather than going quiet",
		async (_what, config, code, problem) => {
			write(root, "rainbowindex.json", config);
			await expect(runBuild()).rejects.toThrow(throwsDiagnostic(code, problem));
			await expect(postcssPass(ALIAS_BARREL, join(root, "src/index.css"))).rejects.toThrow(
				throwsDiagnostic(code, problem),
			);

			// A rule cannot stop anything: the lookup answers nothing, and the rules
			// have no session to validate against.
			asANewProcess();
			expect(findCSSEntry(root)).toBeNull();
			expect(getProjectTheme({ cwd: root })).toBeNull();

			// Fixed, the entry is found again.
			rmSync(join(root, "rainbowindex.json"));
			expect(findCSSEntry(root)).toBe(join(root, "src/styles/tokens.css"));
			expect(getProjectTheme({ cwd: root })).not.toBeNull();
		},
	);

	it("a rainbowindex.json that cannot be used stops a command where --css names the entry too, since its aliases are read either way", async () => {
		write(root, "rainbowindex.json", '{ "aliases": { "@": "/absolute/src" } }\n');
		await expect(runBuild({ cssFile: "src/index.css" })).rejects.toThrow(
			throwsDiagnostic("RI-1613", "absolute path"),
		);
		asANewProcess();
		expect(getProjectTheme({ cwd: root, css: "src/index.css" })).toBeNull();
	});

	it("the lint rules' `css` option that names no file leaves them no session", async () => {
		expect(getProjectTheme({ cwd: root, css: "src/gone.css" })).toBeNull();
	});
});
