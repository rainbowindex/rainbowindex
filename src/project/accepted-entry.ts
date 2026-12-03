/**
 * The lookup for a stylesheet to rewrite rather than one to compile — `init`
 * writing a preset, `migrate` finding a Tailwind entry: the entry lookup's
 * order (entry-lookup.ts), with the caller's own test of a text in place of
 * the compiler's judgement. Nothing but the text is read, so the order alone
 * decides: the file named, else `css`, else `fallback`, else the first
 * stylesheet accepted on the candidate paths, else on the walk. IO-free.
 */

import { IS_DEV } from "../runtime.js";
import { joinPath } from "../paths.js";
import { CSS_ENTRY_CANDIDATES, entryWalkThrough } from "./css-entry.js";
import { findingsOf, type LookupFinding } from "./entry-findings.js";
import {
	type EntryLookupOptions,
	hostFiles,
	namedEntry,
	type StoppedLookup,
} from "./entry-lookup.js";
import { textReader, type UnreadableCandidate } from "./entry-sheets.js";

export interface AcceptedLookupOptions extends Omit<EntryLookupOptions, "resolve"> {
	/** Whether a stylesheet's text is one the caller is looking for. */
	readonly accepts: (css: string) => boolean;
}

/** What the lookup for a stylesheet to rewrite answered. */
export interface AcceptedAnswer {
	readonly kind: "answered";
	/** The stylesheet, under its one spelling, or `null` when none was accepted. */
	readonly entry: string | null;
	/** Candidates that are there and could not be read, with why: RI-1404's subjects. */
	readonly unreadable: readonly UnreadableCandidate[];
	/**
	 * The other stylesheets accepted in the stage that decided, RI-1619's
	 * subject: read in development only, where RI-1619 is said.
	 */
	readonly secondEntries: readonly string[];
	/** What the lookup found besides the stylesheet, as the commands say it (`findingsOf`). */
	readonly found: readonly LookupFinding[];
}

/**
 * The stylesheet a caller looks for by its text, read whole now. A named one is
 * taken whatever its text says; RI-1613 and RI-1605 stop as they stop the entry
 * lookup.
 */
export function lookUpAccepted(options: AcceptedLookupOptions): StoppedLookup | AcceptedAnswer {
	const { root, files, accepts } = options;
	const host = hostFiles(root, files);
	const unreadable: UnreadableCandidate[] = [];
	const texts = textReader(host, unreadable);
	// The stylesheets among `paths` whose text is accepted, by identity, in order.
	const stage = (paths: Iterable<string>): string[] => {
		const found = new Set<string>();
		for (const path of paths) {
			const read = texts.read(path);
			if (read !== null && accepts(read.text)) found.add(read.path);
		}
		return [...found];
	};
	// The first stage that accepts a stylesheet decides.
	const decided = (): string[] => {
		const first = stage(CSS_ENTRY_CANDIDATES.map((path) => joinPath(root, path)));
		return first.length > 0 ? first : stage(entryWalkThrough(root, host.listFolder));
	};

	const named = namedEntry(options, host, files.isFile ?? ((path) => texts.read(path) !== null));
	if (named?.kind === "stopped") return named;
	if (named !== null) {
		const others = IS_DEV ? decided().filter((path) => path !== named.path) : [];
		return answer(named.path, unreadable, others);
	}
	const [entry = null, ...others] = decided();
	return answer(entry, unreadable, IS_DEV ? others : []);
}

/** The answer, frozen, with what it found worded once. */
function answer(
	entry: string | null,
	unreadable: readonly UnreadableCandidate[],
	secondEntries: readonly string[],
): AcceptedAnswer {
	const subjects = {
		unreadable: Object.freeze([...unreadable]),
		secondEntries: Object.freeze([...secondEntries]),
	};
	return Object.freeze({
		kind: "answered",
		entry,
		...subjects,
		found: Object.freeze(findingsOf({ entry, passedOver: null, ...subjects })),
	});
}
