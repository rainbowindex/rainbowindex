/**
 * `rainbowindex --watch`, against a real watcher and real file edits.
 *
 * These cases used to drive a fake chokidar by hand, which is how watch mode
 * shipped rebuilding on nothing: it handed chokidar glob strings, chokidar
 * dropped glob support in v4, and a fake that emits whatever it is told cannot
 * notice. So every case here edits a file on disk and waits for the output to
 * change.
 */

import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hasRuleFor } from "../../scripts/lib/class-rule.mjs";
import type { BuildOptions } from "../../src/cli/build.js";
import { buildAndWrite } from "../../src/cli/build-command.js";
import { type WatchSession, watchMode } from "../../src/cli/watch.js";
import { diagnosticUrl } from "../../src/diagnostics.js";
import { captureCommands, optionsFor } from "../helpers/engine/cli.js";
import { expectNoRules, expectRules } from "../helpers/engine/compiled-css.js";
import { eventually as until } from "../helpers/kit/eventually.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { consumer, dependency } from "../helpers/fs/package-layout.js";
import { entry, read, testProject, write } from "../helpers/fs/test-project.js";

const cli = captureCommands();

let root: string;
let session: WatchSession | undefined;

const output = (): string => read(root, "dist/out.css");

/** A watch's options: the parser's, the app's sources, `dist/out.css`, and `extra` over them. */
function options(extra: Partial<BuildOptions> = {}): BuildOptions & { output: string } {
	const output = extra.output ?? join(root, "dist/out.css");
	return { ...optionsFor("build", { globs: ["src/**/*.tsx"], watch: true, ...extra }), output };
}

/** Wait for a condition a file edit should bring about, or fail saying which, with what was logged. */
const eventually = (what: string, condition: () => boolean) =>
	until(what, condition, { detail: () => `logs: ${[...cli.logs, ...cli.errors].join(" | ")}` });

const count = (pattern: RegExp) =>
	[...cli.logs, ...cli.errors].filter((line) => pattern.test(line)).length;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Start watch mode, and return once the watcher is delivering events.
 *
 * chokidar is ready when its first crawl is done, but on macOS the OS event
 * stream behind it can start later still, and an edit made in that gap is never
 * reported. Nobody edits a file within milliseconds of starting a watcher; a
 * test always does, and on a loaded machine the gap is long. So this saves a
 * throwaway file until a rebuild shows the events are arriving, waits for the
 * rebuilds that set off to finish, and forgets them. Returns what was logged
 * until then.
 */
async function startWatching(extra: Partial<BuildOptions> = {}): Promise<string[]> {
	const opts = options(extra);
	session = await watchMode(opts, cli.contextIn(root), opts.output);
	for (let save = 0; count(/Rebuilt/) === 0; save++) {
		if (save === 120) throw new Error(`no save was ever reported (logs: ${cli.logs.join(" | ")})`);
		write(root, "src/warmup.tsx", `// save ${save}\n`);
		await sleep(250);
	}
	// Quiet: no rebuild started or finished for longer than the rebuild interval.
	for (let seen = -1; seen !== cli.logs.length + cli.errors.length; ) {
		seen = cli.logs.length + cli.errors.length;
		await sleep(700);
	}
	const started = [...cli.logs];
	cli.clear();
	return started;
}

/**
 * Watch an app whose entry is then deleted, and save five times: each save is
 * a build that fails, and the watch says each one.
 */
async function failFiveTimes(): Promise<void> {
	write(root, "src/App.tsx", '<div className="flex" />');
	write(root, "src/index.css", "/* entry */\n");
	await startWatching({ cssFile: "src/index.css" });

	rmSync(join(root, "src/index.css"));
	for (let i = 1; i <= 5; i++) {
		write(root, "src/App.tsx", `<div className="flex" data-save="${i}" />`);
		await eventually(`build error ${i}`, () => count(/Build error/) >= i);
	}
}

beforeEach(() => {
	root = testProject({}, { perTest: true });
	session = undefined;
});

afterEach(async () => {
	await session?.close();
});

