/**
 * The entry lookup: the lookup's order ({@link stagedLookup}) with the
 * compiler's judgement of a stage — the stylesheets that reach a theme, settled
 * once one shows a theme, ranked ({@link rankEntries}) — and the entry read as
 * every compile of it is handed it. Each stylesheet is read once, however many
 * stages list it (docs/editor-api.md#finding-the-entry). An editor host's files
 * enter loose ({@link lookUpEntry}); the disk's are read as they are
 * ({@link lookUpEntryOn}).
 */

import { entriesBeside, rankEntries } from "./choose-entry.js";
import type { PassedOverCandidate } from "./entry-findings.js";
import { reachesATheme, settlesProjectEntry } from "./entry-kind.js";
import {
	type EntryLookup,
	type EntryLookupOptions,
	type HostLookupOptions,
	type LookedUpEntry,
	type LookupPolicy,
	stagedLookup,
} from "./entry-lookup.js";
import { type SheetReader, sheetReader } from "./entry-sheets.js";
import { MISSING } from "./file-miss.js";
import { fromLooseHost } from "./host-files.js";
import type { ImportResolver } from "./resolver.js";
import type { EntryRelation } from "./stylesheet.js";

/** The project's entry, with what the lookup found on the way, read whole now, over a host's own files. */
export function lookUpEntry(options: EntryLookupOptions): EntryLookup {
	return lookUpEntryOn({ ...options, files: fromLooseHost(options.root, options.files) });
}

/** {@link lookUpEntry} over files the lookup reads as they are: the disk's. */
export function lookUpEntryOn(
	options: HostLookupOptions & { readonly resolve: ImportResolver },
): EntryLookup {
	return stagedLookup(options, (files, unreadable) =>
		compilerPolicy(sheetReader(files, options.resolve, unreadable)),
	);
}

/**
 * The entry lookup's policy: a stage holds the stylesheets that reach a theme,
 * settles once one shows a theme, and ranks its entry ({@link rankEntries});
 * beside a named entry, RI-1619 is what the name does not cover.
 */
function compilerPolicy(reader: SheetReader): LookupPolicy<EntryRelation, LookedUpEntry> {
	return {
		stage: reader.stage,
		settles: settlesProjectEntry,
		choose(first, answering) {
			const { entry, others } = rankEntries(answering);
			const passedOver =
				answering === first || entry === null ? null : passedOverFor(first, answering, entry);
			return { entry, others, passedOver };
		},
		entryAt: (path) => lookedUp(reader, path),
		beside(path, entry, answering) {
			const imported =
				entry.kind === "read" && reachesATheme(entry.sheet.relation)
					? entry.sheet.relation.imported
					: [];
			return entriesBeside(path, imported, answering);
		},
		isFile: (path) => reader.read(path) !== null,
	};
}

/** The entry at `path` as the lookup answers it: read, or why it could not be. */
function lookedUp(reader: SheetReader, path: string): LookedUpEntry {
	const sheet = reader.read(path);
	return sheet === null
		? { kind: "unread", path, why: reader.missOf(path) ?? MISSING }
		: { kind: "read", path, sheet };
}

/**
 * The guess the walk overturned — unless the entry `@import`s it, when nothing
 * of it is lost and its compile reports the unread import (RI-1041).
 */
function passedOverFor(
	first: ReadonlyMap<string, EntryRelation>,
	walked: ReadonlyMap<string, EntryRelation>,
	entry: string,
): PassedOverCandidate | null {
	const guess = rankEntries(first).entry;
	if (guess === null || (walked.get(entry)?.imported ?? []).includes(guess)) return null;
	const relation = first.get(guess);
	return {
		candidate: guess,
		unreadImports: relation?.unreadImports ?? [],
		entry,
	};
}
