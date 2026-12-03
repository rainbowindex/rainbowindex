/**
 * Bodies of options: the reader the directives whose keys are settings rather
 * than the names of tokens go through — `@preflight` (preflight.ts), `@spacing`
 * (spacing.ts), `@cascade` (cascade.ts), `@register` (register.ts) and `@fluid`
 * (fluid.ts), and `@rounded`'s `--corner-scale` (scales.ts), a `@color` entry's
 * block and a `@font` face's descriptors.
 *
 * An {@link OptionSchema} says what each option takes and what it says of a
 * value it cannot take, and {@link readOption} reports every key the schema does
 * not know and every value an option cannot read, under the directive's own
 * code. What it reads is the typed partial the caller assigns onto its target,
 * so no reader copies fields one by one.
 */

import { keyword } from "../css/keywords.js";
import { numberOf } from "../css/numbers.js";
import type { Diagnostic } from "../diagnostics.js";
import { keyValueEntries } from "./entries/policy.js";
import type { DeclarationEntry, ScannedEntry } from "./entries/scan.js";
import { atEntry, type BodyReport } from "./report.js";

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

/** What one option's value means, or undefined when the option cannot take it. */
export type OptionReader<T> = (value: string) => T | undefined;

/**
 * A warning about one `key: value` of a body. `about` is whatever the caller
 * names the body by — a slot, a colour entry, `@fluid text` — for the messages
 * that need it.
 */
export type OptionMessage = (key: string, value: string, about: string) => Diagnostic;

/** One option: how its value reads, and the warning for a value it cannot take. */
export interface Option<T> {
	readonly read: OptionReader<T>;
	/** Left out where every value reads. */
	readonly invalid?: OptionMessage;
	/**
	 * The key a body writes it under, where that is not the field it sets:
	 * `chroma-boost` for `chromaBoost`. Left out where the two are one.
	 */
	readonly key?: string;
}

/** An option that reads its value with `read`, and says `invalid` of one it cannot. */
export function option<T>(read: OptionReader<T>, invalid?: OptionMessage): Option<T> {
	return invalid === undefined ? { read } : { read, invalid };
}

/** `option`, written in a body as `key` and setting a field of another name. */
export function writtenAs<T>(key: string, option: Option<T>): Option<T> {
	return { ...option, key };
}

/** The key a body writes the option of `field` under. */
function keyOf(field: string, option: Option<unknown>): string {
	return option.key ?? field;
}

/**
 * The options a body takes, and what it says about the rest.
 *
 * Each directive keeps its own code. What is said of an option is said about
 * its entry, so a code report.ts calls `ENTRY_PRECISE` spans the entry; the
 * schema says nothing of where.
 */
export interface OptionSchema<T extends object> {
	readonly options: { readonly [K in keyof T]-?: Option<Exclude<T[K], undefined>> };
	/** The warning for a key the body does not take. */
	readonly unknown: OptionMessage;
	/**
	 * Keys the body does not take that are worth a sentence of their own, by
	 * where they belong instead: `src` in a font slot, which belongs to a face.
	 */
	readonly misplaced?: Readonly<Record<string, OptionMessage>>;
}

/**
 * Read one `key: value` entry against `schema` into `into`, last one winning,
 * and report a key it does not know or a value it cannot read, about the
 * entry. `about` names the body in what is said of it: the directive, unless
 * the caller knows better.
 */
export function readOption<T extends object>(
	schema: OptionSchema<T>,
	{ key, value, at }: DeclarationEntry,
	into: Partial<T>,
	body: BodyReport,
	about = body.directive,
): void {
	const report = atEntry(body, at);
	let field: (keyof T & string) | undefined;
	for (const name in schema.options) {
		if (keyOf(name, schema.options[name]) !== key) continue;
		field = name;
		break;
	}
	if (field === undefined) {
		const { misplaced } = schema;
		const own = misplaced && Object.hasOwn(misplaced, key) ? misplaced[key] : undefined;
		report.report((own ?? schema.unknown)(key, value, about));
		return;
	}
	const { read, invalid } = schema.options[field];
	const taken = read(value);
	if (taken === undefined) {
		if (invalid) report.report(invalid(key, value, about));
		return;
	}
	into[field] = taken;
}

/** Every entry read against `schema`, as the partial the caller assigns; see {@link readOption}. */
export function readOptions<T extends object>(
	schema: OptionSchema<T>,
	entries: Iterable<DeclarationEntry>,
	report: BodyReport,
	about = report.directive,
): Partial<T> {
	const into: Partial<T> = {};
	for (const entry of entries) readOption(schema, entry, into, report, about);
	return into;
}

/**
 * A body's entries read against `schema`: a colon-less word in it is a key the
 * schema does not know, under the same code.
 */
export function readBodyOptions<T extends object>(
	schema: OptionSchema<T>,
	entries: Iterable<ScannedEntry>,
	report: BodyReport,
	about = report.directive,
): Partial<T> {
	const read = keyValueEntries(entries, report, {
		stray: ({ text }) => ({ say: schema.unknown(text, "", about) }),
	});
	return readOptions(schema, read, report, about);
}

/** Any value, as written. */
export const anyValue: OptionReader<string> = (value) => value;

/** One of `words`, written in lower case, read in any case as a CSS keyword is. */
export function oneOf<W extends string>(...words: readonly W[]): OptionReader<W> {
	return (value) => words.find((word) => word === keyword(value));
}

/**
 * A number (css/numbers.ts), or the number of a dimension with its unit set
 * aside, as these options have always read one — `0.02` and `0.02deg` both
 * read as 0.02 — and nothing for any other text.
 */
export const aNumber: OptionReader<number> = (value) => numberOf(value) ?? undefined;

/**
 * A flag: `true`/`false`, the way a CSS value spells one, or `on`/`off`, the
 * way `@preflight` has always spelled its categories. The boolean grammar
 * every option reads — a `@color` entry's `data-theme` and `parabolic`, a
 * face's `preload`, a preflight category, `@register`'s `inherits` — so that
 * `preload: no` is a value the option cannot take rather than a silent
 * `false`. The four words are keywords, and a CSS keyword is ASCII
 * case-insensitive: `TRUE` and `Off` read as `true` and `off` do.
 */
export const aFlag: OptionReader<boolean> = (value) => {
	const word = keyword(value);
	return word === "true" || word === "on"
		? true
		: word === "false" || word === "off"
			? false
			: undefined;
};

/** The keys a body writes a set of options under: `unicode-range`, not `unicodeRange`. */
export function writtenKeys(options: Readonly<Record<string, Option<unknown>>>): string[] {
	return Object.entries(options).map(([field, option]) => keyOf(field, option));
}

/**
 * What a message says a {@link aFlag} option takes, wherever the body spells
 * its flags as a CSS value does — every body but `@preflight`, whose categories
 * are `on` or `off`.
 */
export const FLAG_WORDS = '"true" or "false"';

/**
 * The keys a set of options takes, for a message: `min, max, unit and
 * multiplier`, or with `or` for a sentence that offers them —
 * `order, utilities or base`. Read from the schema, so the message cannot
 * drift from what the body takes.
 */
export function listed(
	options: Readonly<Record<string, Option<unknown>>>,
	last: "and" | "or" = "and",
): string {
	const keys = writtenKeys(options);
	return keys.length < 2 ? keys.join("") : `${keys.slice(0, -1).join(", ")} ${last} ${keys.at(-1)}`;
}
