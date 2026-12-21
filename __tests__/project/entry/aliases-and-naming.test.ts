/**
 * The entry an alias hides, and the ways a project says where its entry is: a
 * named `cssFile`, a fallback, a token file the entry does not reach.
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { RiCode } from "../../../src/diagnostics.js";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { createProjectShelf, nodeReading } from "../../../src/project/node/project.js";
import { compiledAs, declared } from "../../helpers/engine/compiled-css.js";
import { consoleFromHere } from "../../helpers/kit/console.js";
import { throwsDiagnostic, withCode } from "../../helpers/kit/diagnostics.js";
import { entryOnDisk, entryPathOf, findCSSEntry } from "../../helpers/engine/entry.js";
import { ADMIN_COLOR } from "../../helpers/fixtures/fixture-css.js";
import { compileStylesheet } from "../../helpers/engine/stylesheet.js";
import { entry, write } from "../../helpers/fs/test-project.js";
import { namedEntry, TSCONFIG_SRC_PATHS } from "../../helpers/fixtures/fixture-configs.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "./shapes.js";
import {
	expectAliasFix,
	expectAnswers,
	expectSecondEntry,
	projectSuite,
	ZEBRA_THEME,
} from "./surfaces.js";

const { root, build, postcssPass, writeBarrelProject, lintSession } = projectSuite();

/** rainbowindex.json naming the barrel the entry. */
const NAMED_BARREL = namedEntry("src/index.css");

/** A second theme, the admin palette's, as an entry of its own. */
const ADMIN_THEME = entry(ADMIN_COLOR);

describe("the entry an alias hides, and the ways a project says where it is", () => {
	// A1: the entry's token import goes through `@`, which only the bundler
	// knew. Read where the project declares it — tsconfig `paths`, rainbowindex
	// .json `aliases` — the barrel reaches its theme and is the entry everywhere;
	// named with `css`, it is the entry although its import stays unread. Those
	// shapes are rows of the entry model, which asks every surface of them; the
	// cases here are what no row says.

	/**
	 * RI-1041 about the entry's own import, written as an alias: where to declare
	 * it — and not `css`, which already names the file the import is in.
	 */
	function namesWhereToDeclare(message: string | undefined): void {
		expect(message).toContain('"@/styles/tokens.css"');
		expectAliasFix(message);
	}

	beforeEach(writeBarrelProject);

	it("named with `css`, its unread alias says where to declare it in a headless compile too", async () => {
		// A compile handed the entry's text reads no project, so no row asks it.
		const api = await compileStylesheet(ALIAS_BARREL, [], {
			cssPath: join(root(), "src/index.css"),
		});
		namesWhereToDeclare(withCode(api, "RI-1041")[0]);
	});

	it("an alias nothing declares, in a file the entry imports, names where to declare it", async () => {
		write(root(), "src/index.css", entry('@import "./styles/fonts.css";\n'));
		write(root(), "src/styles/fonts.css", '@import "@/fonts/inter.css";\n');
		rmSync(join(root(), "src/styles/tokens.css"));
		const fonts = join(root(), "src/styles/fonts.css");
		const built = await build();
		expect(built.value.cssFile).toBe(join(root(), "src/index.css"));
		const unread = withCode(built, "RI-1041")[0];
		expect(unread).toContain(`"@/fonts/inter.css" from "${fonts}"`);
		expectAliasFix(unread);
	});

	it("an alias that is declared and points where no file is names itself, rather than asking to be declared", async () => {
		// The typo: `token.css`, through the `@/*` the project declares.
		write(root(), "tsconfig.json", TSCONFIG_SRC_PATHS);
		write(root(), "src/index.css", '@import "@/styles/token.css";\nh1 {\n\tfont-size: 2rem;\n}\n');
		const barrel = join(root(), "src/index.css");
		const says = (message: string | undefined) => {
			expect(message).toContain('the alias "@/*"');
			expect(message).toContain(`declared in "${join(root(), "tsconfig.json")}"`);
			expect(message).toContain(
				`to "${join(root(), "src/styles/token.css")}", and no file is there`,
			);
			expect(message).not.toContain("declare the alias");
		};
		// The lookup passes the barrel over for the token file it meant: RI-1620,
		// from the command, the lint session and the barrel's own pass.
		const passedOver = await build();
		expect(passedOver.value.cssFile).toBe(join(root(), "src/styles/tokens.css"));
		says(withCode(passedOver, "RI-1620")[0]);
		says(withCode(lintSession(undefined, createProjectShelf()).diagnostics, "RI-1620")[0]);
		says(withCode(await postcssPass("src/index.css"), "RI-1620")[0]);
		// Named the entry, its compile says it of the import: RI-1041.
		write(root(), "rainbowindex.json", NAMED_BARREL);
		const named = await build();
		expect(named.value.cssFile).toBe(barrel);
		says(withCode(named, "RI-1041")[0]);
	});

	it("a scoped name no package answers is said to be either one", async () => {
		write(root(), "src/index.css", entry('@import "@styles/tokens.css";\n'));
		expect(withCode(await build(), "RI-1041")[0]).toContain(
			'install the package, or, if "@styles/tokens.css" is an alias, declare the alias where the compiler reads one',
		);
	});

	it("css-loader's `~` in front of a declared alias reads the alias", async () => {
		write(root(), "tsconfig.json", TSCONFIG_SRC_PATHS);
		write(
			root(),
			"src/index.css",
			'@import "~@/styles/tokens.css";\nh1 {\n\tfont-size: 2rem;\n}\n',
		);
		const { value, codes } = await build({ globs: ["src/**/*.tsx"] });
		expect(value.cssFile).toBe(join(root(), "src/index.css"));
		expect(declared(value.css, "color-brand-500")).not.toEqual([]);
		expect(codes).toEqual([]);
	});

	it("an app's own config holds its files, so a project it references lends it no `paths`", async () => {
		// apps/web includes its src and references packages/ui for the build;
		// TypeScript reads none of ui's options for web's files, and neither does
		// this: `@/styles/tokens.css` is unread, and the app's own token file is
		// the entry the walk finds.
		write(
			root(),
			"apps/web/tsconfig.json",
			'{ "include": ["src"], "references": [{ "path": "../../packages/ui" }] }\n',
		);
		write(root(), "apps/web/src/index.css", ALIAS_BARREL);
		write(root(), "apps/web/src/styles/tokens.css", ALIAS_TOKENS);
		write(root(), "apps/web/src/App.tsx", '<div className="bg-brand-500" />');
		write(
			root(),
			"packages/ui/tsconfig.json",
			'{ "compilerOptions": { "composite": true, "paths": { "@/*": ["./src/*"] } } }\n',
		);
		write(root(), "packages/ui/src/styles/tokens.css", "@color {\n\tui-only: 0.3 120;\n}\n");
		const web = join(root(), "apps/web");
		const { value, codes } = await build({ globs: ["src/**/*.tsx"] }, web);
		expect(value.cssFile).toBe(join(web, "src/styles/tokens.css"));
		expect(declared(value.css, "color-brand-500")).not.toEqual([]);
		expect(declared(value.css, "color-ui-only-500")).toEqual([]);
		expect(codes).toContain("RI-1620");
	});
});

