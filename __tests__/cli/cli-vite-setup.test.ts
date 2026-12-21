/**
 * `rainbowindex init` and `rainbowindex create` (src/cli/vite-setup.ts), on
 * disk: which files they write, in what order they refuse, and what they say.
 * Each runs against a real temp project with a recording runner — no child
 * process, no network.
 *
 * The other halves are held where they are decided, once: how the config text
 * is patched is cli-vite-config.test.ts's, and which package manager a project
 * uses, with each one's install and scaffold commands, is
 * cli-package-manager.test.ts's. Here each of those keeps one case, that its
 * answer reaches the disk and the runner.
 */

import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ContextParts } from "../../src/cli/context.js";
import { planInitCommand } from "../../src/cli/vite-setup.js";
import { encodePreset } from "../../src/project/preset.js";
import {
	captureCommands,
	type RecordedRun,
	type RecordingRunner,
	recordingRunner,
} from "../helpers/engine/cli.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { entry, read, testProject } from "../helpers/fs/test-project.js";
import { APPS, viteApp } from "./cli-kit.js";

/** Records commands instead of running them. */
let runner: RecordingRunner;

/** Records the `create vite` call, and writes the app it would scaffold into `app/`. */
let scaffolder: RecordingRunner;

/** Every command the test's runners were asked to run, in order. */
const runs = (): RecordedRun[] => [...runner.runs, ...scaffolder.runs];

/** A playground theme, as `--preset` carries it. */
const PRESET_THEME = entry(`\n${BRAND_COLOR}`);

/** A config that needs no patch, so a case can isolate the stylesheet. */
const WIRED_CONFIG =
	'import rainbowindex from "rainbowindex/vite";\n\nexport default { plugins: [rainbowindex()] };\n';

/** A config with a plugins array that never closes: one `init` refuses to patch. */
const UNPATCHABLE_CONFIG = "export default defineConfig({\n\tplugins: [react()\n";

const cli = captureCommands();

/** Run `rainbowindex init <argv>` in `root` with npm and the recording runner, unless `parts` says otherwise. */
const init = (root: string, argv: readonly string[] = [], parts: ContextParts = {}) =>
	cli.run(root, ["init", ...argv], { parts: { packageManager: "npm", runner, ...parts } });

/** Run `rainbowindex create app <argv>` in `root` with pnpm and the scaffolding runner, unless `parts` says otherwise. */
const create = (root: string, argv: readonly string[] = [], parts: ContextParts = {}) =>
	cli.run(root, ["create", "app", ...argv], {
		parts: { packageManager: "pnpm", runner: scaffolder, ...parts },
	});

beforeEach(() => {
	runner = recordingRunner();
	scaffolder = recordingRunner({ scaffold: { target: "app", files: APPS.scaffolded } });
});

