// @ts-check

/**
 * What the bench's entry points share: reading their options, each kind of
 * option parsing its own value, the sizes and engines among them, and running a
 * child process to completion.
 *
 * Every entry point is a module like any other: it exports what it computes,
 * and its command line is a `main()` that runs only when `node` was started
 * with it (`isMain`), so importing one runs nothing.
 */

import { spawn } from "node:child_process";
import { parseArgs } from "node:util";
import { ENGINE_IDS } from "./engines/index.mjs";
import { DEFAULT_SIZES, SIZE_IDS } from "./tree.mjs";

/**
 * An option an entry point declares, with a value: how what `node:util` read
 * becomes the value the entry point is handed. `parse` is given undefined when
 * the command line left the option out, and the option's name, for its errors.
 *
 * @template T
 * @typedef {{ type: "string"; parse(value: string | undefined, name: string): T }} Option
 */

/**
 * An option an entry point declares as a switch, `--name` or `--no-name`.
 *
 * @typedef {{ type: "boolean"; parse(value: boolean | undefined): boolean }} Flag
 */

/**
 * The command line, read strictly: an option the script does not declare, or a
 * positional, throws — so a typo stops the run rather than measuring the
 * default — and so does a value its option refuses. A leading `--`, which
 * `pnpm run <script> -- …` passes through, is skipped. A boolean option also
 * takes its `--no-` spelling.
 *
 * @template {Record<string, Option<unknown> | Flag>} T
 * @param {T} options
 * @param {readonly string[]} [args] The arguments to read, `process.argv`'s
 *   unless given.
 * @returns {{ [K in keyof T]: ReturnType<T[K]["parse"]> }} Each option's value.
 */
export function readArgs(options, args = process.argv.slice(2)) {
	const { values } = parseArgs({
		args: args[0] === "--" ? args.slice(1) : [...args],
		options: Object.fromEntries(
			Object.entries(options).map(([name, { type }]) => [name, { type }]),
		),
		strict: true,
		allowPositionals: false,
		allowNegative: true,
	});
	// `node:util` read each value as its option's `type` says.
	const read = /** @type {Record<string, any>} */ (values);
	return /** @type {{ [K in keyof T]: ReturnType<T[K]["parse"]> }} */ (
		Object.fromEntries(
			Object.entries(options).map(([name, option]) => [name, option.parse(read[name], name)]),
		)
	);
}

/**
 * A switch, `fallback` when it is left out.
 *
 * @param {boolean} fallback
 * @returns {Flag}
 */
export function flag(fallback) {
	return { type: "boolean", parse: (value) => value ?? fallback };
}

/**
 * A string, undefined when it is left out.
 *
 * @returns {Option<string | undefined>}
 */
export function text() {
	return { type: "string", parse: (value) => value };
}

/**
 * @param {string} value
 * @param {string} name
 */
function toNumber(value, name) {
	const number = Number(value);
	if (value.trim() === "" || !Number.isFinite(number)) {
		throw new Error(`--${name} needs a number, got ${JSON.stringify(value)}`);
	}
	return number;
}

/**
 * A number, `fallback` when it is left out.
 *
 * @template {number | undefined} F
 * @param {F} fallback
 * @returns {Option<number | F>}
 */
export function number(fallback) {
	return {
		type: "string",
		parse: (value, name) => (value === undefined ? fallback : toNumber(value, name)),
	};
}

/**
 * A whole number above zero, `fallback` when it is left out: a count of runs,
 * or of milliseconds to spend, where none would measure nothing.
 *
 * @param {number} fallback
 * @returns {Option<number>}
 */
export function positive(fallback) {
	return {
		type: "string",
		parse(value, name) {
			if (value === undefined) return fallback;
			const number = toNumber(value, name);
			if (!Number.isInteger(number) || number <= 0) {
				throw new Error(`--${name} needs a whole number above zero, got ${JSON.stringify(value)}`);
			}
			return number;
		},
	};
}

/**
 * @template {string} T
 * @param {string} value
 * @param {string} name What the value is, for the error.
 * @param {readonly T[]} allowed
 * @returns {T}
 */
function oneOf(value, name, allowed) {
	if (!allowed.includes(/** @type {T} */ (value))) {
		throw new Error(
			`unknown ${name} ${JSON.stringify(value)} — expected one of ${allowed.join(", ")}`,
		);
	}
	return /** @type {T} */ (value);
}

/**
 * One of `allowed`, `fallback` when it is left out, and required when there is
 * no fallback.
 *
 * @template {string} T
 * @param {readonly T[]} allowed
 * @param {NoInfer<T>} [fallback]
 * @returns {Option<T>}
 */
export function choice(allowed, fallback) {
	return {
		type: "string",
		parse(value, name) {
			if (value !== undefined) return oneOf(value, name, allowed);
			if (fallback === undefined) throw new Error(`--${name} must be given`);
			return fallback;
		},
	};
}

/**
 * A comma-separated list, each item one of `allowed` and at least one of them,
 * and `fallback` when it is left out.
 *
 * @template {string} T
 * @param {string} item What an item is, for the error.
 * @param {readonly T[]} allowed
 * @param {readonly NoInfer<T>[]} fallback
 * @returns {Option<T[]>}
 */
function listOf(item, allowed, fallback) {
	return {
		type: "string",
		parse(value) {
			if (value === undefined) return [...fallback];
			const items = value
				.split(",")
				.map((entry) => entry.trim())
				.filter(Boolean);
			if (items.length === 0) throw new Error(`no ${item} given — expected ${allowed.join(", ")}`);
			return items.map((entry) => oneOf(entry, item, allowed));
		},
	};
}

/** `--sizes`: the trees to measure, and `DEFAULT_SIZES` when it is left out. */
export const sizes = () => listOf("size", SIZE_IDS, DEFAULT_SIZES);

/** `--engines`: the engines to measure, and every engine when it is left out. */
export const engines = () => listOf("engine", ENGINE_IDS, ENGINE_IDS);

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
