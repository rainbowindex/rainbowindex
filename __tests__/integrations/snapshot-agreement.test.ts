/**
 * The theme a bundle publishes is the theme its CSS was compiled with.
 *
 * Under a bundler two things read the project's entry: the PostCSS plugin
 * compiles it, and the snapshot module (`virtual:rainbowindex/snapshot`) hands
 * `ri()` the theme. The design says there is one answer to "what is the theme"
 * (compile/client-theme.ts, integrations/snapshot-module.ts); each suite holds
 * one half, so two halves that disagree could each pass. This asks both, on one
 * project, whether they saw a colour that only one `@import` route reaches.
 *
 * Two pairs, as an app is set up:
 * - **unplugin** (webpack, Rspack, Rollup, esbuild): the PostCSS plugin the
 *   app's config runs, and the snapshot the unplugin adapter serves, loaded as
 *   a bundler loads it.
 * - **Vite with the project's own PostCSS config**: that plugin, and the
 *   snapshot the Vite plugin serves, read through Vite's resolver.
 *
 * Where the two disagree today the pair is pending, with the finding, so a new
 * disagreement fails and so does one that closes.
 */

import { describe, expect, it } from "vitest";
import { holdRule } from "../helpers/checkout/policy.js";
import { runPostcss } from "../helpers/engine/postcss.js";
import { entry, testProject } from "../helpers/fs/test-project.js";
import { unpluginSnapshot, viteSnapshot } from "../helpers/engine/vite.js";
import type { RainbowIndexOptions } from "../../src/integrations/postcss/index.js";
import { compilesProbe, PROBE, PROBE_CLASS, publishesProbe } from "./integration-readers.js";

/**
 * The colour only the route under test reaches, the file that declares it, and
 * a page that uses it: the compile writes a colour's rule only for a class a
 * source names.
 */
const TOKENS = {
	"tokens.css": `@color { ${PROBE}: 0.18 30; }\n`,
	"index.html": `<div class="${PROBE_CLASS}"></div>\n`,
};

interface Route {
	readonly name: string;
	/** The specifier the entry imports the tokens by. */
	readonly specifier: string;
	readonly files?: Readonly<Record<string, string>>;
	/** Options the app passes the PostCSS plugin. */
	readonly postcss?: RainbowIndexOptions;
}

const ROUTES: readonly Route[] = [
	{ name: "a relative import", specifier: "./tokens.css" },
	{
		name: "a tsconfig `paths` alias",
		specifier: "@/tokens.css",
		files: { "tsconfig.json": JSON.stringify({ compilerOptions: { paths: { "@/*": ["./*"] } } }) },
	},
	{
		name: "a rainbowindex.json alias",
		specifier: "#tokens",
		files: { "rainbowindex.json": JSON.stringify({ aliases: { "#tokens": "tokens.css" } }) },
	},
	{
		name: "the PostCSS plugin's `aliases` option",
		specifier: "#tokens",
		postcss: { aliases: { "#tokens": "./tokens.css" } },
	},
];

/** Each pair: the snapshot's reading of a project, as a yes or no on the probe. */
const SNAPSHOTS: Readonly<Record<string, (root: string, css: string) => Promise<boolean>>> = {
	unplugin: async (root) => publishesProbe((await unpluginSnapshot(root)).code),
	"Vite with a project PostCSS config": async (root, css) =>
		publishesProbe(await viteSnapshot(root, css)),
};

/**
 * Pairs that disagree today, each `pair: route`. Both halves of each pair read
 * through one contract now (project/node/project.ts), but not through one reading:
 * the app configures them apart, and nothing hands one the other's.
 */
const DISAGREE = [
	{
		where: "unplugin: the PostCSS plugin's `aliases` option",
		to: "the unplugin adapter taking `aliases` for its Node reading — an option it does not have: its snapshot reads the project without the PostCSS plugin's",
	},
	{
		where: "Vite with a project PostCSS config: a tsconfig `paths` alias",
		to: "a project PostCSS config sharing the Vite plugin's reading, which it cannot: it reads tsconfig `paths`; the snapshot reads Vite's aliases",
	},
	{
		where: "Vite with a project PostCSS config: a rainbowindex.json alias",
		to: "a project PostCSS config sharing the Vite plugin's reading, which it cannot: it reads rainbowindex.json; the snapshot reads Vite's aliases",
	},
	{
		where: "Vite with a project PostCSS config: the PostCSS plugin's `aliases` option",
		to: "a project PostCSS config sharing the Vite plugin's reading, which it cannot: the compile reads the plugin's `aliases`; the snapshot reads Vite's aliases",
	},
].map((entry) => ({ ...entry, count: 1 }));

describe("the snapshot and the compiled CSS read one theme", () => {
	it("through every import route, but for the disagreements still pending", async () => {
		const differ = [];
		for (const route of ROUTES) {
			for (const [pair, snapshotSees] of Object.entries(SNAPSHOTS)) {
				const css = entry(`@import "${route.specifier}";\n`);
				const root = testProject({ "index.css": css, ...TOKENS, ...route.files });
				const compiled = await runPostcss(css, { cwd: root, from: "index.css", ...route.postcss });
				const inCss = compilesProbe(compiled.css);
				const inSnapshot = await snapshotSees(root, css);
				if (inCss !== inSnapshot) {
					differ.push({
						where: `${pair}: ${route.name}`,
						text: `CSS ${inCss ? "has" : "lacks"} it, the snapshot ${inSnapshot ? "has" : "lacks"} it`,
					});
				}
			}
		}
		holdRule(
			differ,
			{ pending: DISAGREE },
			"read the snapshot and the CSS through one project reading",
		);
	});

	it("sees the probe on both sides of the plain route, so a side that stops reading cannot pass", async () => {
		const css = entry(`@import "./tokens.css";\n`);
		const root = testProject({ "index.css": css, ...TOKENS });
		const compiled = await runPostcss(css, { cwd: root, from: "index.css" });
		expect(compilesProbe(compiled.css)).toBe(true);
		for (const snapshotSees of Object.values(SNAPSHOTS)) {
			expect(await snapshotSees(root, css)).toBe(true);
		}
	});
});
