// @ts-check

/**
 * The public surface of the `rainbowindex` package, written down.
 *
 * A published name is a promise — before 1.0 that a removal is a minor's and is
 * said in the release notes, from 1.0 that it is a major's — and a promise
 * nobody can check is a promise that erodes. Every line of `public-api.txt` is
 * something the package has published; removing or renaming one is a breaking
 * change, and this file is where that stops being a judgement call.
 *
 * Adding is free and stays free: `--check` fails only on lines that *left*. A new
 * export needs no ceremony, because adding one breaks nobody.
 *
 * The directory the script runs in plays no part:
 *
 *   node scripts/public-api.mjs [--check]
 *
 * Without `--check` it rewrites `public-api.txt` through `emit`
 * (`lib/generated.mjs`). `--check` is its own: it fails only on names that
 * left, where `emit` would fail on any difference.
 *
 * The compiler's directive names are imported from its source, so recording
 * `rainbowindex` from the command line needs the Node `lib/engine.mjs` names,
 * as every generator that reads the engine does; `__tests__/entries/public-api.test.ts` holds the
 * package to its record under `pnpm test`, on every Node.
 *
 * It reads sources, not `dist/`: this has to answer before a build, and a `.d.ts`
 * rollup names types that are reachable but not importable. A type that only
 * appears inside another type's shape is not a name anyone can write an import
 * for, and pinning it would make every internal refactor look like an API change.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { entryExports } from "./lib/exports.mjs";
import { emit } from "./lib/generated.mjs";
import { isMain, ROOT as REPO } from "./lib/repo.mjs";
import { compareCodeUnits, globPattern } from "./lib/text.mjs";

/**
 * Every name of a module's exports, value or type, sorted.
 *
 * @param {import("./lib/exports.mjs").Exports} exports
 */
function sortedNames({ values, types }) {
	return [...new Set([...values, ...types])].sort();
}

// ---------------------------------------------------------------- rainbowindex

/**
 * Where a condition's lines are recorded: the subpath for `default`, and the
 * subpath with the condition in brackets for any other — `.[browser]` is what
 * a browser bundle gets from `import … from "rainbowindex"`.
 *
 * @param {string} subpath
 * @param {readonly string[]} conditions
 */
function whereOf(subpath, conditions) {
	const named = conditions.filter((name, i) => name !== "default" || i < conditions.length - 1);
	return named.length === 0 ? subpath : `${subpath}[${named.join(".")}]`;
}

/**
 * Every file an `exports` entry resolves to, one per condition, nested ones
 * included. A `null` target publishes nothing.
 *
 * @param {string} subpath
 * @param {unknown} target
 * @param {readonly string[]} [conditions]
 * @returns {{ where: string; conditions: readonly string[]; target: string }[]}
 */
function conditionsOf(subpath, target, conditions = []) {
	if (typeof target === "string")
		return [{ where: whereOf(subpath, conditions), conditions, target }];
	if (target === null || typeof target !== "object") return [];
	return Object.entries(target).flatMap(([name, inner]) =>
		conditionsOf(subpath, inner, [...conditions, name]),
	);
}

/**
 * The lines one entry of the `exports` map records: what each condition it
 * resolves to publishes, `default` first. A module gives `export` lines, a
 * stylesheet gives `stylesheet` lines, and any other file publishes no name.
 *
 * A `types` condition is read through the module it describes: tsup builds
 * `dist/<name>.d.ts` from the same source as `dist/<name>.mjs`, so a `types`
 * condition that does not sit beside the module its own condition resolves to
 * throws — its names would otherwise go unrecorded, or be recorded from a
 * source that is not the one it declares.
 *
 * @param {string} subpath
 * @param {unknown} target
 */
