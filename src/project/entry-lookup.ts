/**
 * The entry lookup, whole: one function answers whichever surface asks — a
 * command, a lint rule, the PostCSS plugin, an editor host — so none builds a
 * session on a file the build does not compile. The order and what comes back
 * are in docs/editor-api.md#finding-the-entry; between `css` and the candidate
 * paths sits `fallback`, another tool's config, which a host may pass. The
 * stages settle by {@link settledStage}. IO-free: the answer is data, read
 * whole before {@link lookUpEntry} returns — the stop a command makes, or the
 * entry as read or why it could not be ({@link LookedUpEntry}) with what else
 * the lookup met (entry-findings.ts) — and the stylesheets are read through
 * entry-sheets.ts.
 */

import { type Diagnostic, DiagnosticError, diagnostic } from "../diagnostics.js";
import { errorMessage } from "../io.js";
import { joinPath } from "../paths.js";
import { IS_DEV } from "../runtime.js";
import { entriesBeside, rankEntries } from "./choose-entry.js";
import { CONFIG_FILE, type LookupConfig, readProjectConfig, unreadableConfig } from "./config.js";
import {
	CSS_ENTRY_CANDIDATES,
	entryWalkThrough,
	type FolderLister,
	listedFolders,
} from "./css-entry.js";
import { findingsOf, type LookupFinding, type PassedOverCandidate } from "./entry-findings.js";
import { reachesATheme, settlesProjectEntry } from "./entry-kind.js";
import {
	type SheetMiss,
	type SheetReader,
	type SheetText,
	sheetReader,
	type UnreadableCandidate,
} from "./entry-sheets.js";
import { type FileRead, MISSING, missMessage } from "./file-miss.js";
import type { ImportResolver } from "./resolver.js";
import type { EntryRelation, EntrySheet } from "./stylesheet.js";

/**
 * How the lookup reads a host's files: synchronously, because a lint rule asks
 * once per file it lints and cannot wait, and the host already holds its files.
 */
export interface EntryLookupFiles {
	/**
	 * The text, or why there is none ({@link SheetMiss}): `undefined` reads as
	 * nothing there, and a throw as a file that cannot be read.
	 */
	readonly readText: (path: string) => SheetText;
	/** `rainbowindex.json`'s text, whole whatever its size; `readText` when left out. */
	readonly readConfig?: (path: string) => string | undefined;
	/**
	 * Every stylesheet under `root`, spelled from `root`, asked only when the
	 * candidate paths do not settle the entry; the lookup keeps what the walk on
	 * disk would test, in its order.
	 */
	readonly list: (root: string) => Iterable<string>;
	/** Whether a name can point at `path`; `readText` answering when left out. */
	readonly isFile?: (path: string) => boolean;
	/** The one spelling paths are compared by, asked only of a file that is there. */
	readonly identity?: (path: string) => string;
}

/**
 * A host's files read a folder at a time, as the disk is: the walk lists only
 * the folders it enters and stops at its budget, so a large tree is not read
 * past the files it tests. The Node surfaces' access (project/css-files.ts).
 */
export interface FolderReadingFiles extends Omit<EntryLookupFiles, "list"> {
	readonly listFolder: FolderLister;
}

export interface EntryLookupOptions {
	/** The project's folder: where `rainbowindex.json` is read, the candidate paths are, and the walk starts. */
	readonly root: string;
	/** The host's files: listed whole, or a folder at a time, as the disk reads them. */
	readonly files: EntryLookupFiles | FolderReadingFiles;
	/** How a stylesheet's `@import`s resolve, which is part of what it reaches. */
	readonly resolve: ImportResolver;
	/** The entry a caller names, relative to `root` or absolute: a flag, the lint rules' `css` option. */
	readonly named?: string;
	/** Who named it, for RI-1605 — left out for a flag. */
	readonly namedBy?: string;
	/** The file another tool's config names, taken after `rainbowindex.json`'s `css`. */
	readonly fallback?: string;
}

/**
 * The entry as the lookup answered it: read, as every compile of it is handed
 * it, or named and not read, with why — what a command stops with (RI-1019,
 * RI-1605) rather than build a theme of nothing.
 */
export type LookedUpEntry =
	| { readonly kind: "read"; readonly path: string; readonly sheet: EntrySheet }
	| { readonly kind: "unread"; readonly path: string; readonly why: SheetMiss };

