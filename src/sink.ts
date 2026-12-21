/**
 * Where a compile's diagnostics go: deduplicated, silenced by `ri-disable`, and
 * held to a budget.
 *
 * Every diagnostic has a code, `RI-NNNN`, and the code's first digit is its
 * severity (`severityForCode` in diagnostics.ts): RI-0xxx and RI-2xxx are
 * errors — a broken build or a broken call — and RI-1xxx is advice, which the
 * budget caps short of the errors.
 *
 * ## The model
 *
 * The sink is the Report a compile's diagnostics end in: it deduplicates across
 * the compile, keeps the budget and applies every `ri-disable` comment — file-wide, next-line and per
 * entry — and the `diagnostics` every public result carries are the ones it
 * kept. No result carries them a second time as text: a surface that prints
 * prints each diagnostic's `message`. Reports without a policy are report.ts's.
 */

import { type Diagnostic, diagnostic, Problems } from "./diagnostics.js";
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
 * A project analysis owns one and publishes what it kept as `diagnostics`;
 * every later stage reports into that same sink, so a diagnostic the analysis
 * gave is never given twice and a code the author hid stays hidden wherever it
 * is raised.
 *
 * What "given twice" means is {@link Problems}'s rule (diagnostics.ts), the
 * one every Report that dedupes keeps.
 */
export class DiagnosticSink implements Report {
	/** Every problem already said or silenced. */
	#said = new Problems();
	/** The message of every diagnostic a comment silenced. */
	readonly #silenced = new Set<string>();
	readonly #diagnostics: Diagnostic[] = [];
	readonly #covers: ((diagnostic: Diagnostic) => boolean) | undefined;

	/**
	 * `covers` says whether the author's `ri-disable` comments silence a
	 * diagnostic; the rules are the caller's.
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
		if (this.#said.has(diagnostic)) return;
		// Silenced before the budget is asked, so a flood the author chose to hide
		// cannot crowd out diagnostics they still want.
		if (this.silences(diagnostic)) {
			this.#said.add(diagnostic);
			this.#silenced.add(diagnostic.message);
			return;
		}
		const held = this.#diagnostics.length;
		let kept = diagnostic;
		if (held >= MAX_DIAGNOSTICS - 1) {
			kept = LIMIT_REACHED;
		} else if (
			diagnostic.severity !== "error" &&
			held >= MAX_DIAGNOSTICS - RESERVED_ERROR_SLOTS - 1
		) {
			kept = ADVICE_BUDGET_SPENT;
		}
		if (this.#said.firstTime(kept)) this.#diagnostics.push(kept);
	}

	/**
	 * A sink in the same state — the same diagnostics, the same memory of what
	 * was said, the same comments — that shares nothing mutable with this one,
	 * so a memoized analysis can hand each caller a sink of its own.
	 */
	clone(): DiagnosticSink {
		const copy = this.fresh();
		copy.#said = this.#said.clone();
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
			copy.#said.addMessage(message);
			copy.#silenced.add(message);
		}
		return copy;
	}
}
