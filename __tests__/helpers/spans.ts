/**
 * Between a span and the text it covers, both ways, once.
 *
 * What a diagnostic points at is how suppression and the editor locate a
 * problem, so it is the subject of whole suites — and each one used to slice
 * its own: a `css.slice(...(span as [number, number]))` that crashes on a null
 * span, an `indexOf` that quietly answers `[-1, …]` for text that is not there
 * and takes the first of two. Each reader here says what it does with a span
 * that is not there.
 */

import type { Diagnostic } from "../../src/diagnostics.js";

/** A half-open `[start, end)` range of offsets into a text, as a diagnostic carries one. */
export type Span = readonly [start: number, end: number];

/**
 * The text `span` covers in `text`, and `""` when there is no span — for a
 * table whose rows expect a span or its absence alike.
 */
export function spanned(text: string, span: Span | null | undefined): string {
	return span == null ? "" : text.slice(span[0], span[1]);
}

/**
 * The text of `text` that `found` spans. A diagnostic that is missing, or has
 * no span, throws — for a test whose point is where it points.
 *
 *     expect(spanText(content, withSpan.find(({ code }) => code === "RI-1413"))).toBe(group);
 */
export function spanText(
	text: string,
	found: Pick<Diagnostic, "message" | "span"> | undefined,
): string {
	if (found === undefined) throw new Error("spanText(): no such diagnostic.");
	if (found.span == null) throw new Error(`spanText(): "${found.message}" has no span.`);
	return text.slice(found.span[0], found.span[1]);
}

/**
 * The span of `needle` in `text`. A needle that is not there, or is there more
 * than once, throws: which of two a test meant is not for `indexOf` to pick.
 */
export function spanOf(text: string, needle: string): [number, number] {
	const start = text.indexOf(needle);
	if (start < 0) throw new Error(`spanOf(): ${JSON.stringify(needle)} is not in the text.`);
	if (text.indexOf(needle, start + 1) >= 0) {
		throw new Error(`spanOf(): ${JSON.stringify(needle)} is in the text more than once.`);
	}
	return [start, start + needle.length];
}
