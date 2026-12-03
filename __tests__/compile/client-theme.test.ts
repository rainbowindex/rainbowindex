/**
 * One theme for every reader outside a compile.
 *
 * `rainbowindex generate-snapshot`, the unplugin adapter's virtual module and
 * the Vite plugin's each publish the theme `ri()` reads in a browser bundle.
 * The bundler integrations used to merge every stylesheet under the root that
 * activates the compiler, and the command read the entry — so a project with a
 * second stylesheet, or a CSS module declaring a `@utility`, published two
 * themes depending on the bundler. These hold all three to the entry's.
 */

import { runPlan } from "../../src/cli/plan.js";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { UnpluginBuildContext, UnpluginContext } from "unplugin";
import { beforeEach, describe, expect, it } from "vitest";
import { cliContext } from "../../src/cli/context.js";
import { planSnapshot } from "../../src/cli/generate-snapshot.js";
import { clientTheme } from "../../src/compile/client-theme.js";
import { SNAPSHOT_IDS } from "../../src/integrations/snapshot-module.js";
import { unpluginFactory } from "../../src/integrations/unplugin.js";
import { forgetProjects, nodeReading } from "../../src/project/project.js";
import { captureTerminal } from "../helpers/console.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { dependency } from "../helpers/package-layout.js";
import { ACTIVATE, entry, testProject, write } from "../helpers/test-project.js";
import { resolvedConfig, vitePlugin } from "../helpers/vite.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";

let dir: string;

/**
 * What each module in `files` publishes, read by running it as a bundle does:
 * beside a stand-in `rainbowindex` whose `hydrateSnapshot` hands its argument
 * back and whose `publishSnapshot` records it, so the payload is what the
 * module publishes — however its text is laid out. One entry per file, in
 * order.
 */
async function published(files: readonly string[]): Promise<unknown[]> {
	const standIn = dependency("rainbowindex", undefined, {
		manifest: { type: "module", exports: "./index.js" },
		files: {
			"index.js": [
				"export const published = [];",
				"export const hydrateSnapshot = (snapshot) => snapshot;",
				"export const publishSnapshot = (snapshot) => { published.push(snapshot); };",
				"export const createRi = () => () => '';",
			].join("\n"),
		},
	});
	for (const [path, text] of Object.entries(standIn)) write(dir, path, text);
	const stub = join(dir, "node_modules/rainbowindex/index.js");
	for (const file of files) await import(pathToFileURL(file).href);
	const { published } = (await import(pathToFileURL(stub).href)) as { published: unknown[] };
	return published;
}

/** The unplugin adapter's virtual module, loaded as a bundler loads it, with what it declares heard. */
async function unpluginSnapshot(watched: string[] = []): Promise<string> {
	const adapter = unpluginFactory({ cwd: dir }, { framework: "esbuild", versions: {} });
	if (Array.isArray(adapter)) throw new Error("the adapter is one plugin");
	const hook = adapter.load;
	const load = typeof hook === "function" ? hook : hook?.handler;
	if (load === undefined) throw new Error("the adapter has no load hook");
	// The bundler's plugin context, as far as the hook may reach into it.
	const context: UnpluginBuildContext & UnpluginContext = {
		addWatchFile: (file) => {
			watched.push(file);
		},
		getWatchFiles: () => watched,
		emitFile: () => {
			throw new Error("the snapshot module emits no file");
		},
		parse: () => {
			throw new Error("the snapshot module parses nothing");
		},
		error: (message) => {
			throw new Error(String(message));
		},
		warn: () => {},
	};
	const loaded = await load.call(context, SNAPSHOT_IDS.unplugin.resolvedId);
	const code = typeof loaded === "string" ? loaded : loaded?.code;
	if (code === undefined) throw new Error("the adapter loaded no snapshot module");
	return code;
}

const out = captureTerminal();

beforeEach(() => {
	dir = testProject({}, { perTest: true });
	forgetProjects();
});

describe("the client theme", () => {
	beforeEach(() => {
		write(dir, "src/index.css", entry(`${BRAND_COLOR}@text { lg: 1.125rem, 1.5; }\n`));
		// A second stylesheet that activates, and a CSS module declaring a utility
		// of its own: neither is the entry, and neither is in its theme.
		write(dir, "src/legacy.css", entry("@color { zed: 0.1 20; }\n"));
		write(
			dir,
			"src/Card.module.css",
			`@utility card-pad { padding: 3rem; }\n.card { @apply card-pad; }\n`,
		);
	});

	it("is the entry's alone", () => {
		const { entryPath, analysis } = clientTheme(nodeReading(dir));
		expect(entryPath).toBe(join(dir, "src/index.css"));
		expect(Object.keys(analysis.theme.colors)).toContain("brand");
		expect(Object.keys(analysis.theme.colors)).not.toContain("zed");
		expect(analysis.theme.customUtilities.map((utility) => utility.name)).not.toContain("card-pad");
	});

	it("is what generate-snapshot writes, and what both bundler integrations publish", async () => {
		await runPlan(
			planSnapshot,
			{ output: "snapshot.ts", dryRun: false },
			cliContext(dir, { stdio: out }),
		);
		const unplugin = await unpluginSnapshot();
		// Vite's own order: the config, then its resolution, before any other hook.
		const vite = vitePlugin();
		await vite.config({ root: dir });
		await vite.configResolved(resolvedConfig(dir));
		const fromVite = await vite.load(SNAPSHOT_IDS.vite.resolvedId);
		if (fromVite === null) throw new Error("the Vite plugin loaded no snapshot module");

		const [cli, ...others] = await published([
			join(dir, "snapshot.ts"),
			write(dir, "unplugin-snapshot.js", unplugin),
			write(dir, "vite-snapshot.js", fromVite),
		]);
		expect(others).toEqual([cli, cli]);
		expect(JSON.stringify(cli)).toContain("brand");
		expect(JSON.stringify(cli)).not.toContain("zed");
		expect(JSON.stringify(cli)).not.toContain("card-pad");
	});

	it("stops with why when the entry it names is there and cannot be read", () => {
		// The lookup names the file and reads nothing of it, so the theme is read
		// here — the one way every Node surface reads a stylesheet — and a file
		// over the size limit is a reason rather than a theme of nothing.
		write(dir, "src/big.css", "a".repeat(5_242_881));
		expect(() => clientTheme(nodeReading(dir, { named: "src/big.css" }))).toThrow(
			throwsDiagnostic("RI-1019", "exceeds 5 MB limit"),
		);
	});

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"stops with RI-1605 when the entry it names is there and is not readable",
		() => {
			write(dir, "src/locked.css", ACTIVATE);
			chmodSync(join(dir, "src/locked.css"), 0o000);
			try {
				expect(() => clientTheme(nodeReading(dir, { named: "src/locked.css" }))).toThrow(
					throwsDiagnostic("RI-1605", "couldn't be read"),
				);
			} finally {
				chmodSync(join(dir, "src/locked.css"), 0o644);
			}
		},
	);

	it("declares the files it rests on to a bundler that watches only what it is told", async () => {
		write(dir, "src/tokens.css", "@text { xl: 1.25rem, 1.5; }\n");
		write(dir, "src/index.css", entry(`@import "./tokens.css";\n${BRAND_COLOR}`));
		const watched: string[] = [];
		await unpluginSnapshot(watched);
		expect(watched).toContain(join(dir, "src/index.css"));
		expect(watched).toContain(join(dir, "src/tokens.css"));
		expect(watched).not.toContain(join(dir, "src/legacy.css"));
	});
});
