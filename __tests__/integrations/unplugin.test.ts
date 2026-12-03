/**
 * The unplugin adapter, through four real bundlers.
 *
 * The assertion is the bug the snapshot exists to fix, not the presence of a
 * virtual module. No text scale ships, so `text-rollup` only becomes a *size*
 * once a theme declares it; with no theme published `ri()` reads it as a color,
 * decides it conflicts with `text-white`, and returns just `text-white`. So a
 * bundle where `ri("text-rollup text-white")` keeps both classes is a bundle
 * that received the project's theme, and one where it keeps one did not.
 *
 * Each bundler really runs, over a real temporary project with this checkout
 * installed in it (helpers/dist.ts, `linkedConsumer`), and the output is
 * really executed. A mock of a bundler's plugin API would assert that this
 * repository's idea of Webpack matches itself. The bundlers are one table, so
 * every case runs through each of them.
 *
 * The plugin under test is `src/`'s, but what the bundle imports from
 * `rainbowindex` — `ri()`, `recipe()`, and the `publishSnapshot` the snapshot
 * module calls — is the built package's, which `pnpm test` does not build: the
 * suite runs only on a build as new as `src/`, and says so when there is none.
 *
 * `rainbowindex` stays external in every build: the bundle and its snapshot
 * module then import the same module instance, which is the point —
 * `publishSnapshot` writes into shared module state, and a second copy would
 * publish into a theme nobody reads. That state outlives a case, so every case
 * builds its own project around a size named after its bundler and case. A bundle that
 * publishes nothing cannot pass on a theme an earlier case left behind, and
 * each case passes alone and in any order.
 */

import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
	type RainbowIndexUnpluginOptions,
	unplugin,
	unpluginFactory,
} from "../../src/integrations/unplugin.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";
import { describeOnBuild, linkedConsumer } from "../helpers/dist.js";
import { testProject, write } from "../helpers/test-project.js";
import { BRAND_COLOR, BRAND_THEME } from "../helpers/fixture-css.js";
import { unpluginSnapshot } from "./integration-readers.js";

interface Project {
	/** The app's folder: the bundler's root and context. */
	root: string;
	entry: string;
	/** Beside the app rather than in it, so this repository still resolves `rainbowindex`. */
	out: string;
}

/**
 * An app of its own for one bundler, in the running test's own project: every
 * bundle keeps `rainbowindex` external, so the project has the checkout
 * installed, and both the bundle and the test resolve the one module through
 * it.
 *
 * Its package.json declares `"sideEffects": false`, as apps tuned for
 * tree-shaking do. Webpack and Rspack read that field for the virtual snapshot
 * module as well, because unplugin writes it under the app's folder, and a
 * module declared free of side effects that no binding is imported from is
 * dropped from the bundle.
 */
function project(bundler: string): Project {
	const base = linkedConsumer(
		{
			[`${bundler}/package.json`]: JSON.stringify({
				name: `app-${bundler}`,
				private: true,
				sideEffects: false,
			}),
			[`${bundler}/styles.css`]: `@import "rainbowindex/index.css";\n\n@text {\n\t${bundler}: 1.125rem, 1.75;\n}\n\n${BRAND_COLOR}`,
			[`${bundler}/entry.js`]:
				`import { ri } from "rainbowindex";\n\n` +
				`export const merged = ri("text-${bundler} text-white");\n` +
				`export const themed = ri("text-brand-500 text-${bundler}");\n`,
		},
		{ perTest: true },
	);
	const root = join(base, bundler);
	return { root, entry: join(root, "entry.js"), out: join(base, `out.${bundler}.mjs`) };
}

/** Run the built bundle and check what it exported. */
async function expectThemeReachedTheBundle(bundler: string, out: string): Promise<void> {
	const exports = (await import(pathToFileURL(out).href)) as { merged: string; themed: string };
	// Both survive: the theme says `text-<bundler>` is a size, so it does not
	// conflict with a color. Without the snapshot this is "text-white".
	expect(exports.merged).toBe(`text-${bundler} text-white`);
	// And the other way round, with a project-defined color name.
	expect(exports.themed).toBe(`text-brand-500 text-${bundler}`);
}

/** What a webpack-style compiler hands its callback. */
interface Stats {
	hasErrors(): boolean;
	toString(options: object): string;
}

/** A webpack-style compile, run to its end: a stats object with errors is a failed build. */
function compiled(run: (done: (err: Error | null, stats?: Stats) => void) => void): Promise<void> {
	return new Promise<void>((resolve, reject) => {
		run((err, stats) => {
			if (err) return reject(err);
			if (stats?.hasErrors())
				return reject(new Error(stats.toString({ all: false, errors: true })));
			resolve();
		});
	});
}

