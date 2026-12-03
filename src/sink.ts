/**
 * Where a compile's diagnostics go: deduplicated, silenced by `ri-disable`, and
 * held to a budget.
 *
 * Every diagnostic has a code, `RI-NNNN`, and the code's first digit is its
 * severity (`severityForCode` in diagnostics.ts): RI-0xxx and RI-2xxx are
 * errors — a broken build or a broken call — and RI-1xxx is advice. The codes
 * themselves are listed in one place, docs/diagnostics.md, which the site
 * builds a page per code from; a parity test holds `src/` to that table in both
 * directions.
 *
 * ## The model
 *
 * The sink is the Report a compile's diagnostics end in: it deduplicates across
 * the compile, keeps the budget and applies every `ri-disable` comment — file-wide, next-line and per
 * entry — and the `diagnostics` every public result carries are the ones it
 * kept. No result carries them a second time as text: a surface that prints
 * prints each diagnostic's `message`. Reports without a policy are report.ts's.
 */

import { type Diagnostic, diagnostic, placeKey } from "./diagnostics.js";
import type { Report } from "./report.js";

/**
 * Maximum number of warnings to accumulate per compilation pass.
 * Prevents unbounded memory growth from pathological input (e.g. thousands
 * of invalid class names). A final summary warning is appended when the cap
 * is reached.
 */
export const MAX_DIAGNOSTICS = 200;

/**
 * Number of warning slots reserved for errors (RI-0xxx, RI-2xxx). Advice
 * (RI-1xxx) is capped at MAX_DIAGNOSTICS - RESERVED_ERROR_SLOTS, so a flood of
 * it cannot crowd out the warning that explains why a build failed.
 */
const RESERVED_ERROR_SLOTS = 20;

/** The notice a sink keeps last when the hard cap is reached, once. */
export const LIMIT_REACHED = Object.freeze(
	diagnostic("RI-1013", `Warning limit reached (${MAX_DIAGNOSTICS}). Further warnings suppressed.`),
);
/** The notice a sink keeps when the advice budget is spent, once. */
export const ADVICE_BUDGET_SPENT = Object.freeze(
	diagnostic(
		"RI-1013",
		"Low-severity warning budget exhausted. Some informational warnings suppressed to reserve capacity for critical issues.",
	),
);

/**
 * One compile's diagnostics: the list the caller reads, what it has already
 * said, and what the author silenced. Every diagnostic arrives through
 * {@link report}.
 *
 * A project analysis owns one (`ProjectAnalysis.sink`) and publishes what it
 * kept as `diagnostics`; every later stage reports into that same sink, so a
 * diagnostic the analysis gave is never given twice and a code the author hid
 * stays hidden wherever it is raised.
 *
 * What "given twice" means is {@link placeKey}'s, the one identity every
 * consumer reads: one sentence at one place is one problem, and at two places
 * is two — two directives raising the same text, each spanned. A sentence said
 * with no place is the same problem as that sentence said anywhere, so a stage
 * that repeats one with no position to give adds nothing, and one said first
 * with no place is not said again where a later stage places it.
 */
export class DiagnosticSink implements Report {
	/** The {@link placeKey} of every diagnostic already said or silenced. */
	readonly #seen = new Set<string>();
	/** The message of every diagnostic already said or silenced, wherever it was. */
	readonly #sentences = new Set<string>();
	/** The message of every diagnostic said or silenced with no place. */
	readonly #unplaced = new Set<string>();
	/** The message of every diagnostic a comment silenced. */
	readonly #silenced = new Set<string>();
	readonly #diagnostics: Diagnostic[] = [];
	readonly #covers: ((diagnostic: Diagnostic) => boolean) | undefined;

	/**
	 * `covers` says whether the author's `ri-disable` comments silence a
	 * diagnostic; the rules are directives/suppress.ts's.
	 */
	constructor(covers?: (diagnostic: Diagnostic) => boolean) {
		// Assigned by hand, not as a parameter property: the generators under
		// scripts/ run this file through Node's type stripping, which erases
		// types and cannot compile a parameter property.
		this.#covers = covers;
	}

