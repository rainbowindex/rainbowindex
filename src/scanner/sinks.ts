// ---------------------------------------------------------------------------
// Candidate sinks — what the collectors write candidates through
// ---------------------------------------------------------------------------
// The collectors and the per-filetype extractors all write through these
// sinks, so the extraction core stays a DAG: this module reads only the
// diagnostics model (diagnostics.ts, report.ts) and where a token stands
// (source-span.ts), never a collector.

import { type Diagnostic, placeKey } from "../diagnostics.js";
import { DISCARD, type Report } from "../report.js";
import { type CandidateSpan, sourceSpan, type TokenPlace } from "./source-span.js";

/** Where a candidate was found. "expression" marks a string literal sitting
 *  in a JS expression position that cannot be a class list — an operand of
 *  `==`/`!=` (`mode === "default"`), or a computed member key
 *  (`styles["card-title"]`). It is NOT a certain origin:
 *  editors should treat it like "plain" and never report it as a bad class. */
export type CandidateOrigin = "attribute" | "helper" | "safelist" | "plain" | "expression";

/** The origins a collector marks a context with: the places an author writes
 *  a class list. "plain" is the whole-file scan, which marks nothing, and
 *  "expression" is a literal that is not a class list, marked on its own. */
export type ClassContextOrigin = "attribute" | "helper" | "safelist";

export interface ClassCandidate extends CandidateSpan {
	/** The class string in expanded form — for variant-group members this
	 *  includes the group prefix (`hover:bg-red-500`) even though the span
	 *  covers only the member token inside the braces. */
	value: string;
	origin: CandidateOrigin;
	/** The call the class was found in, when origin is "helper"/"safelist". */
	helperName?: string;
	/** Identity of the innermost scanned helper/safelist call context:
	 *  candidates from the same call share one id, distinct calls get distinct
	 *  ids. A class helper nested inside another class helper's arguments is
	 *  not scanned as its own call — its literals belong to the outer call —
	 *  while a class helper inside a cva/tv config does get its own id. Ids
	 *  are only comparable within one extraction's result. Absent for
	 *  attribute/plain candidates. */
	callId?: number;
}

/**
 * Where extracted class tokens land. The build path uses a Set-backed sink
 * (positions ignored, value dedup); the editor path collects positioned
 * candidates. A sink is a pure collector: every call carries what it needs,
 * so no call depends on the one before it, and no collector asks which sink it
 * holds: the build path's sink answers the editor-only calls with nothing, and
 * works out no position it would drop.
 *
 * It is also where a diagnostic about the text goes. Every collector already
 * carries the sink, so a problem found anywhere in a file's reading is
 * reported to `report`, and a reading whose problems are not the author's to
 * hear, a documentation sentence, reads through a sink whose report is
 * `DISCARD` ({@link quiet}).
 */
export interface CandidateSink {
	/** Where the reading's diagnostics go. */
	readonly report: Report;
	/** Path of the file being extracted, which a diagnostic names its source by. */
	readonly path?: string;
	/**
	 * The token `value`, `length` long at `start` in the text the scan read,
	 * which `place` maps back to the document (source-span.ts): a sink that
	 * keeps positions maps it, and drops a token that maps to none.
	 */
	add(value: string, start: number, length: number, place: TokenPlace): void;
	/** Record that [start, end) is a class context of `origin`, `helper` being
	 *  the call's name for a helper or safelist context — or, as "expression", a
	 *  literal no editor diagnostic acts on, narrower than the context around it.
	 *  Containment gives a candidate of a class list its origin; a candidate no
	 *  class list read carries none ({@link ClassCandidate.list}). Never affects
	 *  values. */
	mark(
		start: number,
		end: number,
		origin: ClassContextOrigin | "expression",
		helper?: string | null,
	): void;
}

/** `sink`, with what is read through it reporting nothing. */
function quiet(sink: CandidateSink): CandidateSink {
	return {
		report: DISCARD,
		path: sink.path,
		add: (value, start, length, place) => sink.add(value, start, length, place),
		mark: (start, end, origin, helper) => sink.mark(start, end, origin, helper),
	};
}

/**
 * Mark [start, end), a class-list site, and answer the sink to read it through.
 * A site that is written is a context of `origin`. One a comment or a sentence
 * only spells earns no context and no diagnostic.
 */
export function openSite(
	sink: CandidateSink,
	written: boolean,
	start: number,
	end: number,
	origin: ClassContextOrigin,
	helper: string | null,
): CandidateSink {
	if (written) {
		sink.mark(start, end, origin, helper);
		return sink;
	}
	sink.mark(start, end, "expression");
	return quiet(sink);
}