describe("an entry the project names, beside a token file it does not reach", () => {
	// The barrel and its token file again, the alias declared nowhere: named,
	// the barrel is the entry as it stands, its import unread — and the token
	// file, a stylesheet it does not reach, is a second entry (RI-1619).
	beforeEach(writeBarrelProject);

	/** What the lint rules read for the project — its entry, and what the session reports. */
	const namedToTheLintRules = (css?: string) => ({
		entry: entryPathOf(
			nodeReading(root(), { named: css, namedBy: "the `css` option" }).project().lookup,
		),
		reported: lintSession(css).diagnostics,
	});

	it.each([
		[
			"--css",
			async () => {
				const { value, found } = await build({ cssFile: "src/index.css" });
				return { entry: value.cssFile, reported: found };
			},
		],
		["the lint rules' `css` option", async () => namedToTheLintRules("src/index.css")],
		[
			"`css` in rainbowindex.json, to build",
			async () => {
				write(root(), "rainbowindex.json", NAMED_BARREL);
				const { value, found } = await build();
				return { entry: value.cssFile, reported: found };
			},
		],
		[
			"`css` in rainbowindex.json, to the lint rules",
			async () => {
				write(root(), "rainbowindex.json", NAMED_BARREL);
				return namedToTheLintRules();
			},
		],
		[
			"`css` in rainbowindex.json, to the PostCSS plugin",
			async () => {
				write(root(), "rainbowindex.json", NAMED_BARREL);
				const pass = await postcssPass("src/index.css");
				return {
					entry: compiledAs(pass.css) === "entry" ? join(root(), "src/index.css") : null,
					reported: pass.warnings,
				};
			},
		],
	])(
		"named by %s, the barrel is the entry as it stands, and the token file beside it is reported",
		async (_how, read) => {
			const barrel = join(root(), "src/index.css");
			const { entry, reported } = await read();
			expect(entry).toBe(barrel);
			expectSecondEntry(reported, barrel, [join(root(), "src/styles/tokens.css")]);
		},
	);

	it("named, the entry is compared with the set's entries: not their partials, not their components", async () => {
		write(root(), "rainbowindex.json", NAMED_BARREL);
		write(root(), "src/styles/tokens.css", `@import "./radii.css";\n${ALIAS_TOKENS}`);
		write(root(), "src/styles/radii.css", "@rounded {\n\tpill: 99rem;\n}\n");
		write(root(), "src/admin/admin.css", ADMIN_THEME);
		write(
			root(),
			"src/admin/card.css",
			'@import "./admin.css";\n.card {\n\t@apply bg-admin-500;\n}\n',
		);
		const built = await build();
		expect(built.value.cssFile).toBe(join(root(), "src/index.css"));
		expectSecondEntry(built, join(root(), "src/index.css"), [
			join(root(), "src/admin/admin.css"),
			join(root(), "src/styles/tokens.css"),
		]);
		const [second] = withCode(built, "RI-1619");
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
			write(root(), named, entry(`@import "${tokens}";\n`));
			rmSync(join(root(), "src/index.css"));
			const { value, codes } = await build({ cssFile: named });
			expect(value.cssFile).toBe(join(root(), named));
			expect(declared(value.css, "color-brand-500")).not.toEqual([]);
			expect(codes).not.toContain("RI-1619");
		},
	);

	/** A project with one theme at `named` and another the walk finds, the barrel gone. */
	function twoThemes(named: string): void {
		rmSync(join(root(), "src/index.css"));
		rmSync(join(root(), "src/styles/tokens.css"));
		write(root(), named, ZEBRA_THEME);
		write(root(), "src/admin/admin.css", ADMIN_THEME);
	}

	it("named on a candidate path that settles the entry, the entry is compared with nothing the walk finds", async () => {
		// The walk is not read there, as it is not for the same file found there,
		// so a second theme only the walk finds is not named.
		const devConsole = consoleFromHere();
		twoThemes("src/app.css");
		const built = await build({ cssFile: "src/app.css" });
		expect(built.value.cssFile).toBe(join(root(), "src/app.css"));
		expect(withCode(built, "RI-1619")).toEqual([]);
		// Found there rather than named, it says the same.
		const found = entryOnDisk(root());
		expect(found.value).toBe(join(root(), "src/app.css"));
		expect(found.codes).toEqual([]);
		expect(withCode(devConsole.warns, "RI-1619")).toEqual([]);
	});

	it("named off the candidate paths, the entry is compared with what the walk finds", async () => {
		// The walk is read, as it is to find an entry there, and the second theme
		// it holds is named.
		twoThemes("lib/theme.css");
		const built = await build({ cssFile: "lib/theme.css" });
		expect(built.value.cssFile).toBe(join(root(), "lib/theme.css"));
		expectSecondEntry(built, join(root(), "lib/theme.css"), [join(root(), "src/admin/admin.css")]);
	});

	it("a flag beats `css`, which beats every candidate path and the walk", async () => {
		write(root(), "rainbowindex.json", namedEntry("src/styles/tokens.css"));
		write(root(), "src/app.css", entry());
		expect(entryOnDisk(root()).value).toBe(join(root(), "src/styles/tokens.css"));
		expect(entryOnDisk(root(), { named: "src/app.css" }).value).toBe(join(root(), "src/app.css"));
		expect(findCSSEntry(root(), createProjectShelf())).toBe(join(root(), "src/styles/tokens.css"));
	});

	it.each<[string, string, RiCode, RegExp]>([
		[
			"a `css` that names no file",
			namedEntry("src/gone.css"),
			"RI-1605",
			/CSS input file not found: .*gone\.css \(`css` in rainbowindex\.json\)/,
		],
		[
			"a `css` that names a folder",
			namedEntry("src"),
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
			write(root(), "rainbowindex.json", config);
			await expect(build()).rejects.toThrow(throwsDiagnostic(code, problem));
			await expect(postcssPass("src/index.css")).rejects.toThrow(throwsDiagnostic(code, problem));

			// A rule cannot stop anything: the lookup answers nothing, and the rules
			// have no session to validate against. Asked as one new process asks.
			const shelf = createProjectShelf();
			expect(findCSSEntry(root(), shelf)).toBeNull();
			expect(getProjectTheme({ cwd: root() }, shelf)).toBeNull();

			// Fixed, the entry is found again.
			rmSync(join(root(), "rainbowindex.json"));
			expect(findCSSEntry(root(), shelf)).toBe(join(root(), "src/styles/tokens.css"));
			expectAnswers(lintSession(undefined, shelf), "bg-brand-500");
		},
	);

	it("a rainbowindex.json that cannot be used stops a command where --css names the entry too, since its aliases are read either way", async () => {
		write(root(), "rainbowindex.json", '{ "aliases": { "@": "/absolute/src" } }\n');
		await expect(build({ cssFile: "src/index.css" })).rejects.toThrow(
			throwsDiagnostic("RI-1613", "absolute path"),
		);
		expect(getProjectTheme({ cwd: root(), css: "src/index.css" }, createProjectShelf())).toBeNull();
	});

	it("the lint rules' `css` option that names no file leaves them no session", async () => {
		expect(getProjectTheme({ cwd: root(), css: "src/gone.css" })).toBeNull();
	});
});
