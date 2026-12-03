/**
 * The process the engine runs in, read in one place: the environment, the
 * build's version, and the console.
 *
 * The engine runs from source, from the bundle tsup builds, and in a browser
 * through `rainbowindex/editor`, where `process` is not defined at all — there a
 * bare `process.env` is a ReferenceError rather than an absent value. So a
 * module a browser bundle can reach reads the environment through
 * {@link readEnv}, which is guarded once; a Node-only one may take
 * `process.env` as an injectable default instead.
 */

declare const __RI_VERSION__: string | undefined;

/** An environment variable, or undefined when it is unset or there is no process (a browser). */
export function readEnv(name: string): string | undefined {
	return typeof process !== "undefined" ? process.env?.[name] : undefined;
}

/**
 * The package version: what tsup injects as `__RI_VERSION__` when it builds
 * `dist/`, and "0.0.0-dev" when the engine runs from source. `rainbowindex
 * --version` and the editor entry's `version` both print this.
 */
export const VERSION: string = typeof __RI_VERSION__ !== "undefined" ? __RI_VERSION__ : "0.0.0-dev";

const IS_PROD = readEnv("NODE_ENV") === "production";

export const IS_DEV = !IS_PROD;

export function devWarn(message: string): void {
	if (!IS_PROD) console.warn(message);
}

/**
 * An unnumbered console line — `[RI-DEV] text`, a problem in the developer's
 * setup, or `[RI-DEBUG] text`, an internal trace — as it prints. Neither label
 * has a row in docs/diagnostics.md or ever reaches a sink, so neither is a
 * diagnostic; this is the one place they are spelled, and what the docs check
 * (`__tests__/core/diagnostics-parity.test.ts`) finds them by. The caller decides when
 * its line prints: in development ({@link devWarn}), or under `RI_DEBUG`
 * ({@link isRIDebug}).
 */
export function consoleLine(label: "RI-DEV" | "RI-DEBUG", text: string): string {
	return `[${label}] ${text}`;
}

/** An environment as a reader is handed one: the process's, or a test's. */
export type Env = Readonly<Record<string, string | undefined>>;

/**
 * A boolean environment variable as `env` states it: `1` or `true` is on, `0`
 * or `false` off, and anything else — unset included — says nothing, so the
 * caller's default holds. The one reading of an on/off variable
 * (docs/environment-variables.md): `RI_OFFLINE` is on only when it says so,
 * `RI_FETCH_FONTS` off only when it says so.
 */
export function envFlag(env: Env, name: string): boolean | undefined {
	const value = env[name];
	if (value === "1" || value === "true") return true;
	if (value === "0" || value === "false") return false;
	return undefined;
}

/**
 * Whether `RI_DEBUG` is set in `env` — to any non-empty value, as the docs
 * state it, not an {@link envFlag} — the process's when none is handed over:
 * the one reading of it across the codebase.
 */
export function isRIDebug(env?: Env): boolean {
	return !!(env === undefined ? readEnv("RI_DEBUG") : env.RI_DEBUG);
}

/**
 * Whether `RI_OFFLINE` is on in `env` ({@link envFlag}) — so nothing is
 * fetched: the one reading of it, for the CLI and the font loader alike. Takes
 * the environment rather than reading the process's, because both are handed
 * one.
 */
export function isOffline(env: Env): boolean {
	return envFlag(env, "RI_OFFLINE") === true;
}
