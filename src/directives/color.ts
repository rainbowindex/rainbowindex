/**
 * The `@color` body: its entries — the canonical `name { ramp: …; … }` block
 * with its options, and the `name: value` declaration — read into the
 * definitions they make. What a value is, is color-entry-value.ts's; `@color dark`
 * is color-dark.ts's.
 */

import { keyword } from "../css/keywords.js";
import { readNumber } from "../css/numbers.js";
import { topLevelCSSWords } from "../css/top-level.js";
import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { ColorDarkOverride } from "../theme/colors.js";
import { type DraftColor, parseColorValue } from "./color-entry-value.js";
import { type EntryBlockSpec, readEntryBlock } from "./entries/block.js";
import {
	asDeclaration,
	type MalformedPolicy,
	nestedBodyPolicy,
	wellFormed,
} from "./entries/policy.js";
import { type BlockEntry, type BodyEntry, NESTED_ENTRIES, scanEntries } from "./entries/scan.js";
import {
	aFlag,
	FLAG_WORDS,
	listed,
	type OptionMessage,
	type OptionSchema,
	option,
	readOption,
	writtenAs,
} from "./options.js";
import type { BodyCap } from "./foundation.js";
import { acceptsKey, atEntry, type BodyReport } from "./report.js";

/**
 * The most entries a `@color` body holds, to bound what an adversarial one
 * allocates: the row's `cap`, applied before the body is read.
 */
const MAX_COLOR_ENTRIES = 500;

/** The `@color` row's cap ({@link MAX_COLOR_ENTRIES}). */
export const COLOR_CAP: BodyCap = {
	entries: MAX_COLOR_ENTRIES,
	refused: () =>
		diagnostic(
			"RI-1101",
			`@color directive exceeds ${MAX_COLOR_ENTRIES} entries. Trim the entries. The rest were skipped.`,
		),
};

/** An entry's options, read from its block. */
interface ColorEntryOptions {
	dark?: ColorDarkOverride;
	themeable?: boolean;
	parabolic?: boolean;
}

/**
 * The options a `@color` entry's block takes beside its value. `dark` is the
 * one with a grammar of its own — `mirror`, `fixed`, or `shift chroma … hue …`.
 */
const COLOR_ENTRY_KEYS: OptionSchema<ColorEntryOptions>["options"] = {
	dark: option(
		parseDarkOverrideValue,
		cannotTake('"mirror", "fixed", or "shift chroma <n> hue <n>"'),
	),
	themeable: writtenAs("data-theme", option(aFlag, cannotTake(FLAG_WORDS))),
	parabolic: option(aFlag, cannotTake(FLAG_WORDS)),
};

const COLOR_ENTRY_OPTIONS: OptionSchema<ColorEntryOptions> = {
	options: COLOR_ENTRY_KEYS,
	unknown: (key, _value, name) =>
		diagnostic(
			"RI-1127",
			`@color entry "${name}" has an option "${key}" it doesn't take. Use ramp or value, then ${listed(COLOR_ENTRY_KEYS, "or")}. The option was ignored.`,
		),
};

/** The warning for a `@color` entry option set to a value it cannot take, which `expected` names. */
function cannotTake(expected: string): OptionMessage {
	return (key, value, name) =>
		diagnostic(
			"RI-1127",
			`@color entry "${name}" has ${key} "${value}", which it can't take. Use ${expected}. The option was ignored.`,
		);
}

/**
 * One `@color` entry in either form, read alike: its key and value, and the
 * options its block states — none for the declaration form.
 */
interface ColorEntry {
	readonly key: string;
	readonly value: string;
	readonly options: ColorEntryOptions;
	/** Whether the block said anything besides its value, read or not. */
	readonly stated: boolean;
}

/**
 * Read a `@color` body's entries into the colours they define. The registry
 * row's reader: the removals are the resolver's, which merges what this
 * returns, and the entry cap the resolver's too.
 *
 * Supports:
 * - `brand: 0.18 330;`                                → generative (chroma + hue)
 * - `accent: oklch(0.72 0.21 330);`                   → explicit single value
 * - `surface: oklch(0.98 0.01 260) / oklch(0.15 ...);` → light/dark pair
 * - `brand { ramp: 0.18 330; dark: fixed; }`           → per-color dark override
 * - `brand { ramp: 0.18 330; dark: shift chroma +0.02 hue +10; }` → shift override
 *
 * A declaration whose block never closes is read as a value without options,
 * and text with no colon is no colour ({@link nestedBodyPolicy}).
 */
export function readColorBody(
	entries: Iterable<BodyEntry>,
	report: BodyReport,
): Record<string, DraftColor> {
	const colors: Record<string, DraftColor> = {};
	for (const entry of wellFormed(entries, nestedBodyPolicy(report), report)) {
		const about = atEntry(report, entry.at);
		const read =
			entry.kind === "block"
				? readColorEntry(entry, about)
				: { key: entry.key, value: entry.value, options: {}, stated: false };
		if (read === null || !acceptsKey(about, read.key)) continue;
		const def = parseColorValue(read.key, read.value, about);
		if (!def) continue;
		if (def.type === "generative") {
			if (read.options.dark) def.dark = read.options.dark;
			if (read.options.themeable) def.themeable = true;
			if (read.options.parabolic !== undefined) def.parabolic = read.options.parabolic;
		} else if (read.stated) {
			about.report(
				diagnostic(
					"RI-1108",
					`@color "${read.key}" has an options block, but its value isn't generative. Dark, data-theme and parabolic options apply only to "chroma hue" colors, so they were ignored.`,
				),
			);
		}
		colors[read.key] = def;
	}
	return colors;
}

