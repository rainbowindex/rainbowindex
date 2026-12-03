/**
 * What `ri()` is handed, read into the classes it merges: class strings split
 * into classes, nested arrays read in place, falsy holes skipped, and the caps
 * that keep a hostile input (user-controlled strings reaching `ri()` in SSR)
 * from costing more than a bounded amount of work, each of which warns when it
 * drops something.
 *
 * Input hygiene only: nothing here knows what a class claims. The merge loop
 * that does is merge/index.ts.
 */

import { classTokens } from "../chars.js";
import { diagnostic } from "../diagnostics.js";
import { CONSOLE, DEV_CONSOLE, throttled } from "../report.js";
import type { ClassInput } from "./index.js";

// ---------------------------------------------------------------------------
// Caps
// ---------------------------------------------------------------------------

/** Maximum nesting depth for ClassInput arrays to prevent stack overflow. */
const MAX_FLATTEN_DEPTH = 10;
/** Maximum length for a single class name token. A longer token is dropped,
 *  and RI-2006 says so, to prevent memory abuse in SSR scenarios where
 *  user-controlled strings reach ri(). */
const MAX_CLASS_NAME_LENGTH = 500;
/** Maximum total number of class tokens to process per ri() call.
 *  Prevents memory amplification from user-controlled SSR input
 *  (e.g. ri(new Array(100000).fill('a'))). */
const MAX_TOTAL_CLASSES = 10_000;

// ---------------------------------------------------------------------------
// Warnings
// ---------------------------------------------------------------------------

/**
 * How often an input warning repeats: once a minute for each code. Its cause
 * repeats on every call, and a warning said once is too easy to miss in a log
 * (report.ts's `throttled`).
 */
const WARNING_THROTTLE_MS = 60_000;

/**
 * The console in every environment: a dropped class is a wrong answer in
 * production too, and a styling regression no one can trace without it.
 */
const RUNTIME = throttled(CONSOLE, WARNING_THROTTLE_MS);

/**
 * The dev console: a misuse the developer fixes in their own code, not a
 * wrong answer a production log needs to carry.
 */
const DEV_RUNTIME = throttled(DEV_CONSOLE, WARNING_THROTTLE_MS);

const warnFlattenDepth = (): void =>
	RUNTIME.report(
		diagnostic(
			"RI-2011",
			`ri() input nesting exceeds maximum depth of ${MAX_FLATTEN_DEPTH}. Deeper inputs were dropped. Flatten your class arrays to avoid this limit.`,
		),
	);
const warnTotalClasses = (): void =>
	RUNTIME.report(
		diagnostic(
			"RI-2012",
			`ri() input exceeds ${MAX_TOTAL_CLASSES} class limit. Excess classes are dropped to prevent memory exhaustion.`,
		),
	);
const warnClassLength = (cls: string): void =>
	RUNTIME.report(
		diagnostic(
			"RI-2006",
			`Class name exceeds ${MAX_CLASS_NAME_LENGTH} character limit and was dropped: "${cls.slice(0, 40)}…". This is a safety guard against adversarial input in SSR. If this is intentional, shorten the class name.`,
		),
	);
const warnNonStringInput = (input: unknown): void =>
	DEV_RUNTIME.report(
		diagnostic(
			"RI-2015",
			`ri() inputs must be strings, arrays or falsy, and this one is ${typeof input}. It was skipped. Object syntax ({ class: condition }) isn't supported. Use \`condition && "class"\` instead.`,
		),
	);

// ---------------------------------------------------------------------------
// Flattening
// ---------------------------------------------------------------------------

/**
 * The cache key of inputs that are all strings or falsy, read straight off the
 * arguments: their non-empty strings joined with "\x00" — "" when there are
 * none. Null when an input is anything else, whose key is the class list it
 * flattens to.
 */
export function rawKeyOf(inputs: readonly ClassInput[]): string | null {
	let key = "";
	for (const input of inputs) {
		if (typeof input === "string") {
			if (input !== "") key = key === "" ? input : `${key}\x00${input}`;
		} else if (input) {
			return null;
		}
	}
	return key;
}

/**
 * The classes of `inputs`, in order: strings split as a class attribute is
 * ({@link classTokens}), arrays read in place, falsy holes skipped — within the
 * caps above, each of which warns when it drops something.
 */
export function flattenInputs(inputs: readonly ClassInput[]): string[] {
	const result: string[] = [];
	flattenInto(result, inputs, 0);
	return result;
}

/** Push the classes of `inputs`, an array `depth` levels down; false once the class cap ends the flatten. */
function flattenInto(result: string[], inputs: readonly ClassInput[], depth: number): boolean {
	for (const input of inputs) {
		if (!input) continue;
		if (Array.isArray(input)) {
			if (depth + 1 > MAX_FLATTEN_DEPTH) {
				warnFlattenDepth();
				continue;
			}
			if (!flattenInto(result, input, depth + 1)) return false;
		} else if (typeof input !== "string") {
			// clsx-style objects ({ active: true }) and numbers are not supported —
			// skip instead of crashing the render path.
			warnNonStringInput(input);
		} else if (!pushClasses(result, input)) {
			return false;
		}
	}
	return true;
}

/** Push the classes of one class list; false once the class cap is reached. */
function pushClasses(result: string[], input: string): boolean {
	// Split as a class attribute, `@apply` and the compiler split a class list:
	// on ASCII whitespace only. A token holding a space matches no class the
	// compiler emits, so a bracket does not keep one whole; a no-break space is
	// part of the class beside it, as the browser reads it.
	for (const cls of classTokens(input)) {
		if (result.length >= MAX_TOTAL_CLASSES) {
			warnTotalClasses();
			return false;
		}
		if (cls.length <= MAX_CLASS_NAME_LENGTH) {
			result.push(cls);
		} else {
			warnClassLength(cls);
		}
	}
	return true;
}
