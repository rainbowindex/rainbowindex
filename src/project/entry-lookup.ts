/**
 * The entry lookup's order, whole: one function ({@link stagedLookup}) runs it
 * for whichever surface asks — a command, a lint rule, the PostCSS plugin, an
 * editor host — so none builds a session on a file the build does not compile.
 * The order and what comes back are in docs/editor-api.md#finding-the-entry;
 * between `css` and the candidate paths sits `fallback`, another tool's
 * config, which a host may pass. What a stage holds, when it settles and which
 * of it is the entry is a {@link LookupPolicy}'s to say: the compiler's
 * judgement for {@link lookUpEntry}, a caller's test of the text for a
 * stylesheet to rewrite. IO-free: the answer is data, read whole before the
 * lookup returns — the stop a command makes, or the entry with what else the
 * lookup met.
 */

import { type Diagnostic, DiagnosticError, diagnostic } from "../diagnostics.js";
import { joinPath } from "../paths.js";
import { IS_DEV } from "../runtime.js";
import { entriesBeside, rankEntries } from "./choose-entry.js";
import { CONFIG_FILE, type LookupConfig, readProjectConfig, unreadableConfig } from "./config.js";
import { CSS_ENTRY_CANDIDATES, entryWalkThrough, listedFolders } from "./css-entry.js";
import { findingsOf, type LookupFinding, type PassedOverCandidate } from "./entry-findings.js";
import { reachesATheme, settlesProjectEntry } from "./entry-kind.js";
import {
	type SheetFiles,
	type SheetReader,
	type SheetText,
	sheetReader,
	type UnreadableCandidate,
} from "./entry-sheets.js";
import { type FileMiss, type FileRead, MISSING, readOrMiss } from "./file-miss.js";
import type { FolderLister } from "./folders.js";
import type { ImportResolver } from "./resolver.js";
import type { EntryRelation, EntrySheet } from "./stylesheet.js";

/**
 * How the lookup reads a host's files: synchronously, because a lint rule asks
 * once per file it lints and cannot wait, and the host already holds its files.
 */