function entrySurface(subpath, target) {
	const leaves = conditionsOf(subpath, target);
	const modules = leaves.filter(({ conditions }) => !conditions.includes("types"));
	for (const declared of leaves.filter(({ conditions }) => conditions.includes("types"))) {
		const twin = whereOf(
			subpath,
			declared.conditions.filter((name) => name !== "types"),
		);
		const runtime = modules.find(({ where }) => where === twin)?.target;
		if (runtime !== declared.target.replace(/\.d\.ts$/, ".mjs")) {
			throw new Error(
				`\`${twin}\` declares its types as ${declared.target}, and resolves to ` +
					`${runtime ?? "no module"}. A condition's types are recorded through the module ` +
					"built beside them, so this file will not pretend the two publish the same names.",
			);
		}
	}
	return modules
		.sort((a, b) => compareCodeUnits(a.where, b.where))
		.flatMap(({ where, target: file }) => {
			if (file.endsWith(".mjs")) return exportLines(where, file);
			if (file.endsWith(".css")) return stylesheetLines(subpath, file);
			return [];
		});
}

/**
 * `export` lines: the names one condition's module publishes.
 *
 * `dist/<name>.mjs` is built from `src/entries/<name>.ts`: tsup builds every
 * file in that directory and nothing else. A pairing that does not hold
 * throws, rather than silently recording nothing for that entry — a snapshot
 * that passes its own check while pinning none of the surface.
 *
 * @param {string} subpath The entry's subpath, with its condition when it is not `default`.
 * @param {string} target
 */
function exportLines(subpath, target) {
	const entry = target.replace(/^.*\/|\.mjs$/g, "");
	const source = join(REPO, "src", "entries", `${entry}.ts`);
	if (!existsSync(source)) {
		throw new Error(
			`\`${subpath}\` is published as ${target}, and there is no src/entries/${entry}.ts ` +
				"to build it from. Either the exports map or src/entries/ is wrong; this file " +
				"will not pretend the entry has no surface.",
		);
	}
	return sortedNames(entryExports(source)).map((name) => `export\t${subpath}\t${name}`);
}

/**
 * `stylesheet` lines: every CSS file an `exports` entry publishes, by the
 * specifier a stylesheet imports it with — the `style` condition that makes
 * `@import "rainbowindex"` work, the base and preset files, and each theme.
 *
 * tsup copies `src/styles/` into `dist/` as it is, so a published path is read
 * from `src/styles/` under the same name. A `*` entry is expanded against that
 * folder: every theme is a file someone imports by name, so deleting one shows
 * up as a deleted line. An entry that matches no file throws, for the same
 * reason a module entry does.
 *
 * @param {string} subpath
 * @param {string} target
 */
function stylesheetLines(subpath, target) {
	const pattern = new RegExp(`^${globPattern(target, "([^/]+)")}$`);
	const lines = readdirSync(join(REPO, "src", "styles"), { recursive: true })
		.sort()
		.map((path) => pattern.exec(`./dist/${path}`))
		.filter((match) => match !== null)
		.map(
			(match) => `stylesheet\t${subpath}\trainbowindex${subpath.slice(1).replace("*", match[1])}`,
		);
	if (lines.length === 0) {
		throw new Error(
			`\`${subpath}\` is published as ${target}, and src/styles/ has no file that ` +
				"tsup copies there. Either the exports map or src/styles/ is wrong.",
		);
	}
	return lines;
}

/**
 * `directive` lines: every `@name` the compiler accepts — `DIRECTIVE_NAMES_SET`,
 * which every activation check reads, imported from the engine's source as
 * every generator reads it (`lib/engine.mjs`).
 */
async function directives() {
	await import("./lib/engine.mjs");
	const { DIRECTIVE_NAMES_SET } = await import("../src/directives/names.js");
	return [...DIRECTIVE_NAMES_SET].sort().map((name) => `directive\t@${name}\t@${name}`);
}

/** `<kind>\t<where>\t<name>`: the exports, then the stylesheets, then the directives. */
async function compilerSurface() {
	const lines = Object.entries(
		JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).exports,
	).flatMap(([subpath, target]) => entrySurface(subpath, target));
	return [
		...lines.filter((line) => line.startsWith("export\t")),
		...lines.filter((line) => line.startsWith("stylesheet\t")),
		...(await directives()),
	];
}

// --------------------------------------------------------------------- the run

/**
 * A package this records, by the directory it is recorded from.
 *
 * @typedef {object} RecordedPackage
 * @property {string} dir
 * @property {() => string[] | Promise<string[]>} surface
 * @property {string} title
 * @property {readonly string[]} notes
 */

