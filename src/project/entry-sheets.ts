/**
 * The stylesheets one lookup reads: each once, whatever spelling a stage names
 * it by, and — for one there was nothing to read of — why, kept for the answer,
 * with each that may hide the entry listed as it is met. {@link textReader}
 * reads the texts, which a lookup for a stylesheet to rewrite judges itself;
 * {@link sheetReader} reads them as the compiler does, in a session of its own.
 * IO-free.
 */

import { reachesATheme } from "./entry-kind.js";
import { type FileMiss, type FileRead, hidesEntry, missClause } from "./file-miss.js";
import { readSession } from "./read-session.js";
import type { ImportResolver } from "./resolver.js";
import { type EntryRelation, type EntrySheet, wholeStylesheet } from "./stylesheet.js";

/** What a host's `readText` answers: the text, why there is none, or `undefined` for nothing there. */
export type SheetText = FileRead | undefined;

/** A candidate that is there and could not be read, with why, as RI-1404 says it (`missClause`). */
export interface UnreadableCandidate {
	readonly path: string;
	readonly message: string;
}

/**
 * How a lookup reads a host's files: the text, or why there is none — never a
 * throw, nor `undefined` (`readOrMiss`) — and the one spelling a file that is
 * there goes by.
 */
export interface SheetFiles {
	readonly readText: (path: string) => FileRead;
	readonly identity: (path: string) => string;
}

/** A stylesheet's text, read under its one spelling. */
export interface ReadText {
	readonly path: string;
	readonly text: string;
}

/** The texts one lookup read. */
export interface TextReader {
	/** The text at `path`, under its one spelling, read once; `null` when there is none to read. */
	readonly read: (path: string) => ReadText | null;
	/** Why `path` had no text to read, once {@link read} found none; `null` otherwise. */
	readonly missOf: (path: string) => FileMiss | null;
}

/**
 * The texts at the paths a lookup asks for, each read once, under the spelling
 * asked and its one spelling both. A path whose miss may hide the entry
 * (`hidesEntry`) is added to `unreadable`, in the order it was met.
 */
export function textReader(files: SheetFiles, unreadable: UnreadableCandidate[]): TextReader {
	const reads = new Map<string, ReadText | FileMiss>();
	return {
		read(path) {
			const known = reads.get(path);
			if (known !== undefined) return "reason" in known ? null : known;
			const text = files.readText(path);
			if (typeof text !== "string") {
				if (hidesEntry(text)) unreadable.push({ path, message: missClause(text) });
				reads.set(path, text);
				return null;
			}
			const read = { path: files.identity(path), text };
			// Under its one spelling too, which is how a stage names it: the entry is
			// read again by that name, and must not be read from disk again.
			reads.set(path, read).set(read.path, read);
			return read;
		},
		missOf(path) {
			const known = reads.get(path);
			return known !== undefined && "reason" in known ? known : null;
		},
	};
}

/** The stylesheets one entry lookup read, as the compiler reads them. */
export interface SheetReader {
	/** The stylesheet at `path`, under its one spelling, read once; `null` when there is none to read. */
	readonly read: (path: string) => EntrySheet | null;
	/** Why `path` had no stylesheet to read, once {@link read} found none; `null` otherwise. */
	readonly missOf: (path: string) => FileMiss | null;
	/** The stylesheets among `paths` that reach a theme, by identity, in order. */
	readonly stage: (paths: Iterable<string>) => Map<string, EntryRelation>;
}

/**
 * The stylesheets at the paths the entry lookup asks for, read as the compiler
 * reads them and whole ({@link wholeStylesheet}): `@import`s read now, whatever
 * the text says, since the lookup compares what each candidate reached, the
 * compile reuses it, and a project is stamped with what its lookup read before
 * anything else asks. One session holds what the lookup read, so a file two
 * stylesheets reach through one importer is read once.
 */
export function sheetReader(
	files: SheetFiles,
	resolve: ImportResolver,
	unreadable: UnreadableCandidate[],
): SheetReader {
	const texts = textReader(files, unreadable);
	const session = readSession(resolve, wholeStylesheet);
	const read = (path: string): EntrySheet | null => {
		const text = texts.read(path);
		return text === null ? null : session.sheet(text.text, text.path);
	};
	return {
		read,
		missOf: texts.missOf,
		stage(paths) {
			const found = new Map<string, EntryRelation>();
			for (const path of paths) {
				const sheet = read(path);
				if (sheet !== null && reachesATheme(sheet.relation)) found.set(sheet.path, sheet.relation);
			}
			return found;
		},
	};
}
