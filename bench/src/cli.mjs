// @ts-check

/**
 * What the bench's entry points share: reading their options, the sizes and
 * engines among them, and running a child process to completion. What they
 * write into `results/` is `results.mjs`'s.
 *
 * Every entry point is a module like any other: it exports what it computes,
 * and its command line is a `main()` that runs only when `node` was started
 * with it (`isMain`), so importing one runs nothing.
 */

import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { ENGINE_IDS } from "./engines/index.mjs";
import { DEFAULT_SIZES, SIZE_IDS } from "./tree.mjs";

/** @typedef {import("./engines/index.mjs").EngineId} EngineId */
/** @typedef {import("./tree.mjs").SizeId} SizeId */

/**
 * An option an entry point declares: `node:util`'s descriptor, for one value,
 * and whether the command line has to give it.
 *
 * @typedef {Omit<import("node:util").ParseArgsOptionDescriptor, "multiple"> & { required?: boolean }} Option
 */

/**
 * The values `readOptions` reads for `T`, by option: a boolean or a string as
 * its type says, and undefined only for an option with no default that is not
 * required.
 *
 * @template {Record<string, Option>} T
 * @typedef {{
 *   [K in keyof T]:
 *     | (T[K]["type"] extends "boolean" ? boolean : string)
 *     | (T[K] extends { required: true } | { default: string | boolean } ? never : undefined);
 * }} Values
 */

/**
 * The command line, read strictly: an option the script does not declare, or a
 * positional it does not take, throws — so a typo stops the run rather than
 * measuring the default — and so does a required option it does not give. A
 * leading `--`, which `pnpm run <script> -- …` passes through, is skipped. A
 * boolean option also takes its `--no-` spelling.
 *
 * @template {Record<string, Option>} T
 * @param {T} options
 * @param {{ positionals?: boolean; args?: readonly string[] }} [config] Whether
 *   positionals are taken, and the arguments to read, `process.argv`'s unless
 *   given.
 * @returns {{ values: Values<T>; positionals: string[] }}
 */
export function readOptions(options, { positionals = false, args = process.argv.slice(2) } = {}) {
	const parsed = parseArgs({
		args: args[0] === "--" ? args.slice(1) : args,
		options,
		strict: true,
		allowPositionals: positionals,
		allowNegative: true,
	});
	const values = /** @type {Record<string, unknown>} */ (parsed.values);
	const missing = Object.keys(options).filter(
		(name) => options[name].required && values[name] === undefined,
	);
	if (missing.length > 0) {
		throw new Error(`${missing.map((name) => `--${name}`).join(" and ")} must be given`);
	}
	return { values: /** @type {Values<T>} */ (values), positionals: parsed.positionals };
}

/**
 * An option's value as a number, which `node:util` reads as a string.
 *
 * @param {string} value
 * @param {string} name
 * @returns {number}
 */
export function numberOption(value, name) {
	const number = Number(value);
	if (value.trim() === "" || !Number.isFinite(number)) {
		throw new Error(`--${name} needs a number, got ${JSON.stringify(value)}`);
	}
	return number;
}

/**
 * An option's value as a whole number above zero: a count of runs, or of
 * milliseconds to spend, where none would measure nothing.
 *
 * @param {string} value
 * @param {string} name
 * @returns {number}
 */
export function positiveOption(value, name) {
	const number = numberOption(value, name);
	if (!Number.isInteger(number) || number <= 0) {
		throw new Error(`--${name} needs a whole number above zero, got ${JSON.stringify(value)}`);
	}
	return number;
}

/**
 * An option's value, which has to be one of `allowed`.
 *
 * @template {string} T
 * @param {string} value
 * @param {string} name What the value is, for the error.
 * @param {readonly T[]} allowed
 * @returns {T}
 */
export function choiceOption(value, name, allowed) {
	if (!allowed.includes(/** @type {T} */ (value))) {
		throw new Error(
			`unknown ${name} ${JSON.stringify(value)} — expected one of ${allowed.join(", ")}`,
		);
	}
	return /** @type {T} */ (value);
}

/**
 * A comma-separated option as its items, each one of `allowed`, and at least
 * one of them.
 *
 * @template {string} T
 * @param {string} value
 * @param {string} name What an item is, for the error.
 * @param {readonly T[]} allowed
 * @returns {T[]}
 */
export function listOption(value, name, allowed) {
	const items = value
		.split(",")
		.map((item) => item.trim())
		.filter(Boolean);
	if (items.length === 0) throw new Error(`no ${name} given — expected ${allowed.join(", ")}`);
	return items.map((item) => choiceOption(item, name, allowed));
}

/**
 * `--sizes`: the trees to measure, comma-separated, and `DEFAULT_SIZES` when
 * the option is not given.
 *
 * @param {string | undefined} value
 * @returns {SizeId[]}
 */
export function sizesOption(value) {
	return value === undefined ? [...DEFAULT_SIZES] : listOption(value, "size", SIZE_IDS);
}

/**
 * `--engines`: the engines to measure, comma-separated, and every engine when
 * the option is not given.
 *
 * @param {string | undefined} value
 * @returns {EngineId[]}
 */
export function enginesOption(value) {
	return value === undefined ? [...ENGINE_IDS] : listOption(value, "engine", ENGINE_IDS);
}

/**
 * Runs a command to completion: its stdout, and how long it took from spawn to
 * exit. A non-zero exit rejects with its stderr.
 *
 * @param {string} command
 * @param {readonly string[]} args
 * @param {{ cwd: string; stdout?: boolean }} options `stdout: false` discards the
 *   output, so a timed command pays nothing for being read.
 * @returns {Promise<{ stdout: string; stderr: string; ms: number }>}
 */
export function spawnCollect(command, args, { cwd, stdout: capture = true }) {
	return new Promise((resolve, reject) => {
		const started = performance.now();
		const child = spawn(command, args, {
			cwd,
			stdio: ["ignore", capture ? "pipe" : "ignore", "pipe"],
		});
		let stdout = "";
		let stderr = "";
		child.stdout?.on("data", (data) => {
			stdout += data;
		});
		child.stderr?.on("data", (data) => {
			stderr += data;
		});
		child.on("error", reject);
		child.on("close", (code) => {
			const ms = performance.now() - started;
			if (code === 0) resolve({ stdout, stderr, ms });
			else reject(new Error(`${command} ${args.join(" ")} exited ${code}\n${stderr.trim()}`));
		});
	});
}