/** Build-path sink: value-dedup into a Set, positions and contexts discarded. */
export class SetSink implements CandidateSink {
	readonly classes: Set<string>;
	readonly report: Report;
	readonly path?: string;
	constructor(classes: Set<string>, report: Report, path?: string) {
		this.classes = classes;
		this.report = report;
		this.path = path;
	}
	add(value: string): void {
		this.classes.add(value);
	}
	mark(): void {}
}

interface CandidateContext {
	start: number;
	end: number;
	origin: CandidateOrigin;
	helper: string | null;
	/** Position in the contexts array — doubles as the call identity that
	 *  helper/safelist candidates surface as `callId`. */
	id: number;
}

/**
 * Editor-path sink: positioned candidates, deduped by span + value
 * (keep-first). The same span can host two different values, and both must
 * survive to keep value parity with the build path's Set. Origins are resolved
 * at finish() by context containment: collectors record every class context they
 * visit, and each candidate a class list read takes the origin of the smallest
 * context that contains its span, so a class inside a clsx() call inside a
 * className expression reports "helper", not "attribute". Containment alone
 * certifies nothing: a comment inside a call is the whole-file scan's, carries no
 * `list`, and stays "plain".
 */
export class CandidateCollector implements CandidateSink {
	private readonly byCandidate = new Map<string, ClassCandidate>();
	private readonly contexts: CandidateContext[] = [];
	readonly report: Report;
	readonly path?: string;

	constructor(report: Report, path?: string) {
		this.report = report;
		this.path = path;
	}

	mark(
		start: number,
		end: number,
		origin: ClassContextOrigin | "expression",
		helper: string | null = null,
	): void {
		if (end <= start) return;
		this.contexts.push({ start, end, origin, helper, id: this.contexts.length });
	}

	add(value: string, start: number, length: number, place: TokenPlace): void {
		const at: CandidateSpan | null = sourceSpan(start, length, place);
		// A token the group expansion made up maps to no text.
		if (at === null) return;
		const key = `${at.start}:${at.end}:${value}`;
		// A file's class-list sites are all read before its whole-file scan
		// (class-extraction.ts), so the first add of a place is the one with its list.
		if (this.byCandidate.has(key)) return;
		this.byCandidate.set(key, { ...at, value, origin: "plain" });
	}

	finish(): ClassCandidate[] {
		const candidates = [...this.byCandidate.values()].sort(
			(a, b) => a.start - b.start || a.end - b.end,
		);
		if (this.contexts.length === 0) return candidates;
		// Sweep instead of candidates x contexts: candidates are start-sorted,
		// so each context enters `live` once its start is reached and leaves
		// for good once its end falls behind the sweep — amortized O(1) per
		// context, with only the (usually shallow) live nesting scanned per
		// candidate. Contexts are typically nested-or-disjoint, but different
		// collectors mark independently and nothing enforces that, so the scan
		// stays correct for overlaps: narrowest containing context wins, equal
		// widths broken by insertion order (id).
		const byStart = [...this.contexts].sort((a, b) => a.start - b.start);
		const live: CandidateContext[] = [];
		let next = 0;
		for (const candidate of candidates) {
			while (next < byStart.length && byStart[next].start <= candidate.start) {
				live.push(byStart[next]);
				next++;
			}
			let best: CandidateContext | null = null;
			for (let i = 0; i < live.length; i++) {
				const context = live[i];
				if (context.end < candidate.start) {
					// Ends before this candidate, so before every later one too.
					live[i] = live[live.length - 1];
					live.pop();
					i--;
					continue;
				}
				if (candidate.end > context.end) continue;
				const width = context.end - context.start;
				const bestWidth = best ? best.end - best.start : -1;
				if (!best || width < bestWidth || (width === bestWidth && context.id < best.id)) {
					best = context;
				}
			}
			if (!best || !candidate.list) continue;
			candidate.origin = best.origin;
			if (best.helper) candidate.helperName = best.helper;
			// A helper/safelist context is one call's argument list, so
			// its id is the call identity merge tooling groups by.
			if (best.origin === "helper" || best.origin === "safelist") {
				candidate.callId = best.id;
			}
		}
		return candidates;
	}
}

/**
 * A file's diagnostics, each once, in the order found. The collectors can read
 * the same text more than once, an attribute's helper call as the attribute and
 * as the call, so one problem is found as often as its text is read, and is
 * still one diagnostic of the file; the same sentence found at two places is
 * two. Keyed by {@link placeKey}, the place a diagnostic was found at, which a
 * build's diagnostic has as surely as the editor's span-carrying one, so the
 * two paths keep the same ones. What a kept scan replays into each build's
 * sink (scan-cache.ts) and what an extractor hands its caller.
 */
export class FileReport implements Report {
	readonly diagnostics: Diagnostic[] = [];
	readonly #found = new Set<string>();
	report(found: Diagnostic): void {
		const key = placeKey(found);
		if (this.#found.has(key)) return;
		this.#found.add(key);
		this.diagnostics.push(found);
	}
}
