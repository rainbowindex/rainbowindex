/**
 * The codes a surface reported, read one way whatever channel carried them.
 *
 * Problems reach a test as structured `Diagnostic`s (a compile's or an
 * analysis's `diagnostics`, a `DiagnosticSink`'s), as PostCSS `Warning`s whose
 * `text` is the `[RI-NNNN] …` string, and as plain strings. Reading a code
 * back out of one by substring is how a test ends up matching RI-1040's message
 * when it meant the code that message quotes; `warningCode` (src/editor/compat.ts)
 * is the anchored reader the editor entry publishes, so it is the one used here.
 *
 * A function that takes a Report is run through {@link hearing}, which hands
 * it a collector and reads back the `Diagnostic`s it kept: the code and the
 * file are fields, and the text is read only where the text is the point.
 * Strings are read only where text is all a surface gives — PostCSS warnings,
 * and what a command printed.
 *
 * A kit helper that runs a stage hands back what it reported as one spread,
 * {@link heard}: `warnings` and `codes`, read the one way, and `found`, the
 * diagnostics themselves, where it has them ({@link Said}). A test reads a kit
 * result by those fields, and `codesOf` and `messagesOf` are for the sources
 * the kit does not wrap — a sink, a compile's own result.
 *
 * A stop is asserted the same way, by its code: {@link throwsDiagnostic}, for
 * `toThrow` and `rejects.toThrow`, matches the `DiagnosticError` a deliberate
 * stop is, and nothing else thrown — so a crash cannot pass for a refusal.
 */

import { expect } from "vitest";
import type { Diagnostic, RiCode } from "../../../src/diagnostics.js";
import { warningCode } from "../../../src/editor/compat.js";
import { collect, type Report } from "../../../src/report.js";

/** One reported problem: a warning string, a `Diagnostic`, or a PostCSS `Warning`. */
export type Reported =
	| string
	| { readonly code: string | null; readonly message?: string; readonly text?: string }
	| { readonly text: string };

type Many = Iterable<Reported>;

/**
 * Anything that carries reported problems: one of them, a list of them, or an
 * object holding them as `diagnostics` (a result, a sink), in its `sink` (an
 * analysis, a project compile), as `found` (a `collect()`), or as `warnings`
 * (the PostCSS `Result`'s `warnings()`, the text `runPostcss` read out of
 * them).
 */
export type ReportSource =
	| Reported
	| Many
	| { readonly sink: { readonly diagnostics: Many } }
	| { readonly diagnostics: Many }
	| { readonly found: Many }
	| { readonly warnings: Many | (() => Many) };

function isReported(value: unknown): value is Reported {
	if (typeof value === "string") return true;
	if (typeof value !== "object" || value === null) return false;
	return "code" in value || ("text" in value && typeof value.text === "string");
}

/**
 * The reported problems a source carries, in order. A result with a `sink` as
 * well as `diagnostics` — `analyzeProjectCSS`'s, whose `diagnostics` is what
 * the sink held when the analysis ended — is read by the sink's, which holds
 * everything said since too; {@link ownCodes} reads the `diagnostics` alone.
 * An object with a `code` field is one problem rather than a holder of them.
 */
function reportedOf(source: ReportSource): Reported[] {
	if (isReported(source)) return [source];
	if ("sink" in source) return [...source.sink.diagnostics];
	if ("diagnostics" in source) return [...source.diagnostics];
	if ("found" in source) return [...source.found];
	if ("warnings" in source) {
		const { warnings } = source;
		return [...(typeof warnings === "function" ? warnings.call(source) : warnings)];
	}
	return [...source];
}

/** What a reported problem says, in full. */
function messageOf(reported: Reported): string {
	if (typeof reported === "string") return reported;
	if ("message" in reported && reported.message !== undefined) return reported.message;
	return reported.text ?? "";
}

/** A reported problem's code, read from the field when it has one and from its text when not. */
function reportedCode(reported: Reported): string | null {
	if (typeof reported === "object" && "code" in reported) return reported.code;
	return warningCode(messageOf(reported));
}

/**
 * The code of each reported problem, in the order they were reported, repeats
 * kept. One that carries no code is listed by its whole message, so an
 * assertion on codes still shows it rather than dropping it:
 *
 *     expect(codesOf(result)).toEqual(["RI-1041"]);
 *     expect(codesOf(result)).toContain("RI-1106"); // others incidental
 */
export function codesOf(source: ReportSource): string[] {
	return reportedOf(source).map((reported) => reportedCode(reported) ?? messageOf(reported));
}

