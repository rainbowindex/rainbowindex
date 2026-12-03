import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { compileProject } from "../../src/compile/index.js";
import { messagesOf } from "../helpers/diagnostics.js";
import { linkedConsumer } from "../helpers/dist.js";
import { BRAND_THEME } from "../helpers/fixture-css.js";
import { readRepoFile, repoPath } from "../helpers/repo.js";
import { KEEP_FONTS } from "../helpers/stylesheet.js";
import { entry, testProject } from "../helpers/test-project.js";
import { typecheck } from "../helpers/typecheck.js";
import { shippedThemes } from "../helpers/workspace.js";

/**
 * Every bundler this package ships a plugin entry for.
 *
 * Kept as a list rather than inlined into the assertions so adding a bundler is
 * one edit here and one new file in `src/entries/` — and so the failure when someone
 * forgets the `exports` entry names which bundler.
 */
const BUNDLER_ENTRIES = ["unplugin", "rollup", "webpack", "rspack", "esbuild", "farm"] as const;

/** Every subpath that ships a module and its declarations, each `./dist/<name>.mjs` and `.d.ts`. */
const TYPED_ENTRIES = ["editor", "vite", "oxlint", "eslint", "recipe", ...BUNDLER_ENTRIES] as const;

/** The package's manifest, as far as these cases read it. */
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

describe("package entrypoints", () => {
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

	// Each typed entry, the bundler adapters among them. An adapter is a thin
	// re-export of one property of the unplugin instance, so the risk is not
	// that one is wrong — it is that a new bundler gets a `src/entries/*.ts`
	// file and no `exports` entry, which fails at a user's install rather
	// than here.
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

	it("runs the CLI from the built bundle", () => {
		expect(PKG.bin.rainbowindex).toBe("dist/cli.mjs");
		expect(built("dist/cli.mjs")).toBe(true);
	});

	it("copies the preset as it is written", () => {
		// The preset is copied, not bundled, so nothing but this compares the two
		// files: a tsup `onSuccess` that stops copying would otherwise ship a
		// stale preset, or none, and every other test reads `src/` directly.
		expect(readRepoFile("dist/tailwind.css")).toBe(readRepoFile("src/styles/tailwind.css"));
	});

	// Same reasoning for the themes, which tsup copies as a directory: a theme
	// added to src/ and not copied would resolve to nothing at a user's
	// `@import`, and every other test reads `src/styles/themes/` directly.
	it.each(shippedThemes())("copies the theme %s as it is written", (name) => {
		expect(readRepoFile(`dist/themes/${name}`)).toBe(readRepoFile(`src/styles/themes/${name}`));
	});

	// And for the files every theme imports, beside `themes/` rather than in it
	// (`controls.css`, `page.css`): no `exports` entry names them, so a copy that
	// left one behind would fail only at a user's build, as a theme whose import
	// resolves to nothing.
	const themeImports = [
		...new Set(
			shippedThemes().flatMap((name) =>
				[...readRepoFile(`src/styles/themes/${name}`).matchAll(/^@import "\.\.\/([^"]+)";/gm)].map(
					([, file]) => file,
				),
			),
		),
	];
	it("finds the files the themes import", () => {
		expect(themeImports).toEqual(expect.arrayContaining(["controls.css", "page.css"]));
	});
	it.each(themeImports)("copies %s, which the themes import, as it is written", (file) => {
		expect(readRepoFile(`dist/${file}`)).toBe(readRepoFile(`src/styles/${file}`));
	});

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

	/**
	 * The specifier a real project writes. It resolves through the package
	 * `exports` map to `dist/tailwind.css`, so only a suite that builds first can
	 * exercise it — which is why this lives here and not beside the golden
	 * fixture, whose `input.css` reaches `src/styles/` by relative path instead.
	 */
	/** Classes the preset alone defines, a variant among them. */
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

	/** A class's selector, its variant's colon escaped. */
	const ruleOf = (name: string): string => `.${name.replaceAll(":", "\\:")}`;

	it("resolves and inlines the bare `rainbowindex/tailwind.css` specifier", async () => {
		// Resolve the way a consumer does — through a linked package in
		// node_modules — rather than through Node's self-reference, which keys
		// off this package.json's own `name` and so passes whether or not the
		// package resolves for anyone else.
		const project = linkedConsumer();

		const result = await compileProject({
			css: entry('@import "rainbowindex/tailwind.css";'),
			// Anchors bare-specifier resolution inside the fake consumer. The
			// file need not exist; only its directory is used.
			cssPath: join(project, "entry.css"),
			classNames: PRESET_CLASSES,
			resolveFonts: KEEP_FONTS,
		});

		expect(messagesOf(result)).toEqual([]);
		// Each class has its rule; `rounded` reads the preset's DEFAULT radius, and
		// without the borders.ts change it would silently resolve to nothing. That
		// no directive text survives is the CLI path's to show
		// (cli-quickstart.test.ts), which reads the same preset.
		for (const name of PRESET_CLASSES) expect(result.css, name).toContain(`${ruleOf(name)} {`);

		// Nor its commentary. The preset is nothing *but* directives and section
		// headings, so before package imports were stripped it contributed only
		// its headings — 4.3 KB of "Corner radii — DEFAULT is what bare `rounded`
		// reads", addressed to someone reading src/styles/tailwind.css. Asserted
		// on a phrase from the file rather than on a byte count, which would
		// re-fail on every unrelated edit to the preset.
		expect(result.css).not.toContain("GENERATED by scripts/generate-preset.mjs");
		expect(result.css).not.toContain("one block per family");
		// The comments that remain are the engine's own section markers, which
		// the compiler writes and the preflight opt-out removes. Pinned so
		// "strip package comments" cannot quietly grow into "strip everything".
		expect(result.css).toContain("/* preflight:");
	});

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
