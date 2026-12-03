/**
 * The two questions every host asks of the classes in a source file — does
 * this class mean anything in this project, and does one class here undo
 * another — answered once, for the session to hand out.
 *
 * The lint rules and the editor extension both ask them, so the answer is made
 * here, whole — which candidates count, which names are exempt, the sentence, the
 * edit that fixes it — and a host prints it.
 *
 * Pure: the session hands over what it holds (editor/session.ts), and nothing
 * here reads the theme or the project itself.
 */

import type { ClassInspector, ClassValidation } from "../engine/inspector.js";
import type { MergeAnalysis } from "../merge/analyze.js";
import type { ClassCandidate } from "../scanner/sinks.js";
import { escapeRegExp } from "../text.js";

/** What the class checks leave alone. */
export interface ClassCheckOptions {
	/**
	 * Class names left alone: a name, or a pattern with `*` for any run of
	 * characters (`legacy-*`), the spelling the directives use for a family.
	 * Matched whole, so `legacy-*` covers `legacy-grid`, never
	 * `is-legacy-grid`; matched against the class as written and, for a
	 * problem, against the fragment it would report, so `card` covers
	 * `hover:card`.
	 */
	readonly ignore?: readonly string[];
}

/** What {@link ClassConflict}s are looked for in. */
export interface ClassConflictOptions extends ClassCheckOptions {
	/**
	 * The helpers whose class lists are checked, by name: a list in any other
	 * helper's call, or in a `safelist()`, is left alone, and every class
	 * attribute is checked. Left out, every list an author wrote is — a helper
	 * that only joins its arguments (`clsx`) is no less a place where the later
	 * class wins in the stylesheet.
	 */
	readonly helpers?: readonly string[];
}

/** Why a class compiles to nothing: the reasons `inspector.validate` answers with. */
export type ClassProblemReason = Extract<ClassValidation, { ok: false }>["reason"];

/** An edit to the source a check was asked about: replace [start, end) with `text`. */
export interface ClassFix {
	readonly span: readonly [start: number, end: number];
	readonly text: string;
}

/** A class an author wrote that compiles to nothing and the project's own CSS does not style. */
export interface ClassProblem {
	/** Where it is, as the scanner found it. */
	readonly candidate: ClassCandidate;
	readonly reason: ClassProblemReason;
	/** The fragment that fails: the variant for `unknown-variant`, the class past its variants otherwise. */
	readonly offender: string;
	/** The nearest known name, when one is within typo distance. */
	readonly suggestion?: string;
	/** What every host says about it: the lint rule's message, word for word. */
	readonly message: string;
	/**
	 * The rename the suggestion is, when the source can be edited without
	 * guessing: the offender rewritten in place, so a variant before it stays,
	 * and only when it occurs once in the candidate's span — `p-px-px` gets no
	 * fix that could land on the wrong half. Null otherwise.
	 */
	readonly fix: ClassFix | null;
}

/** A class with no effect: later classes in the same class list override every property it sets. */
export interface ClassConflict {
	/** The class that has no effect. */
	readonly candidate: ClassCandidate;
	/** The classes after it in its list that together override it, in list order. */
	readonly overriddenBy: readonly ClassCandidate[];
	/** What every host says about it: the lint rule's message, word for word. */
	readonly message: string;
}

/** What the checks read of a session's theme. */
export interface ClassJudge {
	readonly inspector: ClassInspector;
	/** Class names the project's own rules style, entry and imports together. */
	readonly styledClasses: ReadonlySet<string>;
	analyzeMerge(classes: readonly string[]): MergeAnalysis;
}

/** What a problem says first, by why the class compiles to nothing. */
const PROBLEM_DETAIL: Readonly<Record<ClassProblemReason, (offender: string) => string>> = {
	"unknown-variant": (offender) => `Unknown variant "${offender}"`,
	"invalid-arbitrary": (offender) => `Invalid arbitrary value in "${offender}"`,
	"unknown-utility": (offender) => `Unknown utility "${offender}"`,
};

/** What a problem with no nearby name says to do, by why the class compiles to nothing. */
const PROBLEM_FIX: Readonly<Record<ClassProblemReason, string>> = {
	"unknown-variant": "Correct the spelling, or register the variant with @custom.",
	"invalid-arbitrary": "Correct the value.",
	"unknown-utility": "Correct the name, or declare it in a directive.",
};