/**
 * A lookup that stopped where every command stops: a `rainbowindex.json` that
 * cannot be used (RI-1613), or a named entry where no file is (RI-1605).
 */
export interface StoppedLookup {
	readonly kind: "stopped";
	readonly problem: Diagnostic;
}

/** A lookup that answered: the entry, if the project has one, and what else it met on the way. */
export interface AnsweredLookup {
	readonly kind: "answered";
	/** The entry under its one spelling ({@link EntryLookupFiles.identity}), as read or with why it was not; `null` with none. */
	readonly entry: LookedUpEntry | null;
	/** The candidate the walk overturned to find the entry, when it did — RI-1620's subject; `null` otherwise. */
	readonly passedOver: PassedOverCandidate | null;
	/** Candidates that are there and could not be read, with why — RI-1404's subjects, each of which may hide the entry. */
	readonly unreadable: readonly UnreadableCandidate[];
	/**
	 * Stylesheets that are entries too — RI-1619's subject — read in development
	 * only, where RI-1619 is said: beside a named entry, finding them reads the
	 * candidate paths and the walk, which the answer never needs.
	 */
	readonly secondEntries: readonly string[];
	/**
	 * Everything the lookup found besides the entry, each tagged with what it is
	 * about, in the order a surface says them (`findingsOf`, entry-findings.ts).
	 * `findingsAbout` keeps those about one file.
	 */
	readonly found: readonly LookupFinding[];
}

/** What the lookup found: the stop a command makes, or its answer. */
export type EntryLookup = StoppedLookup | AnsweredLookup;

/**
 * A lookup's answer, or its stop thrown — RI-1613 or RI-1605, where every
 * command, compile and theme reader stops.
 */
export function answered<A extends { readonly kind: "answered" }>(lookup: StoppedLookup | A): A {
	if (lookup.kind === "stopped") throw new DiagnosticError(lookup.problem);
	return lookup;
}

/** The entry as read, or `null`: no entry, one that could not be read, or a lookup that stopped. */
export function entrySheetOf(lookup: EntryLookup): EntrySheet | null {
	return lookup.kind === "answered" && lookup.entry?.kind === "read" ? lookup.entry.sheet : null;
}

/**
 * A host's files, once: the defaults filled in, and one way of listing a folder
 * whichever way the host lists. A list is asked only when the walk first needs it.
 */
export function hostFiles(root: string, files: EntryLookupOptions["files"]) {
	return {
		readText: (path: string) => files.readText(path),
		readConfig: (path: string): FileRead => {
			if (files.readConfig === undefined) return files.readText(path) ?? MISSING;
			try {
				return files.readConfig(path) ?? MISSING;
			} catch (err) {
				return { reason: "unreadable", message: errorMessage(err) };
			}
		},
		identity: files.identity ?? ((path: string) => path),
		listFolder:
			"listFolder" in files ? files.listFolder : listedFolders(root, () => files.list(root)),
	};
}

/**
 * The project's entry, with what the lookup found on the way, read whole now;
 * each stylesheet is read once, however many stages list it
 * (docs/editor-api.md#finding-the-entry).
 */
export function lookUpEntry(options: EntryLookupOptions): EntryLookup {
	const { root, files, resolve } = options;
	const host = hostFiles(root, files);
	const unreadable: UnreadableCandidate[] = [];
	const reader = sheetReader(host, resolve, unreadable);
	const candidates = () => reader.stage(CSS_ENTRY_CANDIDATES.map((path) => joinPath(root, path)));
	const walk = () => reader.stage(entryWalkThrough(root, host.listFolder));

	const named = namedEntry(options, host, files.isFile ?? ((path) => reader.read(path) !== null));
	if (named?.kind === "stopped") return named;
	if (named !== null) {
		// The entry first, so a named entry that cannot be read is met before the
		// candidates are; then the candidates, read as the lookup reads them
		// without the name, where RI-1619 is said.
		const entry = lookedUp(reader, named.path);
		const imported =
			entry.kind === "read" && reachesATheme(entry.sheet.relation)
				? entry.sheet.relation.imported
				: [];
		const second = IS_DEV
			? entriesBeside(named.path, imported, settledStage(candidates(), walk))
			: [];
		return answer(entry, null, unreadable, second);
	}

	const first = candidates();
	const settled = settledStage(first, walk);
	const { entry, others } = rankEntries(settled);
	const passedOver =
		settled === first || entry === null ? null : passedOverFor(first, settled, entry);
	return answer(
		entry === null ? null : lookedUp(reader, entry),
		passedOver,
		unreadable,
		IS_DEV ? others : [],
	);
}