describe("init — first run", () => {
	it("installs, creates the config, the stylesheet, and the entry import", async () => {
		const root = testProject(APPS.scaffolded);

		await init(root, [], { packageManager: "pnpm" });

		expect(runs()).toEqual([{ command: "pnpm", args: ["add", "-D", "rainbowindex"], cwd: root }]);
		expect(read(root, "vite.config.ts")).toContain('import rainbowindex from "rainbowindex/vite";');
		expect(read(root, "vite.config.ts")).toContain("plugins: [rainbowindex()]");
		expect(read(root, "src/index.css")).toBe(entry());
		expect(read(root, "src/main.tsx")).toContain('import "./index.css";');
		expect(cli.said()).toContain("Installing dev dependency: rainbowindex");
		expect(cli.said()).toContain("Created Vite config");
		expect(cli.said()).toContain("Created stylesheet");
		expect(cli.said()).toContain("Added stylesheet import");
		expect(cli.said()).toContain("Next steps");
	});

	it("says the install command under RI_OFFLINE and runs nothing, as add does", async () => {
		const root = testProject(APPS.scaffolded);

		await init(root, [], { packageManager: "pnpm", env: { RI_OFFLINE: "1" } });

		expect(runs()).toEqual([]);
		expect(read(root, "src/index.css")).toBe(entry());
		expect(cli.said()).not.toContain("Installing");
		expect(cli.said()).toContain("RI_OFFLINE is set; run: pnpm add -D rainbowindex");
		expect(cli.said()).not.toContain("already wired");
	});

	it("says on an offline dry run that the install would be left to the person", async () => {
		const root = testProject(APPS.scaffolded);

		await init(root, ["--dry-run"], { packageManager: "pnpm", env: { RI_OFFLINE: "1" } });

		expect(runs()).toEqual([]);
		expect(readdirSync(root).sort()).toEqual(["package.json", "src", "tsconfig.json"]);
		// A real offline run installs nothing and names the command, so the dry
		// run may not say the command would run.
		expect(cli.said()).toContain(
			"Would leave the install to you, as RI_OFFLINE is set: pnpm add -D rainbowindex",
		);
		expect(cli.said()).not.toContain("Would run:");
		expect(cli.said()).not.toContain("Would install");
	});

	it("reports nothing to do on a second run", async () => {
		const root = testProject({ ...APPS.installed, "tsconfig.json": "{}" });
		await init(root, [], { packageManager: "pnpm" });
		cli.clear();

		await init(root, [], { packageManager: "pnpm" });

		expect(runs()).toEqual([]);
		expect(cli.said()).toContain("already wired");
	});

	it("uses an explicit --css path and creates its directory", async () => {
		const root = testProject(APPS.bare);
		await init(root, ["--css", "styles/app.css"]);

		expect(read(root, "styles/app.css")).toBe(entry());
		expect(runs()[0]).toEqual({
			command: "npm",
			args: ["install", "-D", "rainbowindex"],
			cwd: root,
		});
	});

	it("stops on a preset that does not decode, before it installs or writes anything", async () => {
		// A project left with a new dependency and no theme is worse than a
		// command that refused.
		const root = testProject({ ...APPS.bare, "src/main.tsx": "createRoot();\n" });
		await expect(
			init(root, ["--preset", "not-a-preset"], { packageManager: "pnpm" }),
		).rejects.toThrow(throwsDiagnostic("RI-1611"));
		expect(runs()).toEqual([]);
		expect(readdirSync(root).sort()).toEqual(["package.json", "src"]);
		expect(readdirSync(join(root, "src"))).toEqual(["main.tsx"]);
		expect(read(root, "src/main.tsx")).toBe("createRoot();\n");
	});

	it("rejects a directory that is not a Vite project", async () => {
		const root = testProject({ "package.json": "{}" });
		await expect(init(root)).rejects.toThrow(
			throwsDiagnostic("RI-1623", "doesn't look like a Vite project"),
		);
	});

	it("reads a package declared as a peer, for Vite and for rainbowindex alike", async () => {
		// One reading of the manifest for every "does the project have X".
		const root = testProject({
			"package.json": JSON.stringify({ peerDependencies: { vite: "^7", rainbowindex: "^0.7.0" } }),
		});
		await init(root);
		expect(runs()).toEqual([]);
		expect(read(root, "vite.config.mjs")).toContain("rainbowindex()");
	});

	it("accepts a project that only has a vite script", async () => {
		const root = testProject({
			"package.json": JSON.stringify({ scripts: { dev: "vite --port 3000" } }),
		});
		await init(root);
		expect(read(root, "vite.config.mjs")).toContain("rainbowindex()");
	});

	it("writes a TypeScript config for an app whose entry is TypeScript, at the root too", async () => {
		const root = testProject({ ...APPS.bare, "main.ts": "createApp();\n" });
		await init(root);
		expect(read(root, "vite.config.ts")).toContain("rainbowindex()");
	});
});