/** @type {Record<"rainbowindex", RecordedPackage>} */
export const PACKAGES = {
	rainbowindex: {
		dir: REPO,
		surface: compilerSurface,
		title: "The public surface of rainbowindex: `kind<TAB>where<TAB>name`.",
		notes: [
			"`export` lines name the subpath a module is imported by, and the condition",
			"in brackets when it is not `default`: `.[browser]` is what a browser bundle",
			"imports from `rainbowindex`.",
			"",
			"`stylesheet` lines are the files a stylesheet may `@import`, and",
			"`directive` lines are the `@name`s it may contain. No type system defends",
			"either, which is exactly why they are written down here.",
			"",
		],
	},
};

/**
 * A package's `public-api.txt`, from its surface.
 *
 * @param {RecordedPackage} pkg
 * @param {readonly string[]} surface
 * @returns {string}
 */
function render(pkg, surface) {
	const header = [
		pkg.title,
		"",
		"Generated by scripts/public-api.mjs. A name here has been published, so",
		"removing or renaming it is a breaking change, listed under `Removed` in the",
		"changelog. Adding one is free — `--check` only fails on names that left.",
		"",
		...pkg.notes,
		"Regenerate with `pnpm api:update`, and read the diff before you commit it:",
		"a line that disappears is the whole point of this file.",
	].map((line) => (line ? `# ${line}` : "#"));
	return `${[...header, "", ...surface].join("\n")}\n`;
}

/**
 * The lines a package's `public-api.txt` records, or null when it has none.
 *
 * @param {keyof typeof PACKAGES} name
 * @returns {string[] | null}
 */
export function recordedOf(name) {
	const snapshot = join(PACKAGES[name].dir, "public-api.txt");
	if (!existsSync(snapshot)) return null;
	return readFileSync(snapshot, "utf8")
		.split("\n")
		.filter((l) => l && !l.startsWith("#"));
}

/**
 * The recorded names the current surface no longer publishes: what `--check`
 * fails on. A name that arrived is not one.
 *
 * @param {readonly string[]} recorded
 * @param {readonly string[]} current
 * @returns {string[]}
 */
export function removedNames(recorded, current) {
	const now = new Set(current);
	return recorded.filter((l) => !now.has(l));
}

/**
 * Names that left the recorded snapshot fail the process; names that arrived
 * do not.
 *
 * @param {string[] | null} recorded
 * @param {readonly string[]} current
 */
function check(recorded, current) {
	if (recorded === null) {
		console.error("public-api.txt is missing. Run `pnpm api:update` and commit it.");
		process.exit(1);
	}
	const before = new Set(recorded);
	const removed = removedNames(recorded, current);
	const added = current.filter((l) => !before.has(l));
	if (removed.length > 0) {
		console.error(
			`${removed.length} published name${removed.length === 1 ? "" : "s"} removed or renamed:\n` +
				removed.map((l) => `  - ${l.replaceAll("\t", " / ")}`).join("\n") +
				"\n\nA name that leaves is a breaking change: a minor's before 1.0, a major's\n" +
				"after, and a `Removed` entry either way. If the removal is deliberate,\n" +
				"run `pnpm api:update`.",
		);
		process.exit(1);
	}
	console.log(
		added.length === 0
			? `public API unchanged (${current.length} names)`
			: `public API grew by ${added.length} — additive, nothing removed`,
	);
}

if (isMain(import.meta.url)) {
	const { values } = parseArgs({
		options: {
			package: { type: "string", default: "rainbowindex" },
			check: { type: "boolean", default: false },
		},
	});
	const name = values.package;
	if (!Object.hasOwn(PACKAGES, name)) {
		console.error(
			`public-api: --package=${name} is not a package this records: ${Object.keys(PACKAGES).join(" or ")}.`,
		);
		process.exit(1);
	}
	const key = /** @type {keyof typeof PACKAGES} */ (name);
	const pkg = PACKAGES[key];
	const current = await pkg.surface();
	if (values.check) check(recordedOf(key), current);
	else {
		emit(new Map([[join(pkg.dir, "public-api.txt"), render(pkg, current)]]), { check: false });
		console.log(`public-api.txt: ${current.length} names`);
	}
}
