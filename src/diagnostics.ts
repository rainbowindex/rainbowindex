/**
 * Diagnostics — what the compiler has to say about its input, as one value.
 *
 * A Diagnostic is made once, where the problem is found: {@link diagnostic}
 * takes the code, the sentence and its place, and from then on the code, the
 * severity, the page that explains it and its place — the file it is about and
 * the span it was found at, where the emitter knows them — are fields, every
 * one of them enumerable, so what a consumer places ({@link placeKey}) and
 * dedupes by ({@link Problems}) is what a test sees and JSON carries. `message` is the formatted text,
 * `[RI-NNNN] sentence`, or `[RI-NNNN] file: sentence` for a diagnostic about a
 * file: what a surface that prints prints, and the one place the code and the
 * file are spelled in text.
 * Every public result carries its problems as `diagnostics`, and nothing
 * carries them a second time as strings. A problem that stops a build or a
 * call is thrown as a {@link DiagnosticError}, which carries the same value;
 * anything else thrown is a failure of the software, not of its input.
 *
 * The code is an {@link RiCode}: one of the rows of docs/diagnostics.md, which
 * is generated into a type, so a code with no page does not compile.
 */

import type { RiCode } from "./diagnostic-codes.generated.js";
import { readEnv } from "./runtime.js";

export type { RiCode } from "./diagnostic-codes.generated.js";

export type DiagnosticSeverity = "error" | "warning";

/** A half-open `[start, end)` range of offsets into a text: where a diagnostic was found. */
export type Span = readonly [start: number, end: number];

/** A problem found, under the code `C` names: any code, unless a reader narrows it. */
export interface Diagnostic<C extends RiCode = RiCode> {
	/** The RI-NNNN code: a row of docs/diagnostics.md. */
	code: C;
	severity: DiagnosticSeverity;
	/** The full text, `[RI-NNNN] sentence`, or `[RI-NNNN] file: sentence` with a {@link file}. */
	message: string;
	/**
	 * The [start, end) span it was found at, or null when unknown, in the text
	 * it is about: the {@link file} it names, or, naming none, the text the call
	 * was handed — the analyzed CSS input. So a span with no file is an offset in
	 * the CSS, which is what a `ri-disable-next-line` is matched against, and one
	 * with a file is an offset in that source. A diagnostic about a
	 * directive-body entry spans the entry; one about the directive as a whole
	 * spans the at-rule.
	 */
	span: Span | null;
	/**
	 * The file the diagnostic is about, when it is one the compiler read besides
	 * the CSS input — a source the scanner read — as the emitter named it.
	 * `message` already prints it, ahead of the sentence; the field is for a
	 * reader that groups or links by file.
	 */
	file?: string;
	/**
	 * Where this code is explained.
	 *
	 * Carried on the diagnostic rather than appended to `message` on purpose.
	 * An editor renders it as a link on the squiggle and a terminal prints it
	 * as text, and those want different things; baking a URL into the string
	 * would force the editor to strip it back out.
	 */
	url: string;
}

/**
 * Where a diagnostic was found, as far as its emitter knows: the file it is
 * about, and the [start, end) span it was found at in that file's text — or in
 * the CSS input, naming no file. What {@link diagnostic} takes, and what a
 * diagnostic carries as its {@link Diagnostic.file} and {@link Diagnostic.span}.
 */
export interface DiagnosticPlace {
	readonly file?: string;
	readonly span?: Span;
}

/**
 * A diagnostic as a key — its message at its place — for a consumer that marks
 * diagnostics where they stand (an editor's markers): different for one
 * sentence said at two places, and the message alone for one with no span.
 * Which diagnostics are the same problem is {@link Problems}'s to say, not
 * this key's: a sentence with no place is the same problem as that sentence
 * placed, and this key tells the two apart.
 */
export function placeKey(found: Diagnostic): string {
	const { span } = found;
	return span ? `${found.message}\u0000${span[0]}:${span[1]}` : found.message;
}