/** Bundle `app.entry` into `app.out` as an ES module, keeping `external` out of it. */
type Bundle = (app: Project, external: readonly string[]) => Promise<void>;

/** Each bundler unplugin adapts, as an app configures it for a module output. */
const BUNDLERS: Readonly<Record<"rollup" | "esbuild" | "webpack" | "rspack", Bundle>> = {
	async rollup(app, external) {
		const { rollup } = await import("rollup");
		const build = await rollup({
			input: app.entry,
			external: [...external],
			plugins: [unplugin.rollup({ cwd: app.root })],
		});
		await build.write({ file: app.out, format: "es" });
		await build.close();
	},
	async esbuild(app, external) {
		const { build } = await import("esbuild");
		await build({
			entryPoints: [app.entry],
			bundle: true,
			format: "esm",
			outfile: app.out,
			external: [...external],
			plugins: [unplugin.esbuild({ cwd: app.root })],
		});
	},
	async webpack(app, external) {
		const webpack = (await import("webpack")).default;
		await compiled((done) =>
			webpack(
				{
					mode: "development",
					devtool: false,
					context: app.root,
					entry: app.entry,
					// A module output, so the bundle can keep `import`ing the external
					// package and `export`ing its result rather than being handed a
					// `require` Node would resolve against a different module registry.
					experiments: { outputModule: true },
					externalsType: "module",
					externals: Object.fromEntries(external.map((name) => [name, name])),
					output: {
						path: dirname(app.out),
						filename: basename(app.out),
						library: { type: "module" },
					},
					plugins: [unplugin.webpack({ cwd: app.root })],
				},
				done,
			),
		);
	},
	async rspack(app, external) {
		const { rspack } = await import("@rspack/core");
		await compiled((done) =>
			rspack(
				{
					mode: "development",
					devtool: false,
					context: app.root,
					entry: app.entry,
					externalsType: "module",
					externals: Object.fromEntries(external.map((name) => [name, name])),
					// Rspack 2 has no `experiments.outputModule`: `output.module` asks
					// for the same module output as webpack's above.
					output: {
						path: dirname(app.out),
						filename: basename(app.out),
						module: true,
						library: { type: "module" },
					},
					plugins: [unplugin.rspack({ cwd: app.root })],
				},
				done,
			),
		);
	},
};

const describeBuilt = describeOnBuild({
	reads: ["dist/index.mjs", "dist/recipe.mjs"],
	current: true,
});

describeBuilt("the unplugin adapter", () => {
	describe.each(Object.entries(BUNDLERS))("rainbowindex/%s", (bundler, bundle) => {
		// Webpack and Rspack read the app's `"sideEffects": false` for the
		// snapshot module too; the bundle has to keep it all the same.
		it("publishes the theme into the bundle of an app declared free of side effects", async () => {
			const app = project(bundler);
			await bundle(app, ["rainbowindex"]);
			await expectThemeReachedTheBundle(bundler, app.out);
		});

		it("publishes the theme for an app that reaches ri() only through a recipe", async () => {
			// `recipe()` merges through the module-level `ri()`, so a module that
			// imports only `rainbowindex/recipe` needs the snapshot as much as one
			// that imports `ri`. Without it `text-<size>` reads as a color and the
			// variant drops the base's `text-white`.
			const size = `${bundler}-recipe`;
			const app = project(size);
			write(
				app.root,
				basename(app.entry),
				`import { recipe } from "rainbowindex/recipe";\n\n` +
					`const text = recipe({ base: "text-white", variants: { size: { lg: "text-${size}" } } });\n` +
					`export const merged = text({ size: "lg" });\n`,
			);
			await bundle(app, ["rainbowindex", "rainbowindex/recipe"]);
			const { merged } = (await import(pathToFileURL(app.out).href)) as { merged: string };
			expect(merged).toBe(`text-white text-${size}`);
		});
	});
});

describe("the unplugin adapter's options", () => {
	// The project is named `cwd`, as the PostCSS plugin and the lint rules name it.
	const app = testProject({ "src/index.css": BRAND_THEME });
	const elsewhere = testProject();

	it("reads the project at `cwd`", async () => {
		const byCwd = await unpluginSnapshot(elsewhere, { cwd: app });
		expect(byCwd.code).toContain('"brand"');
	});

	it("refuses `root`, the option's earlier name, with RI-0002 naming `cwd`", () => {
		const options: unknown = { root: app };
		const make = () =>
			unpluginFactory(options as RainbowIndexUnpluginOptions, {
				framework: "esbuild",
				versions: {},
			});
		expect(make).toThrow(
			throwsDiagnostic(
				"RI-0002",
				`"root" isn't a rainbowindex bundler plugin option. The options are cwd.`,
			),
		);
	});
});