describe("init — an existing Vite config", () => {
	it("is patched in place, and the command says so", async () => {
		const root = testProject({
			...APPS.installed,
			"vite.config.ts":
				'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({\n\tplugins: [react()],\n});\n',
		});
		await init(root);
		const config = read(root, "vite.config.ts");
		expect(config).toContain("plugins: [rainbowindex(), react()]");
		expect(config).toMatch(/plugin-react";\nimport rainbowindex from "rainbowindex\/vite";/);
		expect(cli.said()).toContain("Updated Vite config");
	});

	it("that cannot be patched is refused with the reason, and a hand edit asked for", async () => {
		const root = testProject({
			...APPS.bare,
			"vite.config.ts": "export default defineConfig({\n\tplugins: getPlugins(),\n});\n",
		});
		await expect(init(root)).rejects.toThrow(
			throwsDiagnostic(
				"RI-1623",
				`Couldn't update "${join(root, "vite.config.ts")}" (its \`plugins\` isn't an array literal).`,
			),
		);
	});

	it("that cannot be patched leaves no stylesheet behind", async () => {
		// A failed `init` must leave no stylesheet behind — nor the directory
		// `ensureStylesheet` creates for it, which would race the caller's cleanup.
		const root = testProject({ ...APPS.bare, "vite.config.ts": UNPATCHABLE_CONFIG });
		await expect(init(root)).rejects.toThrow(throwsDiagnostic("RI-1623"));
		expect(readdirSync(root).sort()).toEqual(["package.json", "vite.config.ts"]);
	});

	it("that cannot be patched has nothing installed", async () => {
		// The package went in first, and the config's refusal came after it: a
		// project left with a dependency and no plugin, which the comment above
		// the install said could not happen.
		const root = testProject({ ...APPS.bare, "vite.config.ts": UNPATCHABLE_CONFIG });
		await expect(init(root)).rejects.toThrow(throwsDiagnostic("RI-1623"));
		expect(runs()).toEqual([]);
	});
});

describe("init — the plan, and how it is carried out", () => {
	const DEFINED = 'import { defineConfig } from "vite";\n\nexport default defineConfig({});\n';

	it("plans every write and the install", async () => {
		const root = testProject({ ...APPS.scaffolded, "vite.config.ts": DEFINED });
		// What `init` plans, before the run carries it out (`applyPlan`, cli/plan.ts).
		const plan = await planInitCommand({}, cli.contextIn(root, { packageManager: "pnpm" }));
		expect(plan.edits.map((edit) => edit.path)).toEqual([
			join(root, "vite.config.ts"),
			join(root, "src/index.css"),
			join(root, "src/main.tsx"),
		]);
		expect(plan.installs.map(({ command, args }) => [command, ...args])).toEqual([
			["pnpm", "add", "-D", "rainbowindex"],
		]);
	});

	it("replaces each file it changes whole, never writing into it", async () => {
		// A file stopped mid-write is never left half patched: the new text goes
		// to a file of its own, renamed over the old one, and a new inode is how
		// the replacement shows.
		const root = testProject({ ...APPS.bare, "vite.config.ts": DEFINED });
		const before = statSync(join(root, "vite.config.ts")).ino;
		await init(root, [], { packageManager: "pnpm" });
		expect(statSync(join(root, "vite.config.ts")).ino).not.toBe(before);
		expect(read(root, "vite.config.ts")).toContain("plugins: [rainbowindex()]");
	});

	// That it then does none of it is cli-contracts.test.ts's, for every command.
	it("says on a dry run each step it would take", async () => {
		const root = testProject(APPS.scaffolded);
		await init(root, ["--dry-run"], { packageManager: "pnpm" });
		expect(cli.said()).toContain("Would create Vite config: vite.config.ts");
		expect(cli.said()).toContain("Would create stylesheet: src/index.css");
		expect(cli.said()).toContain("Would add stylesheet import: src/main.tsx");
		expect(cli.said()).toContain("Would install dev dependency: rainbowindex");
	});
});

describe("init — choosing the stylesheet", () => {
	it("patches the stylesheet the entry file already imports", async () => {
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/app.css": ".x {\n\tcolor: red;\n}\n",
			"src/main.tsx": 'import "pkg/styles.css";\nimport "./missing.css";\nimport "./app.css";\n',
		});

		await init(root);

		expect(read(root, "src/app.css")).toBe(entry("\n.x {\n\tcolor: red;\n}\n"));
		expect(cli.said()).toContain("Updated stylesheet");
	});

	it("patches the stylesheet the entry imports from the project root, as Vite reads it", async () => {
		// `src/app.css` is where the lookup would look next; the entry says otherwise.
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/app.css": ".app {}\n",
			"src/styles/main.css": ".x {\n\tcolor: red;\n}\n",
			"src/main.tsx": 'import "/src/styles/main.css";\n',
		});

		await init(root);

		expect(read(root, "src/styles/main.css")).toBe(entry("\n.x {\n\tcolor: red;\n}\n"));
		expect(read(root, "src/app.css")).toBe(".app {}\n");
		expect(read(root, "src/main.tsx")).toBe('import "/src/styles/main.css";\n');
	});

	it("keeps an entry import it already has when it creates the stylesheet, however it is spelled", async () => {
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/main.tsx": 'import "./styles/../index.css?inline";\n',
		});

		await init(root, ["--css", "src/index.css"]);

		expect(read(root, "src/index.css")).toBe(entry());
		expect(read(root, "src/main.tsx")).toBe('import "./styles/../index.css?inline";\n');
		expect(cli.said()).not.toContain("Added stylesheet import");
	});

	it("keeps an entry import it already has when it creates the stylesheet", async () => {
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/main.tsx": 'import "./index.css";\n',
		});

		await init(root);

		expect(read(root, "src/index.css")).toBe(entry());
		expect(read(root, "src/main.tsx")).toBe('import "./index.css";\n');
		expect(cli.said()).not.toContain("Added stylesheet import");
	});

	it("writes index.css at the root when there is no src directory", async () => {
		const root = testProject(APPS.bare);
		await init(root);
		expect(read(root, "index.css")).toBe(entry());
	});

	it("leaves a project whose stylesheet and config are both wired alone", async () => {
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/index.css": entry(),
		});
		await init(root);
		expect(read(root, "vite.config.ts")).toBe(WIRED_CONFIG);
		expect(read(root, "src/index.css")).toBe(entry());
		expect(cli.said()).toContain("already wired");
	});

	it.each([
		'@import "rainbowindex/index.css";\n',
		"@import url(rainbowindex);\n",
		"@import url('rainbowindex') layer(base);\n",
	])("reads %s as the marker it is, and adds no second one", async (wired) => {
		// A pattern of init's own looked for `@import "rainbowindex"` exactly, so
		// every other spelling of the marker got a second one above it.
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/index.css": `${wired}.x { color: red; }\n`,
		});
		await init(root);
		expect(read(root, "src/index.css")).toBe(`${wired}.x { color: red; }\n`);
		expect(cli.said()).toContain("already wired");
	});

	it("does not take a marker in a comment for one", async () => {
		const root = testProject({
			...APPS.installed,
			"vite.config.ts": WIRED_CONFIG,
			"src/index.css": '/* @import "rainbowindex"; */\n.x { color: red; }\n',
		});
		await init(root);
		expect(read(root, "src/index.css")).toContain(entry("\n/* @import"));
	});

	it("keeps @charset first and a BOM in place", async () => {
		const root = testProject({
			...APPS.bare,
			"src/index.css": '﻿@charset "utf-8";\n.x { color: red; }\n',
		});
		await init(root, ["--css", "src/index.css"]);
		expect(read(root, "src/index.css")).toBe(
			`\uFEFF@charset "utf-8";\n${entry("\n.x { color: red; }\n")}`,
		);
	});

	it("prints a preset rather than write it over a stylesheet the app already has", async () => {
		const root = testProject({
			...APPS.bare,
			"src/index.css": ".x { color: red; }\n",
			"src/main.tsx": 'import "./index.css";\n',
		});
		await init(root, ["--preset", await encodePreset(PRESET_THEME)]);

		expect(read(root, "src/index.css")).toBe(entry("\n.x { color: red; }\n"));
		expect(cli.said()).toContain("--preset not applied: src/index.css already exists.");
		expect(cli.said()).toContain(BRAND_COLOR);
	});

	it("writes only the import into an empty stylesheet", async () => {
		const root = testProject({ ...APPS.bare, "src/index.css": "   \n" });
		await init(root, ["--css", "src/index.css"]);
		expect(read(root, "src/index.css")).toBe(entry());
	});
});

