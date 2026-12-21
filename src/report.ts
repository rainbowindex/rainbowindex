/**
 * Where a diagnostic is said.
 *
 * A problem is a {@link Diagnostic}, made once where it is found (`diagnostic()`
 * in diagnostics.ts), and handed to a {@link Report}. Every function that can
 * find a problem takes a `report: Report` and calls `report.report(diagnostic(…))`.
 * A caller that wants silence passes {@link DISCARD}, one that wants to hold what
 * a call reported passes {@link collect}'s, and the console is {@link DEV_CONSOLE}
 * or {@link CONSOLE}. A compile's Report is the sink (`DiagnosticSink`), which
 * alone has a policy. Internally the Report is required; a public function a
 * host may call without one takes it optionally, and an absent one is
 * {@link DISCARD}. No signature takes a `string[]`, and no code is read back
 * out of text.
 *
 * What a Report does to what passes through it on the way to another is one of
 * the helpers here, not a literal at the call: {@link replay} hands a held list
 * on, {@link placed} places each diagnostic as it passes,
 * and {@link once} says each problem once.
 */

import type { DevOnlyCode, RiCode } from "./diagnostic-codes.generated.js";
import { type Diagnostic, placedAt, type Span } from "./diagnostics.js";
import { devWarn } from "./runtime.js";

/**
 * A Report that hears only the codes `C`. A function that says nothing else
 * takes one, so the console ({@link DEV_CONSOLE}) can be handed to it exactly
 * when every code it says is one the console takes. Any {@link Report} is one.
 * `report` is a property, not a method, so the code is checked where a Report
 * is handed on, not only where one is called: the console handed to a
 * function that may say anything does not compile.
 */
export interface ReportOf<C extends RiCode> {
	readonly report: (diagnostic: Diagnostic<C>) => void;
}

/** Where a diagnostic of any code is reported. What happens to it is the Report's policy. */
export type Report = ReportOf<RiCode>;

/** A Report that drops everything: what a caller passes when it wants silence. */
export const DISCARD: Report = Object.freeze({ report: () => undefined });

/** A Report that keeps what it hears, for the caller to read back as `found`. */
export interface Collector extends Report {
	/** Every diagnostic reported, in order, repeats kept. */
	readonly found: readonly Diagnostic[];
}

/**
 * A Report that keeps every diagnostic it hears, in order: what one call
 * reported, held to be replayed or read. No dedupe, budget or `ri-disable`,
 * which are a sink's (`DiagnosticSink`).
 */
export function collect(): Collector {
	const found: Diagnostic[] = [];
	return {
		found,
		report(diagnostic) {
			found.push(diagnostic);
		},
	};
}

/**
 * The dev console as a Report: each diagnostic's message through
 * {@link devWarn}, so printed in development and dropped in production. No
 * dedupe, budget or `ri-disable` reaches it.
 *
 * Where a diagnostic has no build to report to: a call made at runtime, or a
 * disk walk a Node surface makes before any compile has a sink. It takes only
 * the codes docs/diagnostics.md lists as said only here ({@link DevOnlyCode}),
 * so a code the reference does not list does not compile, reported here or
 * handed on.
 */
export const DEV_CONSOLE: ReportOf<DevOnlyCode> = Object.freeze({
	report: (found: Diagnostic) => devWarn(found.message),
});

/**
 * The console as a Report in every environment, production included: for a
 * runtime warning that names an answer that is wrong or a class that was
 * dropped. How often one repeats is the caller's, through {@link throttled}.
 */
export const CONSOLE: Report = Object.freeze({
	report: (found: Diagnostic) => console.warn(found.message),
});

/**
 * `report`, saying each code at most once per `ms`, the first at once: for a
 * warning whose cause repeats on every call, which a log should keep showing
 * without being flooded by it, and which a one-time warning is too easy to
 * miss for.
 */
export function throttled<C extends RiCode>(report: ReportOf<C>, ms: number): ReportOf<C> {
	const last = new Map<RiCode, number>();
	return {
		report: (found) => {
			const now = Date.now();
			if (now - (last.get(found.code) ?? Number.NEGATIVE_INFINITY) < ms) return;
			last.set(found.code, now);
			report.report(found);
		},
	};
}

/** Report each of `found` to `into`, in order: a held list handed on. */
export function replay(found: Iterable<Diagnostic>, into: Report): void {
	for (const each of found) into.report(each);
}

/** `into`, hearing each diagnostic placed at `span` where it carries no span of its own ({@link placedAt}). */
export function placed(into: Report, span: Span | undefined): Report {
	return span === undefined ? into : { report: (found) => into.report(placedAt(found, span)) };
}

/**
 * `into`, hearing each diagnostic once per `keyOf`, for a surface that shows
 * less than a diagnostic carries: a terminal prints the message, not the span.
 */
export function once(into: Report, keyOf: (found: Diagnostic) => string): Report {
	const said = new Set<string>();
	return {
		report: (found) => {
			const key = keyOf(found);
			if (said.has(key)) return;
			said.add(key);
			into.report(found);
		},
	};
}