/** The place of a sentence said with no span, which covers every other. */
const ANYWHERE = "";

const placeOf = (span: Span | null): string => (span ? `${span[0]}:${span[1]}` : ANYWHERE);

/**
 * The one rule for "the same problem", which every Report that dedupes keeps
 * (the compile's sink, a source file's report): one sentence at one place is
 * one problem, and at two places is two — two directives raising the same
 * text, each spanned. A sentence said with no place is the same problem as
 * that sentence said anywhere, so a stage that repeats one with no position to
 * give adds nothing, and one said first with no place is not said again where
 * a later stage places it.
 */
export class Problems {
	/** The places each message was said at: none yet for one said, but not known where. */
	readonly #said = new Map<string, Set<string>>();

	/** Whether `found` is a problem already said. */
	has({ message, span }: Diagnostic): boolean {
		const places = this.#said.get(message);
		if (places === undefined) return false;
		return span === null || places.has(ANYWHERE) || places.has(placeOf(span));
	}

	/** Remember `found` as said. */
	add({ message, span }: Diagnostic): void {
		this.#placesOf(message).add(placeOf(span));
	}

	/**
	 * Remember `message` as said, but not where: a sentence with no place is
	 * then said, and the same sentence at a place is not.
	 */
	addMessage(message: string): void {
		this.#placesOf(message);
	}

	/** Whether `found` is new, remembering it: what a Report that says each problem once asks. */
	firstTime(found: Diagnostic): boolean {
		if (this.has(found)) return false;
		this.add(found);
		return true;
	}

	/** The same memory, sharing nothing mutable with this one. */
	clone(): Problems {
		const copy = new Problems();
		for (const [message, places] of this.#said) copy.#said.set(message, new Set(places));
		return copy;
	}

	#placesOf(message: string): Set<string> {
		const places = this.#said.get(message) ?? new Set();
		this.#said.set(message, places);
		return places;
	}
}

export const DEFAULT_DOCS_ORIGIN = "https://rainbowindex.dev";

/**
 * The origin an `RI_DOCS_ORIGIN` value asks for: `raw` with its trailing
 * slashes stripped, or {@link DEFAULT_DOCS_ORIGIN} when it is unset or is not
 * an http(s) URL (see {@link docsOrigin} for why).
 */
export function docsOriginOf(raw: string | undefined): string {
	if (!raw) return DEFAULT_DOCS_ORIGIN;
	const trimmed = raw.trim().replace(/\/+$/, "");
	try {
		const { protocol } = new URL(trimmed);
		return protocol === "http:" || protocol === "https:" ? trimmed : DEFAULT_DOCS_ORIGIN;
	} catch {
		return DEFAULT_DOCS_ORIGIN;
	}
}

/** The origin {@link docsOrigin} read, once it has. */
let docsOriginRead: string | undefined;

/**
 * The documentation origin every URL the compiler prints is built from, through
 * {@link diagnosticUrl} or {@link docsUrl}: the URL layout of the docs site is
 * this module's.
 *
 * `RI_DOCS_ORIGIN` moves every one of them together — a local `www` while
 * working on the site, a mirror behind a firewall, a preview deployment. It is
 * read through `readEnv` (runtime.ts), because this module is in the browser
 * bundle: `rainbowindex/editor` is browser-safe by contract and a test bundles
 * it to prove it.
 *
 * A value that is not an http(s) URL is ignored rather than published. This
 * origin reaches every warning a build emits and the `Diagnostic.url` an
 * editor turns into a link, so a typo would be repeated a few hundred times
 * before anyone read one closely — and `localhost:5173`, the mistake this knob
 * invites, is a URL whose protocol is `localhost:`.
 *
 * It is read the first time a link is built, not when the module loads, and
 * kept from then on: a process cannot change where its documentation lives
 * halfway through a build. Importing the module reads nothing, so what a value
 * means is {@link docsOriginOf}'s to answer, without a module loaded again.
 */
