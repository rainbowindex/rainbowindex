/**
 * One span of reading — a PostCSS pass, or one entry lookup — and the one owner
 * of what it read: each `@import` answered once from each importer, reasons
 * included, and each stylesheet once by its path and text, so every question
 * the span asks of one stylesheet reads its `@import`s once. A session is
 * dropped when its span ends. What outlives a span is the project model's to
 * keep, with the stamp of everything it read (project.ts). IO-free: the caller
 * passes the resolver.
 */

import {
	type ImportMiss,
	type ImportResolution,
	type ImportResolver,
	lookUpImport,
} from "./resolver.js";
import type { EntrySheet, Stylesheet } from "./stylesheet.js";

/**
 * How a session reads a text it has not met: `stylesheetOf`, its `@import`s on
 * first use, or `wholeStylesheet`, all of it now (stylesheet.ts).
 */
export interface SheetReading {
	(text: string, path: string, resolve: ImportResolver): EntrySheet;
	(text: string, path: string | undefined, resolve: ImportResolver): Stylesheet;
}

/** What one span of reading has read, and how it reads more. */
export interface ReadSession {
	/** How the span follows an `@import`: each specifier from each importer asked once, reasons included. */
	readonly imports: ImportResolver;
	/** `text` under the identity `path`, read through {@link ReadSession.imports}: one stylesheet for each path and text. */
	sheet(text: string, path: string): EntrySheet;
	sheet(text: string, path: string | undefined): Stylesheet;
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
	const imports: ImportResolver = (specifier, from) => {
		const key = `${from ?? ""}\0${specifier}`;
		let found = answers.get(key);
		if (found === undefined) {
			found = lookUpImport(resolve, specifier, from);
			answers.set(key, found);
		}
		return found;
	};
	function sheet(text: string, path: string): EntrySheet;
	function sheet(text: string, path: string | undefined): Stylesheet;
	function sheet(text: string, path: string | undefined): Stylesheet {
		const key = sheetKey(text, path);
		let held = sheets.get(key);
		if (held === undefined) {
			held = read(text, path, imports);
			sheets.set(key, held);
		}
		return held;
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
