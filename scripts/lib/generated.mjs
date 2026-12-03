// @ts-check

/**
 * What every generator in this repository shares, in one import: the header its
 * files carry, the check that it returns what its row declares, writing what it
 * generated, and running as a command.
 *
 * A generator exports a pure `generate()` that takes no arguments, returns its
 * files as path from the repository root → body and reads nothing from the
 * network, and ends in `await command(import.meta.url, generate)`. Its row in
 * the registry (`../generators.mjs`) is the one statement of what it is: the
 * paths it returns are held to the row's `writes` here, every time it runs, and
 * its header names the row's command. `__tests__/generated.test.ts` calls the
 * same `generate()` through {@link generatedFiles} and fails when a committed
 * file is not what it returns.
 *
 * Plain Node, no hooks: a generator that reads the engine's sources has them
 * resolved by `./engine.mjs`, which the registry preloads.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generatorOf } from "../generators.mjs";
import { wrapDocComment } from "./layout.mjs";
import { isMain, ROOT } from "./repo.mjs";
import { globPattern } from "./text.mjs";

export { ROOT };

/** @typedef {ReadonlyMap<string, string>} Files Absolute path → body. */
/** @typedef {import("../generators.mjs").Generator} Generator */

/**
 * Whether a path of the registry, or of `biome.json`'s exclusions, names `file`
 * (both from the repository root): is it, holds it as a folder (a trailing
 * `/`), or matches it as a glob, whose `*` stays inside one folder and whose
 * double star and slash stand for any folders.
 *
 * @param {string} path
 * @param {string} file
 * @returns {boolean}
 */
export function pathNames(path, file) {
	if (path.endsWith("/")) return file.startsWith(path);
	const pattern = path
		.split("**/")
		.map((part) => globPattern(part, "[^/]*"))
		.join("(?:.*/)?");
	return new RegExp(`^${pattern}$`).test(file);
}

/**
 * What `generator` writes, by absolute path: `returned`, its `generate()`'s
 * files from the repository root, held to the row's `writes` — every file it
 * returns is one the row declares, and every path the row declares names one it
 * returns. A file it writes and does not declare is one whose readers may run
 * before it.
 *
 * @param {Generator} generator
 * @param {ReadonlyMap<string, string>} returned
 * @returns {Files}
 */
export function generatedFiles(generator, returned) {
	const files = [...returned.keys()];
	const wrong = [
		...files
			.filter((file) => !generator.writes.some((path) => pathNames(path, file)))
			.map((file) => `writes ${file}, which its row does not declare`),
		...generator.writes
			.filter((path) => !files.some((file) => pathNames(path, file)))
			.map((path) => `declares ${path} and writes no such file`),
	];
	if (wrong.length > 0) {
		throw new Error(`${generator.script} ${wrong.join("; ")} (scripts/generators.mjs)`);
	}
	return new Map([...returned].map(([file, body]) => [resolve(ROOT, file), body]));
}

/**
 * A generated module's opening doc comment: `lead`, what the module is, then
 * the line that says what writes it — the generator's command, the check that
 * holds the file to it, and `why` the file is not to be edited by hand — then
 * `tail` when there is more to say. `lead` and `tail` are the comment's lines
 * without their ` * `, wrapped as they are to be read; an empty one is a blank
 * line.
 *
 * @param {string} url The generator's `import.meta.url`.
 * @param {{ readonly lead: readonly string[]; readonly why: string; readonly tail?: readonly string[] }} doc
 * @returns {string[]}
 */
export function moduleDoc(url, { lead, why, tail = [] }) {
	const { command } = generatorOf(relative(ROOT, fileURLToPath(url)));
	/** @param {string} line */
	const commented = (line) => (line === "" ? " *" : ` * ${line}`);
	return [
		"/**",
		...lead.map(commented),
		" *",
		...wrapDocComment(
			`GENERATED FILE — \`${command}\` writes it, and \`__tests__/generated.test.ts\` fails when it is not what the script produces. Do not edit: ${why}`,
		),
		...(tail.length === 0 ? [] : [" *", ...tail.map(commented)]),
		" */",
	];
}

/**
 * The files under `directory` that `files` does not hold, by absolute path.
 *
 * An entry whose name starts with a dot is no output and is never stray: SMB
 * keeps a deleted file that is still open as `.smbdelete…` until its last
 * handle closes, and a desktop leaves its `.DS_Store`.
 *
 * @param {string} directory
 * @param {Files} files
 * @returns {string[]}
 */
function strayFiles(directory, files) {
	if (!existsSync(directory)) return [];
	return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
		if (entry.name.startsWith(".")) return [];
		const path = resolve(directory, entry.name);
		if (entry.isDirectory()) return strayFiles(path, files);
		return files.has(path) ? [] : [path];
	});
}

/**
 * Writes each file whose body differs from the one on disk and leaves the rest
 * alone, so an unchanged file keeps its timestamp and a watcher sees nothing.
 * Each folder in `owned` holds these files and nothing else: what else is there
 * is an output its generator has retired and is removed, file by file. Folders
 * stay, because SMB refuses to remove one that holds a file another client
 * still has open.
 *
 * With `check` it writes and removes nothing: it names each file either would
 * touch, and fails the process when there is one.
 *
 * @param {Files} files
 * @param {{ readonly check: boolean; readonly owned?: readonly string[] }} options
 * @returns {{ changed: string[]; stray: string[] }} What changed and what was
 *   removed, or would have been.
 */
export function emit(files, { check, owned = [] }) {
	const stray = owned.flatMap((folder) => strayFiles(folder, files));
	const changed = [...files].filter(
		([path, body]) => !existsSync(path) || readFileSync(path, "utf8") !== body,
	);
	if (check) {
		for (const [path] of changed) {
			console.error(`${relative(process.cwd(), path)} is out of date: run this without --check`);
		}
		for (const path of stray) {
			console.error(
				`${relative(process.cwd(), path)} is no file the generator writes: run this without --check`,
			);
		}
		if (changed.length + stray.length > 0) process.exitCode = 1;
	} else {
		for (const path of stray) rmSync(path, { force: true });
		for (const [path, body] of changed) {
			mkdirSync(dirname(path), { recursive: true });
			writeFileSync(path, body);
		}
	}
	return { changed: changed.map(([path]) => path), stray };
}

/**
 * Runs a generator as a command, when `url` is the script `node` was started
 * with: `emit`s what `generate` returns ({@link generatedFiles}), `--check`
 * from the command line, and names each file it wrote.
 *
 * @param {string} url
 * @param {() => ReadonlyMap<string, string> | Promise<ReadonlyMap<string, string>>} generate
 * @returns {Promise<void>}
 */
export async function command(url, generate) {
	if (!isMain(url)) return;
	const check = process.argv.includes("--check");
	const generator = generatorOf(relative(ROOT, fileURLToPath(url)));
	const files = generatedFiles(generator, await generate());
	const { changed } = emit(files, { check });
	if (changed.length === 0) {
		console.log(
			`${relative(ROOT, fileURLToPath(url))}: ${files.size} generated file(s) up to date`,
		);
	}
	if (check) return;
	for (const path of changed) console.log(`wrote ${relative(process.cwd(), path)}`);
}