/** RI-1127 for text in a `@color` entry's block that declares nothing. */
function notAnOption(name: string, text: string): Diagnostic {
	return diagnostic(
		"RI-1127",
		`@color entry "${name}" holds "${text}" with no value. Options are declarations, as in \`data-theme: true;\`. It was ignored.`,
	);
}

/** An entry's declaration with a `{ … }` block after it: read without the block, and said of. */
function blockedOption(name: string): MalformedPolicy["blocked"] {
	return (entry) => ({
		say: diagnostic(
			"RI-1127",
			`@color entry "${name}" has ${entry.key} with a { … } block, which it can't take. The block was ignored.`,
		),
		read: asDeclaration(entry),
	});
}

/**
 * The slot a `@color` entry's block reserves: its value, which `ramp` and
 * `value` both name. A value with a `{ … }` block after it is read as an
 * option with one is.
 */
function colorEntrySpec(name: string): EntryBlockSpec<"value"> {
	return {
		slots: { value: ["ramp", "value"] },
		malformed: { blocked: blockedOption(name) },
	};
}

/**
 * What a `@color` entry's block makes of a malformed option. An option is left
 * out, never removed. An empty value and a block that never closes read as the
 * value they hold, which the option then judges.
 */
function colorEntryPolicy(name: string): MalformedPolicy {
	return {
		blocked: blockedOption(name),
		stray: (entry) => ({ say: notAnOption(name, entry.text) }),
		unclosed: (entry) => ({ read: asDeclaration(entry) }),
		unclosedText: (entry) => ({ say: notAnOption(name, entry.text) }),
		empty: (entry) => ({ read: entry }),
		removal: (entry) =>
			// A removal of the value is no option, and the missing value says so.
			colorEntrySpec(name).slots.value.includes(entry.key)
				? {}
				: {
						say: diagnostic(
							"RI-1127",
							`@color entry "${name}" sets ${entry.key} to initial. Leave the option out instead: an entry's option can't be removed. The option was ignored.`,
						),
					},
	};
}

/**
 * Read the canonical `@color` entry — `punchy { ramp: …; data-theme: true; }` —
 * into its value and its options, straight from the block's declarations.
 *
 * `ramp` and `value` are two names for the same slot on purpose: a generative
 * pair and an `oklch()` behave differently enough that a reader should not have
 * to work out which one they are looking at. Either key is accepted for either
 * kind; the names are documentation, not a check. The block is a nested rule, so
 * its declarations end at `;` and nowhere else.
 */
function readColorEntry(entry: BlockEntry, report: BodyReport): ColorEntry | null {
	const { name } = entry;
	const block = readEntryBlock(
		scanEntries(entry.block, NESTED_ENTRIES, entry.place),
		colorEntrySpec(name),
		report,
	);
	const options: ColorEntryOptions = {};
	for (const option of wellFormed(block.rest, colorEntryPolicy(name), report)) {
		if (option.kind === "block") report.report(notAnOption(name, `${option.written} { … }`));
		else readOption(COLOR_ENTRY_OPTIONS, option, options, report, name);
	}
	const { value } = block.slots;
	if (value === undefined || value === "") {
		report.report(
			diagnostic(
				"RI-1126",
				`@color entry "${name}" has a block but no \`ramp:\` or \`value:\` declaration, so it defines no color. Write \`${name} { ramp: <chroma> <hue>; }\` or \`${name} { value: oklch(…); }\`.`,
			),
		);
		return null;
	}
	return { key: name, value, options, stated: block.stated };
}

/**
 * `shift`'s deltas, from the words after it: `chroma <n>` and `hue <n>`, either
 * left out. A sign standing apart from its number is one with it: Prettier writes
 * `chroma +0.02` as `chroma + 0.02`. Undefined for anything else.
 */
function readShift(
	words: readonly string[],
): { chromaDelta: number; hueDelta: number } | undefined {
	const deltas = { chromaDelta: 0, hueDelta: 0 };
	for (let i = 0; i < words.length; ) {
		const key = keyword(words[i]);
		if (key !== "chroma" && key !== "hue") return undefined;
		const sign = words[i + 1];
		const spaced = sign === "+" || sign === "-";
		const delta = readNumber(spaced ? `${sign}${words[i + 2] ?? ""}` : (sign ?? ""));
		if (delta === null) return undefined;
		deltas[key === "chroma" ? "chromaDelta" : "hueDelta"] = delta;
		i += spaced ? 3 : 2;
	}
	return deltas;
}

/**
 * Parse the value of a `dark: …` override from within a color entry's options
 * block — e.g. "fixed", "mirror", or "shift chroma +0.02 hue +10". The caller
 * has already isolated the `dark` key, so this works on the bare value.
 */
function parseDarkOverrideValue(value: string): ColorDarkOverride | undefined {
	const [head = "", ...rest] = topLevelCSSWords(value);
	const strategy = keyword(head);
	if (rest.length === 0 && strategy === "mirror") return { strategy: "mirror" };
	if (rest.length === 0 && strategy === "fixed") return { strategy: "fixed" };
	if (strategy !== "shift") return undefined;
	const deltas = readShift(rest);
	return deltas === undefined ? undefined : { strategy: "shift", ...deltas };
}