/**
 * The codes of the problems a result raised itself — its `diagnostics` alone —
 * where {@link codesOf} reads everything its `sink` heard. The two differ for
 * an analysis or a project compile, whose sink also holds what an earlier
 * stage said: a suite that means the narrower list says so with this, rather
 * than with a `.map((d) => d.code)` a reader cannot tell from `codesOf`.
 */
export function ownCodes(result: { readonly diagnostics: Many }): string[] {
	return codesOf([...result.diagnostics]);
}

/**
 * The message of each reported problem `source` carries, in order — the text a
 * build prints — for a test that asserts on it. Read as {@link codesOf} reads
 * the codes, so the two lists always line up.
 */
export function messagesOf(source: ReportSource): string[] {
	return reportedOf(source).map(messageOf);
}

/** What one run of a stage reported: each message, in order, and its code. */
export interface Heard {
	readonly warnings: readonly string[];
	readonly codes: readonly string[];
}

/**
 * {@link Heard} of `source`, for a kit result to spread over what the stage
 * returned — `{ ...rendered, ...heard(warnings) }` — so every helper says what
 * a run reported in the one shape.
 */
export function heard(source: ReportSource): Heard {
	return { warnings: messagesOf(source), codes: codesOf(source) };
}

/** What one run reported: the diagnostics themselves, spans and all, and their {@link Heard} reading. */
export interface Said extends Heard {
	readonly found: readonly Diagnostic[];
}

/** What a reader returned, beside what it reported: {@link hearing}'s answer. */
export interface Hearing<T> extends Said {
	readonly value: T;
}

/**
 * What `read` returned, beside what it reported to the Report it was handed —
 * the diagnostics themselves (`found`) and their {@link heard} reading. The
 * one place a test makes a collector: a reader that takes a Report is run
 * through this, so what it said cannot go unread. A reader that answers a
 * promise is heard once it settles, everything it said by then included.
 *
 *     const { value, codes } = hearing((report) => parseSource(prelude, report));
 *     const { value: fonts } = await hearing((report) => resolve(slots, report));
 */
export function hearing<T>(read: (report: Report) => Promise<T>): Promise<Hearing<T>>;
export function hearing<T>(read: (report: Report) => T): Hearing<T>;
export function hearing<T>(
	read: (report: Report) => T | Promise<T>,
): Hearing<T> | Promise<Hearing<T>> {
	const said = collect();
	const answer = (value: T): Hearing<T> => ({ value, found: said.found, ...heard(said.found) });
	const value = read(said);
	return value instanceof Promise ? value.then(answer) : answer(value as T);
}

/**
 * `value`, when the run that read it — `read`, a kit result — reported
 * nothing; a run that warned throws, listing its warnings. This is how a
 * quiet reader stands beside its loud twin: `themeOf` beside `readTheme`,
 * `declsOf` beside `resolveClass`. `label` names the quiet call in the
 * message, and `loud` the call that returns the warnings to assert on:
 *
 *     export const themeOf = (css = "") => {
 *     	const read = readTheme(css);
 *     	return quiet("themeOf()", "readTheme()", read, read.theme);
 *     };
 */
export function quiet<T>(label: string, loud: string, read: Heard, value: T): T {
	if (read.warnings.length > 0) {
		throw new Error(
			`${label} warned; read it with ${loud} to assert on:\n${read.warnings.join("\n")}`,
		);
	}
	return value;
}

/**
 * A deliberate stop, asserted by its code: what `toThrow` and `rejects.toThrow`
 * match a `DiagnosticError` carrying `code`'s diagnostic by. Never the message
 * read back as text, and never just any error, so a crash — a `TypeError` that
 * happens to hold the expected words — fails. `text` is what the message has to
 * say besides, for a test whose point is the wording. Typed as the `Error` `toThrow`
 * takes; it is a matcher.
 *
 *     expect(() => parse(["--nope"])).toThrow(throwsDiagnostic("RI-1621"));
 *     await expect(build(root)).rejects.toThrow(throwsDiagnostic("RI-1605", "nope.css"));
 */
export function throwsDiagnostic(code: RiCode, text?: string | RegExp): Error {
	const said =
		text === undefined
			? {}
			: {
					message:
						typeof text === "string" ? expect.stringContaining(text) : expect.stringMatching(text),
				};
	return expect.objectContaining({ diagnostic: expect.objectContaining({ code, ...said }) });
}

/** The full message of each reported problem whose code is `code`, in order. */
export function withCode(source: ReportSource, code: string): string[] {
	return reportedOf(source)
		.filter((reported) => reportedCode(reported) === code)
		.map(messageOf);
}
