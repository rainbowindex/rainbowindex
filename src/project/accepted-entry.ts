/**
 * The lookup for a stylesheet to rewrite rather than one to compile — `init`
 * writing a preset, `migrate` finding a Tailwind entry: the entry lookup's
 * order ({@link stagedLookup}), with the caller's own test of a text in place
 * of the compiler's judgement. Nothing but the text is read, so the order alone
 * decides: the file named, else `css`, else `fallback`, else the first
 * stylesheet accepted on the candidate paths, else on the walk. An editor
 * host's files enter loose ({@link lookUpAccepted}); the disk's are read as
 * they are ({@link lookUpAcceptedOn}).
 */

import {
	type EntryLookupOptions,
	type HostLookupOptions,
	type LookupAnswer,
	type LookupPolicy,
	type StoppedLookup,
	stagedLookup,
} from "./entry-lookup.js";
import { type TextReader, textReader } from "./entry-sheets.js";
import { fromLooseHost } from "./host-files.js";

export interface AcceptedLookupOptions extends Omit<EntryLookupOptions, "resolve"> {
	/** Whether a stylesheet's text is one the caller is looking for. */
	readonly accepts: (css: string) => boolean;
}

/**
 * What the lookup for a stylesheet to rewrite answered: the stylesheet, under
 * its one spelling, or `null` when none was accepted; RI-1619's subject is the
 * other stylesheets accepted in the stage that decided. No walk overturns a
 * stage here, so `passedOver` is always `null`.
 */
export type AcceptedAnswer = LookupAnswer<string>;

/**
 * The stylesheet a caller looks for by its text, read whole now. A named one is
 * taken whatever its text says; RI-1613 and RI-1605 stop as they stop the entry
 * lookup.
 */
export function lookUpAccepted(options: AcceptedLookupOptions): StoppedLookup | AcceptedAnswer {
	return lookUpAcceptedOn({ ...options, files: fromLooseHost(options.root, options.files) });
}

/** {@link lookUpAccepted} over files the lookup reads as they are: the disk's. */
export function lookUpAcceptedOn(
	options: HostLookupOptions & Pick<AcceptedLookupOptions, "accepts">,
): StoppedLookup | AcceptedAnswer {
	return stagedLookup(options, (files, unreadable) =>
		acceptingPolicy(textReader(files, unreadable), options.accepts),
	);
}

/**
 * A stage is the stylesheets whose text `accepts` takes; the first stage that
 * holds one decides, and its first is the answer.
 */
function acceptingPolicy(
	texts: TextReader,
	accepts: (css: string) => boolean,
): LookupPolicy<string, string> {
	return {
		stage(paths) {
			const found = new Map<string, string>();
			for (const path of paths) {
				const read = texts.read(path);
				if (read !== null && accepts(read.text) && !found.has(read.path)) {
					found.set(read.path, read.text);
				}
			}
			return found;
		},
		settles: (stage) => stage.size > 0,
		choose(_first, answering) {
			const [entry = null, ...others] = answering.keys();
			return { entry, others, passedOver: null };
		},
		entryAt: (path) => path,
		beside: (path, _entry, answering) => [...answering.keys()].filter((other) => other !== path),
		isFile: (path) => texts.read(path) !== null,
	};
}