function docsOrigin(): string {
	docsOriginRead ??= docsOriginOf(readEnv("RI_DOCS_ORIGIN"));
	return docsOriginRead;
}

/**
 * The page explaining one diagnostic code.
 *
 * `/d/RI-1106` rather than a fragment on the full table: a fragment loads
 * nineteen thousand words to show three sentences, and an agent handed the
 * link reads all of it. One page per code is the smallest useful answer.
 */
export function diagnosticUrl(code: string): string {
	return `${docsOrigin()}/d/${code}`;
}

/**
 * A page of the documentation, by its name, and a section of it by its anchor:
 * `docsUrl("theming")` is `<origin>/docs/theming.md`, and
 * `docsUrl("migrating", "differences-to-expect")` ends in
 * `migrating.md#differences-to-expect`.
 */
export function docsUrl(page: string, section?: string): string {
	return `${docsOrigin()}/docs/${page}.md${section === undefined ? "" : `#${section}`}`;
}

/**
 * Severity by code range: RI-0xxx (fatal/bootstrap) and RI-2xxx
 * (compile/runtime errors) are errors, everything else (informational 1xxx
 * ranges) is a warning.
 */
export function severityForCode(code: string): DiagnosticSeverity {
	return code.startsWith("RI-0") || code.startsWith("RI-2") ? "error" : "warning";
}

/**
 * A diagnostic, made where the problem is found: `text` is the sentence, which
 * the message prints after `[code] ` and the file, when the place names one. The
 * one constructor every emitter calls, so neither the code nor the file is ever
 * read back out of the text.
 */
export function diagnostic<C extends RiCode>(
	code: C,
	text: string,
	place: DiagnosticPlace = {},
): Diagnostic<C> {
	const { span, file } = place;
	const made: Diagnostic<C> = {
		code,
		severity: severityForCode(code),
		message: file === undefined ? `[${code}] ${text}` : `[${code}] ${file}: ${text}`,
		// Copied, so the diagnostic is a value of its own and shares no array
		// with the directive or the token it was found at.
		span: span ? [span[0], span[1]] : null,
		url: diagnosticUrl(code),
	};
	// Only when known, so a diagnostic about no file has no key for it.
	if (file !== undefined) made.file = file;
	return made;
}

/**
 * `found`, placed at `span` in the text it is about, where it carries no span
 * of its own: what a reader that knows where a problem stands — the entry, the
 * directive — and was handed one made without a place does with it.
 */
export function placedAt<C extends RiCode>(found: Diagnostic<C>, span: Span): Diagnostic<C> {
	return found.span !== null ? found : { ...found, span: [span[0], span[1]] };
}

/**
 * A problem that stops a build or a call, thrown: `diagnostic` is the reason,
 * and the message is its text. Every stop made on purpose is one — an option
 * the caller cannot pass, a command line that cannot be read, a file that
 * cannot be used — so a surface that catches one reports the diagnostic as it
 * is (the CLI with its page and exit code 1, the PostCSS plugin unwrapped), and
 * any other error is a failure of its own: a bug, which the CLI says as one.
 */
export class DiagnosticError extends Error {
	readonly diagnostic: Diagnostic;

	constructor(found: Diagnostic, options?: ErrorOptions) {
		super(found.message, options);
		this.diagnostic = found;
	}
}

/** Where a {@link stop} was found, and what failed under it, when something did: a write's own error. */
export interface StopPlace extends DiagnosticPlace {
	/** The error the stop is made from, kept as its `cause`: not read into the sentence. */
	readonly cause?: unknown;
}

/**
 * `code`'s {@link diagnostic} as the {@link DiagnosticError} the site that
 * stops on it throws, with the error that caused it as its `cause` when the
 * place names one.
 */
export function stop(code: RiCode, text: string, place: StopPlace = {}): DiagnosticError {
	const options = "cause" in place ? { cause: place.cause } : undefined;
	return new DiagnosticError(diagnostic(code, text, place), options);
}