/**
 * Which stage answers: `first` when it settles the entry; otherwise `next`, read
 * now, when it settles it or `first` found nothing; otherwise `first`, whose
 * guess stands because nothing later found better.
 */
function settledStage(
	first: ReadonlyMap<string, EntryRelation>,
	next: () => ReadonlyMap<string, EntryRelation>,
): ReadonlyMap<string, EntryRelation> {
	if (settlesProjectEntry(first)) return first;
	const later = next();
	return settlesProjectEntry(later) || first.size === 0 ? later : first;
}

/** The entry at `path` as the lookup answers it: read, or why it could not be. */
function lookedUp(reader: SheetReader, path: string): LookedUpEntry {
	const sheet = reader.read(path);
	return sheet === null
		? { kind: "unread", path, why: reader.missOf(path) ?? MISSING }
		: { kind: "read", path, sheet };
}

/** The answer, frozen, with what it found worded once. */
function answer(
	entry: LookedUpEntry | null,
	passedOver: PassedOverCandidate | null,
	unreadable: readonly UnreadableCandidate[],
	secondEntries: readonly string[],
): AnsweredLookup {
	const subjects = {
		passedOver,
		unreadable: Object.freeze([...unreadable]),
		secondEntries: Object.freeze([...secondEntries]),
	};
	return Object.freeze({
		kind: "answered",
		entry,
		...subjects,
		found: Object.freeze(findingsOf({ entry: entry?.path ?? null, ...subjects })),
	});
}

// ---------------------------------------------------------------------------
// Before looking: a name
// ---------------------------------------------------------------------------

/** Who names the entry when `rainbowindex.json` does, in RI-1605. */
const CSS_IN_CONFIG = "`css` in rainbowindex.json";

/** RI-1605 for a named entry where no file is; `by` says who named it, unless a flag did. */
function missingEntry(path: string, by: string | undefined): Diagnostic {
	return diagnostic(
		"RI-1605",
		`CSS input file not found: ${path}${by === undefined ? "" : ` (${by})`}`,
	);
}

/**
 * The entry taken before looking: `named`, else `css`, else `fallback` — or the
 * stop where the one taken is not there — else `null`, nothing named.
 * `rainbowindex.json` is read whichever decides, because its `aliases` shape
 * what each stylesheet reaches: an unusable one is RI-1613 even beside a flag.
 */
export function namedEntry(
	{ root, named, namedBy, fallback }: Omit<EntryLookupOptions, "files" | "resolve">,
	{ readConfig, identity }: Pick<ReturnType<typeof hostFiles>, "readConfig" | "identity">,
	isFile: (path: string) => boolean,
): StoppedLookup | { readonly kind: "named"; readonly path: string } | null {
	const { config, problem } = projectConfig(root, readConfig);
	if (problem !== null) return { kind: "stopped", problem };
	const names: readonly (readonly [string | undefined, string | undefined])[] = [
		[named, namedBy],
		[config?.css, CSS_IN_CONFIG],
		[fallback, undefined],
	];
	for (const [name, by] of names) {
		if (!name) continue;
		// One spelling, named or found: it is compared with what a component's
		// `@import` of it resolved to, and with the path a bundler hands PostCSS.
		const path = joinPath(root, name);
		return isFile(path)
			? { kind: "named", path: identity(path) }
			: { kind: "stopped", problem: missingEntry(path, by) };
	}
	return null;
}

/**
 * The project's `rainbowindex.json` parsed, neither when absent, or RI-1613 as
 * the problem: any miss but nothing there is a file that cannot be read.
 */
function projectConfig(
	root: string,
	readConfig: (path: string) => FileRead,
): { readonly config: LookupConfig | null; readonly problem: Diagnostic | null } {
	const path = joinPath(root, CONFIG_FILE);
	const read = readConfig(path);
	if (typeof read === "string") return readProjectConfig(read, path);
	if (read.reason === "missing") return { config: null, problem: null };
	return { config: null, problem: unreadableConfig(path, missMessage(read)) };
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
