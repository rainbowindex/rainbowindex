// @ts-check

/**
 * Every generator in the repository and what it reads and writes: the one
 * statement of each. A generator's command (`pnpm gen <name>`), the header its
 * files carry (lib/generated.mjs, `moduleDoc`), the check that what it returns
 * is what it declares, and `__tests__/generated.test.ts` all read the row here;
 * `biome.json` leaves every `*.generated.ts` to its generator by name.
 *
 * A generator is a module that exports a pure `generate()` (lib/generated.mjs)
 * and is named for its script: `scripts/generate-roots.mjs` is `roots`. Every
 * one runs with the engine's resolve hook preloaded (`lib/engine.mjs`), which
 * lets the ones that read the engine's `.ts` sources import them statically
 * and changes nothing for the others; `lib/engine.mjs` says which Node that
 * takes on the command line. `pnpm test` runs every one under vitest, on every
 * Node the repository supports.
 *
 * Several generators read what others write: the claim tables probe the theme
 * the preset generator writes and the root names the roots generator writes.
 * So each row says what it reads and what it writes, the list is written
 * producers first (`__tests__/generated.test.ts` holds it to that), and a run
 * goes down it, each in a process of its own — an engine module another
 * generator rewrites is cached by the first process that loads it, so no order
 * inside one process could serve its new copy. A run is then a fixed point: a
 * second pass changes nothing, and `pnpm gen` makes that second pass, under
 * `--check`, and fails when it would, which is an input some `reads` leaves
 * out.
 *
 * `public-api.txt` is not on the list: it is a record, not an output. A
 * generated file must be exactly what its script writes, and the record is
 * allowed to lag an addition; rewriting it accepts every removal, so that is a
 * decision (`pnpm api:update`), never a side effect of `pnpm gen`.
 *
 * Usage:
 *   pnpm gen                  # run every generator, producers first, then check the result
 *   pnpm gen --check          # exit 1 if any file would change
 *   pnpm gen roots [--check]  # one generator, by name
 */

import { spawn } from "node:child_process";
import { basename, join } from "node:path";
import { isMain, ROOT } from "./lib/repo.mjs";

/**
 * A path from the repository root, as `reads` and `writes` name one: a file
 * (`src/styles/tailwind.css`), a folder and everything under it, with its
 * trailing slash (`node_modules/@capsizecss/metrics/`), or the files of one
 * folder that a `*` matches (`src/styles/*.css`).
 *
 * @typedef {string} RepoPath
 */

/**
 * One row of the registry, as written.
 *
 * @typedef {object} GeneratorRow
 * @property {string} script The module, from the repository root.
 * @property {readonly RepoPath[]} reads What its output is derived from. The
 *   engine's hand-written sources are read by every generator that loads the
 *   engine and are not listed; a generated module it loads is, and so is
 *   every file outside the generator's own code that it reads off disk.
 * @property {readonly RepoPath[]} writes Every file its `generate()` returns.
 *   `biome.json` leaves the TypeScript ones to it by their `.generated.ts`.
 * @property {readonly RepoPath[]} [patches] Those of `writes` it writes only
 *   part of. A person edits the rest, so the formatter still holds them.
 */

/**
 * A row with what is derived from it: the generator's name, from its script,
 * and the command that runs it.
 *
 * @typedef {GeneratorRow & { readonly name: string; readonly command: string }} Generator
 */

/**
 * The resolve hook every generator runs with (`lib/engine.mjs`), as
 * `node --import` takes it from the repository root.
 */
const ENGINE_HOOK = "./scripts/lib/engine.mjs";

/** @type {readonly GeneratorRow[]} */
const ROWS = [
	// Reads the installed @capsizecss/metrics devDependency, not the network.
	{
		script: "scripts/generate-font-metrics.mjs",
		reads: ["node_modules/@capsizecss/metrics/"],
		writes: ["src/fonts/metrics-data.generated.ts"],
	},
	// The codes `diagnostic()` takes, read from the table in docs/diagnostics.md.
	{
		script: "scripts/generate-diagnostic-codes.mjs",
		reads: ["docs/diagnostics.md"],
		writes: ["src/diagnostic-codes.generated.ts"],
	},
	// The vocabulary's lists of root names and whole class names, read from the
	// registration rows and the static tables, which load the lists they
	// replace: every engine generator after it loads the new ones.
	{
		script: "scripts/generate-roots.mjs",
		reads: [],
		writes: ["src/vocabulary/root-names.generated.ts", "src/vocabulary/whole-names.generated.ts"],
	},
	// Reads the theme.css of the Tailwind release the bench workspace installs,
	// offline: that install is the preset's pin.
	{
		script: "scripts/generate-preset.mjs",
		reads: [
			"bench/node_modules/tailwindcss/",
			"src/fonts/metrics-data.generated.ts",
			"src/vocabulary/root-names.generated.ts",
			"src/vocabulary/whole-names.generated.ts",
		],
		writes: ["src/styles/tailwind.css", "src/migrate/preset-scales.generated.ts"],
	},
	// The slot variables the families write and the properties that read them,
	// under the preset: the cascade groups a slot with its readers.
	{
		script: "scripts/generate-slot-readers.mjs",
		reads: [
			"src/styles/tailwind.css",
			"src/diagnostic-codes.generated.ts",
			"src/fonts/metrics-data.generated.ts",
			"src/vocabulary/root-names.generated.ts",
			"src/vocabulary/whole-names.generated.ts",
		],
		writes: ["src/cascade/slot-readers.generated.ts"],
	},
	// Resolves every static utility, and every root's probes per reading under
	// the preset, through the engine: both claim tables `ri()` ships.
	{
		script: "scripts/generate-claims.mjs",
		reads: [
			"src/styles/tailwind.css",
			"src/diagnostic-codes.generated.ts",
			"src/fonts/metrics-data.generated.ts",
			"src/vocabulary/root-names.generated.ts",
			"src/vocabulary/whole-names.generated.ts",
			"src/cascade/slot-readers.generated.ts",
		],
		writes: ["src/merge/static-props.generated.ts", "src/merge/prefix-props.generated.ts"],
	},
];