export interface EntryLookupFiles {
	/**
	 * The text, or why there is none ({@link FileMiss}): `undefined` reads as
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
 * past the files it tests.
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
	| { readonly kind: "unread"; readonly path: string; readonly why: FileMiss };

/**
 * A lookup that stopped where every command stops: a `rainbowindex.json` that
 * cannot be used (RI-1613), or a named entry where no file is (RI-1605).
 */
export interface StoppedLookup {
	readonly kind: "stopped";
	readonly problem: Diagnostic;
}

/**
 * A lookup that answered: the entry, if the project has one, and what else it
 * met on the way. `E` is the entry as the kind of lookup holds it.
 */
export interface LookupAnswer<E> {
	readonly kind: "answered";
	/** The entry under its one spelling ({@link EntryLookupFiles.identity}); `null` with none. */
	readonly entry: E | null;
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
	 * about, in the order a surface says them (`findingsOf`). `findingsAbout`
	 * keeps those about one file.
	 */
	readonly found: readonly LookupFinding[];
}

/** The entry lookup's answer: the entry as read, or with why it was not. */
export type AnsweredLookup = LookupAnswer<LookedUpEntry>;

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

/** The lookup's options but how a stylesheet's `@import`s resolve: what every kind of lookup takes. */
export type LookupOptions = Omit<EntryLookupOptions, "resolve">;

/** A host's files, read the one way the lookup reads them ({@link hostFiles}). */
export interface HostFiles extends SheetFiles {
	/** `rainbowindex.json`'s text, whole whatever its size, or why there is none. */
	readonly readConfig: (path: string) => FileRead;
	/** What a folder holds, however the host lists. */
	readonly listFolder: FolderLister;
}

/**
 * A host's files, once: a host's `undefined` and throw read as a miss, the
 * defaults filled in, and one way of listing a folder whichever way the host
 * lists. A list is asked only when the walk first needs it.
 */
function hostFiles(root: string, files: EntryLookupOptions["files"]): HostFiles {
	return {
		readText: (path) => readOrMiss((at) => files.readText(at), path),
		readConfig: (path) =>
			readOrMiss(
				(at) => (files.readConfig === undefined ? files.readText(at) : files.readConfig(at)),
				path,
			),
		identity: files.identity ?? ((path: string) => path),
		listFolder:
			"listFolder" in files ? files.listFolder : listedFolders(root, () => files.list(root)),
	};
}

/** The entry a stage answers with, the others in it that are entries too, and the guess the walk overturned. */
export interface ChosenEntry {
	readonly entry: string | null;
	readonly others: readonly string[];
	readonly passedOver: PassedOverCandidate | null;
}

/**
 * How one kind of lookup reads a stage and judges it: everything the order
 * ({@link stagedLookup}) leaves to the lookup that asks. `R` is what a stage
 * holds of each stylesheet it considers, `E` the entry as the answer holds it.
 */
export interface LookupPolicy<R, E> {
	/** The stylesheets among `paths` the lookup considers, by identity, in order, with what was read of each. */
	readonly stage: (paths: Iterable<string>) => ReadonlyMap<string, R>;
	/** Whether a stage settles the entry, so the next is not read. */
	readonly settles: (stage: ReadonlyMap<string, R>) => boolean;
	/** The entry of the stage that answered, given the candidate paths' stage it answered after. */
	readonly choose: (
		first: ReadonlyMap<string, R>,
		answering: ReadonlyMap<string, R>,
	) => ChosenEntry;
	/** The entry at `path`, as the answer holds it: read now, unless a stage read it. */
	readonly entryAt: (path: string) => E;
	/** RI-1619's subject beside the named entry `entry`, at `path`, among the stage that answered. */
	readonly beside: (path: string, entry: E, answering: ReadonlyMap<string, R>) => readonly string[];
	/** Whether a name can point at `path`, where the host does not say. */
	readonly isFile: (path: string) => boolean;
}

/**
 * The lookup's order, whole, for every kind of lookup: the file named, else
 * `css`, else `fallback` — or the stop where the one taken is not there — else
 * the candidate paths, then the walk, settled by {@link settledStage}; the stage
 * read through `policyOf`'s policy, which is handed the host's files and the
 * list it adds each candidate that may hide the entry to.
 */
export function stagedLookup<R, E>(
	options: LookupOptions,
	policyOf: (files: HostFiles, unreadable: UnreadableCandidate[]) => LookupPolicy<R, E>,
): StoppedLookup | LookupAnswer<E> {
	const { root, files } = options;
	const host = hostFiles(root, files);
	const unreadable: UnreadableCandidate[] = [];
	const policy = policyOf(host, unreadable);
	const stages = () => {
		const first = policy.stage(CSS_ENTRY_CANDIDATES.map((path) => joinPath(root, path)));
		const walk = () => policy.stage(entryWalkThrough(root, host.listFolder));
		return { first, answering: settledStage(first, walk, policy.settles) };
	};

	const named = namedEntry(options, host, files.isFile ?? policy.isFile);
	if (named?.kind === "stopped") return named;
	if (named !== null) {
		// The entry first, so a named entry that cannot be read is met before the
		// candidates are; then the stages, read as the lookup reads them without
		// the name, where RI-1619 is said.
		const entry = policy.entryAt(named.path);
		const second = IS_DEV ? policy.beside(named.path, entry, stages().answering) : [];
		return answer(entry, named.path, null, unreadable, second);
	}
	const { first, answering } = stages();
	const { entry, others, passedOver } = policy.choose(first, answering);
	return answer(
		entry === null ? null : policy.entryAt(entry),
		entry,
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
function settledStage<R>(
	first: ReadonlyMap<string, R>,
	next: () => ReadonlyMap<string, R>,
	settles: (stage: ReadonlyMap<string, R>) => boolean,
): ReadonlyMap<string, R> {
	if (settles(first)) return first;
	const later = next();
	return settles(later) || first.size === 0 ? later : first;
}

/** The answer, frozen, with what it found worded once. */
function answer<E>(
	entry: E | null,
	path: string | null,
	passedOver: PassedOverCandidate | null,
	unreadable: readonly UnreadableCandidate[],
	secondEntries: readonly string[],
): LookupAnswer<E> {
	const subjects = {
		passedOver,
		unreadable: Object.freeze([...unreadable]),
		secondEntries: Object.freeze([...secondEntries]),
	};
	return Object.freeze({
		kind: "answered",
		entry,
		...subjects,
		found: Object.freeze(findingsOf({ entry: path, ...subjects })),
	});
}

// ---------------------------------------------------------------------------
// The entry lookup: stages judged as the compiler judges them
// ---------------------------------------------------------------------------

/**
 * The project's entry, with what the lookup found on the way, read whole now;
 * each stylesheet is read once, however many stages list it
 * (docs/editor-api.md#finding-the-entry).
 */
export function lookUpEntry(options: EntryLookupOptions): EntryLookup {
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
function namedEntry(
	{ root, named, namedBy, fallback }: Omit<LookupOptions, "files">,
	{ readConfig, identity }: Pick<HostFiles, "readConfig" | "identity">,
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
	return { config: null, problem: unreadableConfig(path, read) };
}