describe("buildAndWrite", () => {
	it("creates the output directory and writes the compiled CSS", async () => {
		write(root, "src/App.tsx", '<div className="flex p-4" />');
		const result = await buildAndWrite(
			options(),
			cli.contextIn(root),
			join(root, "dist/nested/out.css"),
		);
		expectRules(read(root, "dist/nested/out.css"), ["flex"]);
		expect(result.cssFile).toBeNull();
		expect(result.imports).toEqual([]);
	});

	it("minifies only when --minify is on", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		const file = join(root, "dist/out.css");
		await buildAndWrite(options(), cli.contextIn(root), file);
		expect(read(root, "dist/out.css")).toContain(".flex {");
		await buildAndWrite(options({ minify: true }), cli.contextIn(root), file);
		expect(read(root, "dist/out.css")).toContain(".flex{");
	});
});

describe("watchMode", { timeout: 30_000 }, () => {
	it("rebuilds when a file a CLI glob matches changes", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		expect(await startWatching()).toContain("[rainbowindex] Built: dist/out.css");
		expectNoRules(output(), ["grid"]);

		write(root, "src/App.tsx", '<div className="flex grid" />');
		await eventually(".grid in the output", () => hasRuleFor(output(), "grid"));
		expect(count(/Rebuilt: dist\/out\.css/)).toBe(1);
	});

	it("rebuilds for a new file under the default patterns when no glob is given", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		await startWatching({ globs: [] });

		write(root, "src/components/deep/Card.tsx", '<div className="grid" />');
		await eventually(".grid in the output", () => hasRuleFor(output(), "grid"));
	});

	it("rebuilds when a file an @source pattern names changes", async () => {
		write(root, "src/index.css", entry('@source "./lib/**/*.tsx";\n'));
		write(root, "lib/Card.tsx", '<div className="flex" />');
		await startWatching({ globs: [], cssFile: "src/index.css" });

		write(root, "lib/Card.tsx", '<div className="flex grid" />');
		await eventually(".grid in the output", () => hasRuleFor(output(), "grid"));
	});

	it("rebuilds when a stylesheet the entry imports changes", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		write(root, "src/index.css", entry('@import "./theme.css";\n'));
		write(root, "src/theme.css", ".from-theme { color: red; }\n");
		await startWatching({ cssFile: "src/index.css" });
		expect(output()).toContain("color: red");

		write(root, "src/theme.css", ".from-theme { color: blue; }\n");
		await eventually("the imported rule in the output", () => output().includes("color: blue"));
	});

	it("watches an imported stylesheet in a folder the project watcher skips", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		write(
			root,
			"node_modules/shared-theme/package.json",
			JSON.stringify({ name: "shared-theme", exports: { "./theme.css": "./theme.css" } }),
		);
		write(root, "node_modules/shared-theme/theme.css", ".shared { color: red; }\n");
		write(root, "src/index.css", entry('@import "shared-theme/theme.css";\n'));
		await startWatching({ cssFile: "src/index.css" });
		expect(output()).toContain("color: red");

		write(root, "node_modules/shared-theme/theme.css", ".shared { color: blue; }\n");
		await eventually("the package rule in the output", () => output().includes("color: blue"));
	});

	it("rebuilds when a config an alias is read through changes, in a folder the project watcher skips", async () => {
		// SvelteKit's shape: the root tsconfig extends the one generated in
		// `.svelte-kit/`, a hidden folder the project watcher never enters, and
		// that is where `$lib` is declared.
		write(root, "src/App.tsx", '<div className="bg-brand-500" />');
		write(root, "tsconfig.json", JSON.stringify({ extends: "./.svelte-kit/tsconfig.json" }));
		const lib = (folder: string) =>
			JSON.stringify({ compilerOptions: { paths: { "$lib/*": [`../src/${folder}/*`] } } });
		write(root, ".svelte-kit/tsconfig.json", lib("lib"));
		write(root, "src/lib/tokens.css", BRAND_COLOR);
		write(root, "src/alt/tokens.css", "@color {\n\tbrand: 0.2 30;\n}\n");
		write(root, "src/index.css", entry('@import "$lib/tokens.css";\n'));
		await startWatching({ cssFile: "src/index.css" });
		const brand = () => /--color-brand-500:([^;]*);/.exec(output())?.[1];
		const before = brand();
		expect(before).toBeDefined();

		write(root, ".svelte-kit/tsconfig.json", lib("alt"));
		await eventually("the tokens the remapped alias names", () => brand() !== before);
	});

	it("reads a dependency's safelist again on the next rebuild, though nothing watches it", async () => {
		// The scanner reads a dependency's `safelist()` sources, which live in
		// `node_modules` — or, for a workspace package, behind a link to a folder
		// outside the project — and the watcher looks at neither. Trusted like
		// the files it does watch, the edit was never read for the whole session.
		const layout = {
			...consumer({ "ui-lib": "1.0.0" }),
			...dependency("ui-lib", ["./dist/**/*.js"], {
				files: { "dist/index.js": 'safelist("underline");\n' },
			}),
		};
		root = testProject({ ...layout, "src/App.tsx": '<div className="flex" />' }, { perTest: true });
		await startWatching({ globs: [] });
		expectRules(output(), ["underline"]);

		write(root, "node_modules/ui-lib/dist/index.js", 'safelist("line-through");\n');
		// Nothing rebuilds for that edit; the next one to an app file does.
		write(root, "src/App.tsx", '<div className="flex block" />');
		await eventually(".block in the output", () => hasRuleFor(output(), "block"));
		expectRules(output(), ["line-through"]);
		expectNoRules(output(), ["underline"]);
	});

	it("does not rebuild for its own output, or for a folder no scan reads", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		// At the root, where only the output rule keeps the watcher off it.
		await startWatching({ output: join(root, "styles.css") });
		const styles = () => read(root, "styles.css");

		write(root, "node_modules/pkg/Button.tsx", '<div className="grid" />');
		write(root, "dist/Other.tsx", '<div className="grid" />');
		write(root, ".cache/Other.tsx", '<div className="grid" />');
		write(root, "src/App.tsx", '<div className="flex block" />');
		await eventually(".block in the output", () => hasRuleFor(styles(), "block"));
		// The rebuild wrote styles.css; had that been an event, a second rebuild
		// would follow it, and another after that.
		await sleep(1_000);
		expect(count(/Rebuilt/)).toBe(1);
	});

	it("reports build errors, shortens them after five, and builds every save", async () => {
		await failFiveTimes();
		await eventually("the notice", () => count(/5 builds in a row failed/) === 1);
		// Past the limit a failure is one line, with no stack under it. The save
		// right after the fifth failure is built too: it is the one most likely to
		// hold the fix, and skipped, it would leave the stylesheet stale until the
		// save after it.
		write(root, "src/App.tsx", '<div className="flex" data-save="6" />');
		await eventually("build error 6", () => count(/Build error/) === 6);
		expect(cli.errors.at(-1)).toMatch(/^\[rainbowindex\] Build error: [^\n]+$/);
		expect(count(/5 builds in a row failed/)).toBe(1);

		write(root, "src/index.css", "/* back */\n");
		await eventually("a rebuild", () => count(/Rebuilt/) === 1);
	});

	it("says a rebuild that stops as the stop it is: its diagnostic and its page, with no stack", async () => {
		// A missing entry is a stop, as it is for a one-shot build (cli/say.ts):
		// the rebuild says it the way the run would have, under the line that
		// says a rebuild failed, and keeps watching.
		write(root, "src/App.tsx", '<div className="flex" />');
		write(root, "src/index.css", "/* entry */\n");
		await startWatching({ cssFile: "src/index.css" });

		rmSync(join(root, "src/index.css"));
		write(root, "src/App.tsx", '<div className="flex" data-save="1" />');
		await eventually("the stop", () => cli.printedCodes().includes("RI-1605"));
		expect(cli.printedCodes()).toEqual(["[rainbowindex] Build error:", "RI-1605"]);
		// The page under it, and nothing more: no stack.
		expect(cli.errors).toHaveLength(3);
		expect(cli.errors.at(-1)).toBe(`  ${diagnosticUrl("RI-1605")}`);
	});

	it("stops watching once closed", async () => {
		write(root, "src/App.tsx", '<div className="flex" />');
		await startWatching();
		await session?.close();

		write(root, "src/App.tsx", '<div className="flex grid" />');
		await sleep(800);
		expectNoRules(output(), ["grid"]);
		expect(existsSync(join(root, "dist/out.css"))).toBe(true);
	});
});