describe("init — naming the config file", () => {
	it.each([
		["tsconfig.app.json", "{}"],
		["src/main.ts", "export {};\n"],
	])("uses vite.config.ts when %s exists", async (file, content) => {
		const root = testProject({ ...APPS.bare, [file]: content });
		await init(root);
		expect(read(root, "vite.config.ts")).toContain("rainbowindex()");
	});

	it("uses vite.config.ts when typescript is a dependency", async () => {
		const root = testProject({
			"package.json": JSON.stringify({ dependencies: { vite: "^7", typescript: "^5" } }),
		});
		await init(root);
		expect(read(root, "vite.config.ts")).toContain("rainbowindex()");
	});

	it("uses vite.config.js for an ESM package", async () => {
		const root = testProject({
			"package.json": JSON.stringify({ type: "module", optionalDependencies: { vite: "^7" } }),
		});
		await init(root);
		expect(read(root, "vite.config.js")).toContain("rainbowindex()");
	});
});

describe("init — the package manager", () => {
	it("is the one the project's files name, and installs in its spelling", async () => {
		const root = testProject({ ...APPS.bare, "yarn.lock": "" });
		await init(root, [], { packageManager: undefined });
		expect(runs()).toEqual([{ command: "yarn", args: ["add", "-D", "rainbowindex"], cwd: root }]);
	});
});

