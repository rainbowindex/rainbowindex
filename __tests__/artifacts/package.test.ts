/**
 * The package as a consumer installs it: the manifest's `style`, `exports` and
 * `bin`, and the built files they name — each entry's module and declarations,
 * and the stylesheets copied beside them — read after `pnpm build`. One block
 * per concern: the root's conditions, the subpath map, the copied stylesheets,
 * the declarations type-checked in a consumer, the preset through the bare
 * specifier a project writes, and the ESLint plugin through its built entry.
 */

import { existsSync } from "node:fs";
import { basename, join, posix } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { expectRules } from "../helpers/engine/compiled-css.js";
import { linkedConsumer } from "../helpers/checkout/dist.js";
import { BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { readRepoFile, repoFiles, repoPath } from "../helpers/checkout/repo.js";
import { shippedThemes } from "../helpers/engine/shipped-styles.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry, testProject } from "../helpers/fs/test-project.js";
import { typecheck } from "../helpers/fs/typecheck.js";

/** Every bundler this package ships a plugin entry for, each a thin re-export of the unplugin instance. */
const BUNDLER_ENTRIES = ["unplugin", "rollup", "webpack", "rspack", "esbuild", "farm"] as const;

/** The built entries the root and the binary ship: `.` under its conditions, and `bin`. */
const UNTYPED = new Set(["index", "browser", "cli"]);

/**
 * Every other entry tsup builds (`src/entries/<name>.ts` → `dist/<name>.mjs`):
 * each ships at `./<name>`, a module and its declarations. Read off the folder,
 * so a new entry with no `exports` entry fails here rather than at a user's
 * install.
 */
const TYPED_ENTRIES: readonly string[] = repoFiles("*.ts", { under: "src/entries" })
	.map((path) => basename(path, ".ts"))
	.filter((name) => !UNTYPED.has(name));

/** The package's manifest, as far as these cases read it: every field they read, they assert. */
interface Manifest {
	readonly style: string;
	readonly exports: Readonly<Record<string, string | { readonly types?: string }>> & {
		readonly ".": {
			readonly style: string;
			readonly types: { readonly browser: string; readonly default: string };
			readonly default: string;
		};
	};
	readonly bin: { readonly rainbowindex: string };
}

const PKG = JSON.parse(readRepoFile("package.json")) as Manifest;

/** Whether the build left `rel` in the checkout. */
const built = (rel: string): boolean => existsSync(repoPath(rel));

describe("the root entry", () => {
	it("orders the root conditions so types and the browser build are found first", () => {
		expect(PKG.style).toBe("./dist/index.css");
		expect(PKG.exports["."].style).toBe("./dist/index.css");
		// "types" must precede every JS condition so TypeScript always finds declarations;
		// "browser" must precede "node"/"default" so bundlers pick the browser build.
		expect(Object.keys(PKG.exports["."])).toEqual(["types", "style", "browser", "node", "default"]);
		// A browser build is told what `browser.mjs` exports, not what the Node
		// entry does: `compileProject` and `createCompiler` are not in it.
		expect(PKG.exports["."].types).toEqual({
			browser: "./dist/browser.d.ts",
			default: "./dist/index.d.ts",
		});
		expect(built("dist/browser.d.ts")).toBe(true);
		expect(PKG.exports["."].default).toBe("./dist/index.mjs");
		expect(built("dist/index.mjs")).toBe(true);
	});

	it("runs the CLI from the built bundle", () => {
		expect(PKG.bin.rainbowindex).toBe("dist/cli.mjs");
		expect(built("dist/cli.mjs")).toBe(true);
	});
});

describe("the subpath map", () => {
	it("counts every bundler adapter among the typed entries", () => {
		expect(TYPED_ENTRIES).toEqual(expect.arrayContaining([...BUNDLER_ENTRIES]));
	});

	it.each(TYPED_ENTRIES)("ships ./%s as a built module and its declarations", (name) => {
		expect(PKG.exports[`./${name}`]).toEqual({
			types: `./dist/${name}.d.ts`,
			default: `./dist/${name}.mjs`,
		});
		expect(built(`dist/${name}.mjs`)).toBe(true);
	});

	it("exports the stylesheets, and nothing it does not list", () => {
		expect(PKG.exports["./index.css"]).toBe("./dist/index.css");
		expect(PKG.exports["./tailwind.css"]).toBe("./dist/tailwind.css");
		// A wildcard, so a new theme file needs no `exports` edit. The test that
		// a theme is complete lives in themes.test.ts; this only pins the route.
		expect(PKG.exports["./themes/*.css"]).toBe("./dist/themes/*.css");
		expect(Object.keys(PKG.exports).sort()).toEqual(
			[
				".",
				"./index.css",
				"./package.json",
				"./tailwind.css",
				"./themes/*.css",
				...TYPED_ENTRIES.map((name) => `./${name}`),
			].sort(),
		);
		expect(built("dist/index.css")).toBe(true);
	});
});

/** Every stylesheet the package ships, by its path under `src/styles/`, which tsup copies to `dist/` whole. */
const STYLESHEETS = repoFiles("**/*.css", { under: "src/styles" }).map((path) =>
	path.slice("src/styles/".length),
);

/** The stylesheets `file` (under `src/styles/`) imports by a relative path, and the ones those import. */
function importedBy(file: string): string[] {
	return [...readRepoFile(`src/styles/${file}`).matchAll(/^@import "(\.\.?\/[^"]+)";/gm)]
		.map(([, specifier]) => posix.join(posix.dirname(file), specifier))
		.flatMap((imported) => [imported, ...importedBy(imported)]);
}

describe("the copied stylesheets", () => {
	// Copied, not bundled, so nothing but this compares them with what shipped:
	// a tsup `onSuccess` that stopped copying one would ship it stale, or not at
	// all, and every other test reads `src/styles/` directly. No `exports` entry
	// names the files a theme imports (`controls.css`, `page.css`) or the ones
	// those import in turn (`controls/*.css`), so a copy that left one behind
	// would fail only at a user's build, as a theme whose import resolves to
	// nothing.
	const reached = [...new Set(shippedThemes().flatMap((name) => importedBy(`themes/${name}`)))];

	it("are the preset, every theme, and every file a theme reaches by import", () => {
		expect(reached).toEqual(
			expect.arrayContaining(["controls.css", "page.css", "controls/states.css"]),
		);
		expect(STYLESHEETS).toEqual(
			expect.arrayContaining([
				"index.css",
				"tailwind.css",
				...shippedThemes().map((name) => `themes/${name}`),
				...reached,
			]),
		);
	});

	it.each(STYLESHEETS)("ships %s as it is written", (file) => {
		expect(readRepoFile(`dist/${file}`)).toBe(readRepoFile(`src/styles/${file}`));
	});
});

describe("the declarations, in a consumer", () => {
	/**
	 * The shipped declarations, the way a consumer that checks them reads them.
	 *
	 * Every other test compiles against `src/`, so nothing else sees what the
	 * declaration bundler wrote. `rainbowindex/farm` shipped a `.d.ts` naming
	 * `JsPlugin`, a type from `@farmfe/core`, without importing it, because that
	 * optional peer of unplugin is not installed where the declarations are
	 * built. With `skipLibCheck` off that is an error inside this package; with
	 * it on, `farm()` silently returned `any`.
	 *
	 * The consumer stands in for a Farm user: `@farmfe/core` is mapped to a stub
	 * with the two types unplugin imports from it. Errors inside third-party
	 * declarations — unplugin names bundlers this project does not install — are
	 * not this package's, so only diagnostics outside `node_modules` count.
	 */
	it("type-checks every typed entry in a consumer with skipLibCheck off", () => {
		const typed = Object.entries(PKG.exports)
			.filter(([, target]) => typeof target === "object" && target.types !== undefined)
			.map(([subpath]) => `rainbowindex${subpath.slice(1)}`);
		expect(typed).toContain("rainbowindex/farm");

		const project = linkedConsumer({
			"farm-core.d.ts":
				"export interface JsPlugin { name: string }\nexport interface CompilationContext { root: string }\n",
			"consumer.ts": [
				...typed.map((specifier, i) => `import * as entry${i} from "${specifier}";`),
				`export const entries = [${typed.map((_, i) => `entry${i}`).join(", ")}];`,
				// A plugin typed `any` would accept this, and leave the directive unused.
				...BUNDLER_ENTRIES.filter((bundler) => bundler !== "unplugin").flatMap((bundler) => [
					`// @ts-expect-error the ${bundler} adapter returns a plugin`,
					`export const ${bundler}Plugin: number = entry${typed.indexOf(`rainbowindex/${bundler}`)}.default();`,
				]),
			].join("\n"),
		});

		const errors = typecheck(
			[join(project, "consumer.ts")],
			{
				module: "Preserve",
				moduleResolution: "Bundler",
				target: "ES2022",
				strict: true,
				noEmit: true,
				skipLibCheck: false,
				types: [],
				paths: { "@farmfe/core": [join(project, "farm-core.d.ts")] },
			},
			{ ignore: (fileName) => fileName.includes("/node_modules/") },
		);
		expect(errors).toEqual([]);
	});
});

describe("the preset, through the specifier a project writes", () => {
	/**
	 * `rainbowindex/tailwind.css` resolves through the package `exports` map to
	 * `dist/tailwind.css`, so only a suite that builds first can exercise it —
	 * which is why this lives here and not beside the golden fixture, whose
	 * `input.css` reaches `src/styles/` by relative path instead. That none of
	 * its directive text or commentary survives is the CLI's case
	 * (cli-quickstart.test.ts), which compiles the same specifier.
	 */
	const PRESET_CLASSES = [
		"sm:flex",
		"text-lg",
		"font-bold",
		"shadow-md",
		"rounded-lg",
		"rounded",
		"leading-none",
		"animate-spin",
		"inset-shadow-sm",
		"drop-shadow-md",
		"text-shadow-lg",
		"bg-red-500",
	];

	it("resolves and inlines it: each class the preset alone defines has its rule", async () => {
		// Resolve the way a consumer does — through a linked package in
		// node_modules — rather than through Node's self-reference, which keys
		// off this package.json's own `name` and so passes whether or not the
		// package resolves for anyone else.
		const project = linkedConsumer();
		const result = await compileStylesheet(
			entry('@import "rainbowindex/tailwind.css";'),
			PRESET_CLASSES,
			// Anchors bare-specifier resolution inside the fake consumer. The file
			// need not exist; only its directory is used.
			{ cssPath: join(project, "entry.css") },
		);

		expect(result.warnings).toEqual([]);
		// `rounded` reads the preset's DEFAULT radius, and without the borders.ts
		// change it would silently resolve to nothing.
		expectRules(result.css, PRESET_CLASSES);
	});
});

describe("the ESLint plugin, built", () => {
	/**
	 * The lint rules through the *shipped* entry, in a real ESLint.
	 *
	 * The rule logic is covered against `src/` by RuleTester in
	 * `__tests__/integrations/lint-rules.test.ts`. What only a built package can answer
	 * is whether `rainbowindex/eslint` resolves, whether the bundle kept the
	 * plugin shape flat config reads, and whether the rules still find a CSS
	 * entry once they are running out of `dist/` rather than out of the source
	 * tree.
	 */
	it("lints with the built rainbowindex/eslint plugin", async () => {
		const [{ Linter }, plugin] = await Promise.all([
			import("eslint"),
			import(pathToFileURL(repoPath("dist/eslint.mjs")).href) as Promise<{
				default: { rules: Record<string, unknown> };
			}>,
		]);

		const project = testProject({
			"index.css": BRAND_THEME,
		});

		const lint = (code: string, rule: string): string[] =>
			new Linter()
				.verify(
					code,
					{
						// Flat config matches by pattern; the default set is JS only,
						// and this fixture is a .tsx so JSX parses.
						files: ["**/*.tsx"],
						plugins: { rainbowindex: plugin.default as never },
						languageOptions: {
							ecmaVersion: 2022,
							sourceType: "module",
							parserOptions: { ecmaFeatures: { jsx: true } },
						},
						rules: { [`rainbowindex/${rule}`]: ["error", { cwd: project }] },
					},
					"a.tsx",
				)
				.map((message) => message.message);

		expect(lint(`const a = <div className="flex bg-brand-500" />;`, "no-unknown-class")).toEqual(
			[],
		);
		expect(lint(`const a = <div className="flex felx" />;`, "no-unknown-class")).toEqual([
			'Unknown utility "felx". "felx" compiles to nothing. Use "flex".',
		]);
		expect(lint(`const a = <div className="px-2 px-4" />;`, "no-conflicting-classes")).toEqual([
			'"px-2" is overridden by "px-4" in the same class string, so it has no effect.',
		]);
		// Separate arguments are what ri() is for; only one string is analyzed.
		expect(lint(`const a = ri("px-2", "px-4");`, "no-conflicting-classes")).toEqual([]);
	});
});