/** Every generator, producers first: each row with its name and command. */
export const GENERATORS = /** @type {readonly Generator[]} */ (
	ROWS.map((row) => {
		const name = basename(row.script, ".mjs").replace(/^generate-/, "");
		return Object.freeze({ ...row, name, command: `pnpm gen ${name}` });
	})
);

/**
 * The generator whose module is `script`, from the repository root.
 *
 * @param {string} script
 * @returns {Generator}
 */
export function generatorOf(script) {
	const found = GENERATORS.find((entry) => entry.script === script);
	if (found === undefined) throw new Error(`${script} is not in scripts/generators.mjs`);
	return found;
}

/**
 * Runs one generator in a process of its own, with the engine's hook
 * preloaded.
 *
 * @param {Generator} generator
 * @param {{ readonly check: boolean; readonly quiet: boolean }} options `quiet`
 *   keeps what it prints, for the caller to show when it fails.
 * @returns {Promise<{ status: number | null; stderr: string }>}
 */
function run({ script }, { check, quiet }) {
	const args = ["--import", ENGINE_HOOK, join(ROOT, script), ...(check ? ["--check"] : [])];
	return new Promise((done) => {
		const child = spawn(process.execPath, args, {
			cwd: ROOT,
			stdio: quiet ? ["ignore", "ignore", "pipe"] : "inherit",
		});
		let stderr = "";
		child.stderr?.setEncoding("utf8");
		child.stderr?.on("data", (chunk) => {
			stderr += chunk;
		});
		child.on("close", (status) => done({ status, stderr }));
	});
}

/**
 * Runs the generators named on the command line, or every one, down the list.
 * Under `--check` it writes nothing and fails when a file would change; the
 * checks write nothing, so they run at once. A full run without it writes, then
 * makes a second pass under `--check`: a generator whose output that pass would
 * still change read a file a later one wrote, and its `reads` does not say so.
 */
async function generateAll() {
	const check = process.argv.includes("--check");
	const names = process.argv.slice(2).filter((arg) => !arg.startsWith("--"));
	const unknown = names.filter((name) => !GENERATORS.some((entry) => entry.name === name));
	if (unknown.length > 0) {
		console.error(
			`no generator ${unknown.join(", ")}: one of ${GENERATORS.map((entry) => entry.name).join(", ")}`,
		);
		process.exitCode = 1;
		return;
	}
	const chosen =
		names.length === 0 ? GENERATORS : GENERATORS.filter((entry) => names.includes(entry.name));
	if (check) {
		const results = await Promise.all(
			chosen.map((generator) => run(generator, { check: true, quiet: false })),
		);
		if (results.some(({ status }) => status !== 0)) process.exitCode = 1;
		else console.log(`${chosen.length} generator(s) up to date`);
		return;
	}
	for (const generator of chosen) {
		const { status } = await run(generator, { check: false, quiet: false });
		if (status !== 0) {
			process.exitCode = 1;
			console.error(`${generator.script} failed; the generators after it did not run`);
			return;
		}
	}
	if (names.length > 0) return;
	const second = await Promise.all(
		GENERATORS.map(async (generator) => ({
			generator,
			...(await run(generator, { check: true, quiet: true })),
		})),
	);
	for (const { generator, status, stderr } of second) {
		if (status === 0) continue;
		process.exitCode = 1;
		process.stderr.write(stderr);
		console.error(
			`${generator.script} would still change a file on a second pass: it reads something a generator after it writes, which its \`reads\` in scripts/generators.mjs does not name`,
		);
	}
}

if (isMain(import.meta.url)) await generateAll();
