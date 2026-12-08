/**
 * One span of reading — a PostCSS pass, or one entry lookup — and the one owner
 * of what it read: each `@import` answered once from each importer, reasons
 * included, and each stylesheet once by its path and text, so every question
 * the span asks of one stylesheet reads its `@import`s once. A session is
 * dropped when its span ends. What outlives a span is the project model's to
 * keep, with the stamp of everything it read. IO-free: the caller passes the
 * resolver.
 */

import { getOrCreate } from "../memo.js";
import {
	type ImportMiss,
	type ImportResolution,
	type ImportResolver,
	lookUpImport,
} from "./resolver.js";
import type { SheetAt, Stylesheet } from "./stylesheet.js";

/**
 * How a session reads a text it has not met: `stylesheetOf`, its `@import`s on
 * first use, or `wholeStylesheet`, all of it now (stylesheet.ts).
 */
export type SheetReading = <P extends string | undefined>(
	text: string,
	path: P,
	resolve: ImportResolver,
) => SheetAt<P>;

/** What one span of reading has read, and how it reads more. */
export interface ReadSession {
	/** How the span follows an `@import`: each specifier from each importer asked once, reasons included. */
	readonly imports: ImportResolver;
	/** `text` under the identity `path`, read through {@link ReadSession.imports}: one stylesheet for each path and text. */
	sheet<P extends string | undefined>(text: string, path: P): SheetAt<P>;
	/**
	 * Take `sheet`, read by another span — the project's entry, as the project
	 * read it — as this session's stylesheet of its path and text, unless the
	 * session already holds one, which stays.
	 */
	adopt(sheet: Stylesheet): void;
}

/** What a stylesheet is held under: its path and its text. */
function sheetKey(text: string, path: string | undefined): string {
	return `${path ?? ""}\0${text}`;
}

/**
 * A session over `resolve`, reading each text it meets as `read` does: a pass
 * reads its `@import`s on first use, since a plain stylesheet's questions need
 * none of them; a lookup reads each whole now, since the project that keeps its
 * answer is stamped with what it read before anything else asks.
 */
export function readSession(resolve: ImportResolver, read: SheetReading): ReadSession {
	const answers = new Map<string, ImportResolution | ImportMiss>();
	const sheets = new Map<string, Stylesheet>();
	const imports: ImportResolver = (specifier, from) =>
		getOrCreate(answers, `${from ?? ""}\0${specifier}`, () =>
			lookUpImport(resolve, specifier, from),
		);
	// What a path and text are held under is the stylesheet `read` made of them,
	// so its path is the one asked for.
	function sheet<P extends string | undefined>(text: string, path: P): SheetAt<P>;
	function sheet(text: string, path: string | undefined): Stylesheet {
		return getOrCreate(sheets, sheetKey(text, path), () => read(text, path, imports));
	}
	return {
		imports,
		sheet,
		adopt(other) {
			const key = sheetKey(other.text, other.path);
			if (!sheets.has(key)) sheets.set(key, other);
		},
	};
}