describe("create", () => {
	it("scaffolds with the project's manager, then wires the app it made", async () => {
		const root = testProject({ "package-lock.json": "" });
		await create(root, [], { packageManager: undefined });
		const app = join(root, "app");
		expect(runs()).toEqual([
			{
				command: "npm",
				args: ["create", "vite@latest", "app", "--", "--template", "react-ts"],
				cwd: root,
			},
			{ command: "npm", args: ["install", "-D", "rainbowindex"], cwd: app },
		]);
		expect(read(root, "app/vite.config.ts")).toContain("rainbowindex()");
		expect(read(root, "app/src/index.css")).toBe(entry());
		expect(read(root, "app/src/main.tsx")).toContain('import "./index.css";');
		expect(cli.said()).toContain("Next: cd app");
	});

	it("honours an explicit template and --css path", async () => {
		const root = testProject();
		await create(root, ["--template", "vue-ts", "--css", "src/app.css"]);
		expect(runs()[0].args).toContain("vue-ts");
		expect(read(root, "app/src/app.css")).toBe(entry());
	});

	// Every create-vite template ships a stylesheet its entry imports, so the
	// preset used to meet an "existing" file seconds after the scaffold wrote
	// it, and was only printed. The playground's install command is exactly
	// this one, so the theme a person built never landed.
	it.each([
		["react-ts", "src/main.tsx", "src/index.css"],
		["vanilla-ts", "src/main.ts", "src/style.css"],
		["svelte-ts", "src/main.ts", "src/app.css"],
	])(
		"writes the preset over the stylesheet the %s template ships",
		async (template, entry, css) => {
			const scaffolds = recordingRunner({
				scaffold: {
					target: "app",
					files: viteApp(
						{},
						{
							[entry]: `import './${css.slice("src/".length)}'\n`,
							[css]: ":root { font-family: system-ui; }\n",
						},
					),
				},
			});
			const root = testProject();

			await create(root, ["--template", template, "--preset", await encodePreset(PRESET_THEME)], {
				runner: scaffolds,
			});

			expect(read(root, `app/${css}`)).toBe(PRESET_THEME);
			expect(cli.said()).toContain(`Replaced the template's stylesheet with --preset: ${css}`);
			expect(cli.said()).not.toContain("--preset not applied");
		},
	);

	it("accepts an existing empty directory", async () => {
		const root = testProject();
		mkdirSync(join(root, "app"));
		await create(root);
		expect(read(root, "app/vite.config.ts")).toContain("rainbowindex()");
	});

	it("stops on a preset that does not decode, before it scaffolds", async () => {
		const root = testProject();
		await expect(create(root, ["--preset", "not-a-preset"])).rejects.toThrow(
			throwsDiagnostic("RI-1611"),
		);
		expect(runs()).toEqual([]);
		expect(readdirSync(root)).toEqual([]);
	});

	it("says on a dry run the scaffold it would run", async () => {
		const root = testProject();
		await create(root, ["--dry-run"]);
		expect(cli.said()).toContain("Would run: pnpm create vite app --template react-ts");
	});

	it("refuses a directory that is not empty", async () => {
		const root = testProject({ "app/keep.txt": "x" });
		await expect(create(root, [], { packageManager: "npm", runner })).rejects.toThrow(
			throwsDiagnostic("RI-1623", "already exists and isn't empty"),
		);
	});
});