	/** Every diagnostic the sink kept, in the order it kept them, each once. */
	get diagnostics(): readonly Diagnostic[] {
		return this.#diagnostics;
	}

	/**
	 * Whether the author's `ri-disable` comments silence `diagnostic`: for a
	 * caller that says it somewhere the sink does not reach, such as a dev
	 * server's logger, and has to honour the same comments.
	 */
	silences(diagnostic: Diagnostic): boolean {
		return this.#covers?.(diagnostic) === true;
	}

	/**
	 * Keep `diagnostic` unless the sink already holds it (see the class's
	 * account of "twice"), a `ri-disable` silenced it, or the budget is spent.
	 * A silenced diagnostic is remembered, so a later stage that raises the same
	 * text with no position to match a comment against stays silent too.
	 */
	report(diagnostic: Diagnostic): void {
		// Already reported. Checked first: a duplicate changes nothing about the
		// budget, so neither the suppression lookup nor the cap bookkeeping below
		// has to run for one. Compile replays report the same warning many times.
		if (this.#holds(diagnostic)) return;
		this.#admit(diagnostic);
	}

	/** Whether `diagnostic` is one the sink has said or silenced already. */
	#holds(diagnostic: Diagnostic): boolean {
		if (diagnostic.span === null) return this.#sentences.has(diagnostic.message);
		return this.#unplaced.has(diagnostic.message) || this.#seen.has(placeKey(diagnostic));
	}

	/** Remember `diagnostic` as said or silenced. */
	#remember(diagnostic: Diagnostic): void {
		this.#seen.add(placeKey(diagnostic));
		this.#sentences.add(diagnostic.message);
		if (diagnostic.span === null) this.#unplaced.add(diagnostic.message);
	}

	/**
	 * A sink in the same state — the same diagnostics, the same memory of what
	 * was said, the same comments — that shares nothing mutable with this one,
	 * so a memoized analysis can hand each caller a sink of its own.
	 */
	clone(): DiagnosticSink {
		const copy = new DiagnosticSink(this.#covers);
		for (const key of this.#seen) copy.#seen.add(key);
		for (const message of this.#sentences) copy.#sentences.add(message);
		for (const message of this.#unplaced) copy.#unplaced.add(message);
		for (const message of this.#silenced) copy.#silenced.add(message);
		copy.#diagnostics.push(...this.#diagnostics);
		return copy;
	}

	/**
	 * A sink with the same comments and the same memory of what they silenced,
	 * that has said nothing yet and spent none of its budget: for a result whose
	 * list is its own, such as an editor session's `render()`.
	 */
	fresh(): DiagnosticSink {
		const copy = new DiagnosticSink(this.#covers);
		for (const message of this.#silenced) {
			copy.#sentences.add(message);
			copy.#silenced.add(message);
		}
		return copy;
	}

	/**
	 * Keep `diagnostic`, or the notice that the budget is spent, unless a
	 * `ri-disable` silences it. Silenced first, so a flood the author chose to
	 * hide cannot crowd out diagnostics they still want.
	 */
	#admit(diagnostic: Diagnostic): void {
		if (this.silences(diagnostic)) {
			this.#remember(diagnostic);
			this.#silenced.add(diagnostic.message);
			return;
		}
		const held = this.#diagnostics.length;
		if (held >= MAX_DIAGNOSTICS - 1) {
			this.#keepOnce(LIMIT_REACHED);
			return;
		}
		if (diagnostic.severity !== "error" && held >= MAX_DIAGNOSTICS - RESERVED_ERROR_SLOTS - 1) {
			this.#keepOnce(ADVICE_BUDGET_SPENT);
			return;
		}
		this.#remember(diagnostic);
		this.#diagnostics.push(diagnostic);
	}

	/** Keep a budget notice, the first time it is needed. */
	#keepOnce(notice: Diagnostic): void {
		if (this.#holds(notice)) return;
		this.#remember(notice);
		this.#diagnostics.push(notice);
	}
}