/**
 * The classes in `candidates` that compile to nothing: each validated by the
 * session's inspector — the compiler's own resolution — unless it is ignored,
 * or a plain rule in the project's CSS styles it, which makes it a class that
 * produces CSS, just not through a utility.
 */
export function classProblemsOf(
	content: string,
	candidates: readonly ClassCandidate[],
	judge: ClassJudge,
	options: ClassCheckOptions,
): ClassProblem[] {
	const ignored = ignoreTest(options.ignore);
	const problems: ClassProblem[] = [];
	for (const candidate of candidates) {
		if (ignored(candidate.value) || judge.styledClasses.has(candidate.value)) continue;
		const result = judge.inspector.validate(candidate.value);
		if (result.ok || ignored(result.offender)) continue;
		const { reason, offender, suggestion } = result;
		const next = suggestion === undefined ? PROBLEM_FIX[reason] : `Use "${suggestion}".`;
		problems.push({
			candidate,
			reason,
			offender,
			...(suggestion === undefined ? {} : { suggestion }),
			message: `${PROBLEM_DETAIL[reason](offender)}. "${candidate.value}" compiles to nothing. ${next}`,
			fix: suggestion === undefined ? null : renameFix(content, candidate, offender, suggestion),
		});
	}
	return problems;
}

/**
 * The offender rewritten to the suggestion inside the candidate's span, or
 * null when it is not there exactly once. `validate` names the failing
 * fragment, not the class — `felx` for `hover:felx` — so replacing the whole
 * span would drop the variant.
 */
function renameFix(
	content: string,
	candidate: ClassCandidate,
	offender: string,
	suggestion: string,
): ClassFix | null {
	const written = content.slice(candidate.start, candidate.end);
	const at = written.indexOf(offender);
	if (at === -1 || written.indexOf(offender, at + 1) !== -1) return null;
	const start = candidate.start + at;
	return { span: [start, start + offender.length], text: suggestion };
}

/**
 * The classes in `candidates` that a later class of the same list overrides,
 * by the merge analysis `ri()` runs.
 *
 * Within one list only — one attribute value, one string literal, the list
 * the scanner read each candidate from (`ClassCandidate.list`). `ri("px-2",
 * override)` is what the function is for, so classes of separate arguments
 * never conflict. The lists are split first and the ignored names taken out of
 * each after, so an ignored class between two that conflict hides nothing.
 */
export function classConflictsOf(
	candidates: readonly ClassCandidate[],
	judge: ClassJudge,
	options: ClassConflictOptions,
): ClassConflict[] {
	const ignored = ignoreTest(options.ignore);
	const helpers = options.helpers === undefined ? null : new Set(options.helpers);
	const lists = new Map<string, ClassCandidate[]>();
	for (const candidate of candidates) {
		if (candidate.list === undefined) continue;
		if (helpers !== null && candidate.origin !== "attribute") {
			if (candidate.helperName === undefined || !helpers.has(candidate.helperName)) continue;
		}
		const key = `${candidate.list.start}:${candidate.list.end}`;
		const list = lists.get(key);
		if (list) list.push(candidate);
		else lists.set(key, [candidate]);
	}
	const conflicts: ClassConflict[] = [];
	for (const list of lists.values()) {
		const kept = list.filter((candidate) => !ignored(candidate.value));
		if (kept.length < 2) continue;
		for (const drop of judge.analyzeMerge(kept.map((candidate) => candidate.value)).dropped) {
			// `overriddenBy` indexes the list it was asked about.
			const overriddenBy = drop.overriddenBy.map((index) => kept[index]);
			const winners = overriddenBy.map((candidate) => `"${candidate.value}"`).join(", ");
			conflicts.push({
				candidate: kept[drop.index],
				overriddenBy,
				message: `"${drop.className}" is overridden by ${winners} in the same class string, so it has no effect.`,
			});
		}
	}
	return conflicts.sort((a, b) => a.candidate.start - b.candidate.start);
}

/**
 * `ignore` as one test on a class name: compiled once per call rather than
 * per candidate, and anchored whole.
 */
function ignoreTest(patterns: readonly string[] | undefined): (name: string) => boolean {
	if (patterns === undefined || patterns.length === 0) return () => false;
	const alternation = patterns
		.map((pattern) => pattern.split("*").map(escapeRegExp).join(".*"))
		.join("|");
	const matcher = new RegExp(`^(?:${alternation})$`);
	return (name) => matcher.test(name);
}
