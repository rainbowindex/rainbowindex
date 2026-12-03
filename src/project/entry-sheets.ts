/**
 * The stylesheets one entry lookup reads: each once, whatever spelling a stage
 * names it by, and — for one there was nothing to read of — why, kept for the
 * answer. {@link textReader} reads the texts, which a lookup for a stylesheet
 * to rewrite judges itself (accepted-entry.ts); {@link sheetReader} reads them
 * as the compiler does, for the entry lookup, in a session of its own
 * (read-session.ts). IO-free.
 */

import { errorMessage } from "../io.js";
import { reachesATheme } from "./entry-kind.js";
import { type FileMiss, type FileRead, MISSING } from "./file-miss.js";
import { readSession } from "./read-session.js";
import type { ImportResolver } from "./resolver.js";
import { type EntryRelation, type EntrySheet, wholeStylesheet } from "./stylesheet.js";

/**
 * Why there was no stylesheet to read at a path: nothing there; one over the
 * size a stylesheet may be; something there that is not a file; or a file that
 * could not be read, with why. A host's `readText` answers one, or `undefined`
 * for nothing there, or throws for a file it cannot read
 * (`EntryLookupFiles.readText`).
 */
export type SheetMiss = FileMiss;

/** What a host's `readText` answers: the text, why there is none, or `undefined` for nothing there. */
export type SheetText = FileRead | undefined;

/** A candidate that is there and could not be read, with why. */
export interface UnreadableCandidate {
	readonly path: string;
	readonly message: string;
}

/** How a lookup reads a host's files: the text, and the one spelling a file that is there goes by. */
export interface SheetFiles {
	readonly readText: (path: string) => SheetText;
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
	readonly missOf: (path: string) => SheetMiss | null;
}

/**
 * What a candidate that could not be read says in RI-1404: something is on the
 * path and it is not what the path names, or the file could not be opened. A
 * path with nothing on it, or a file too large to be a stylesheet, hides no
 * entry, and says nothing.
 */
function unreadableMessage(miss: SheetMiss): string | null {
	switch (miss.reason) {
		case "not-a-file":
			return "it's a folder, not a stylesheet";
		case "unreadable":
			return miss.message;
		default:
			return null;
	}
}

/**
 * The texts at the paths a lookup asks for, each read once, under the spelling
 * asked and its one spelling both. A path that is there and could not be read
 * is added to `unreadable`, in the order it was met.
 */
export function textReader(files: SheetFiles, unreadable: UnreadableCandidate[]): TextReader {
	const reads = new Map<string, ReadText | SheetMiss>();
	return {
		read(path) {
			const known = reads.get(path);
			if (known !== undefined) return "reason" in known ? null : known;
			let text: SheetText;
			try {
				text = files.readText(path);
			} catch (err) {
				text = { reason: "unreadable", message: errorMessage(err) };
			}
			if (typeof text !== "string") {
				const miss = text ?? MISSING;
				const message = unreadableMessage(miss);
				if (message !== null) unreadable.push({ path, message });
				reads.set(path, miss);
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
	readonly missOf: (path: string) => SheetMiss | null;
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
