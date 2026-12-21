/**
 * The scanner's two readings of a file, held to the contract they share.
 *
 * `extractClassesFromSource` is the build's reading — the set of class names a
 * file holds — and `extractClassCandidates` the editor's: each candidate with
 * the span it was found at and its origin. They are one scan,
 * so a candidate test reads through {@link candidatesOf}, which proves the value
 * parity and the span invariants on every input it is handed: a test written in
 * any file checks what the candidate suite checks.
 *
 * A test that needs what the scan reported reads through {@link readFile},
 * which holds the two readings' diagnostics to the same parity as their
 * values: the editor and the build must report the same problems, the editor
 * alone saying where. Read a diagnostic's place with `spanText` (spans.ts).
 *
 * A complexity guard, which times one reading against another, reads through
 * {@link buildClasses}: the build's reading alone, with none of the parity
 * the rest of the kit proves on every input.
 */

import { expect } from "vitest";
import { authoredCandidates } from "../../../src/scanner/candidates.js";
import {
	extractClassCandidates,
	extractClassesFromSource,
	type SourceExtractionInput,
} from "../../../src/scanner/class-extraction.js";
import {
	CLASS_HELPER_NAMES,
	CLASS_MAP_HELPER_NAMES,
	VARIANT_HELPER_NAMES,
} from "../../../src/scanner/helper-names.js";
import type { CandidateOrigin, ClassCandidate } from "../../../src/scanner/sinks.js";
import { MAX_LINE_LENGTH } from "../../../src/scanner/token-grammar.js";
import { hearing, type Said } from "../kit/diagnostics.js";
import { type Reasons, rows, type Table } from "../kit/rows.js";

/**
 * The span contract every candidate keeps, which is what the editor acts on:
 * the source slice is the value, and a candidate's `list` holds it. (A group
 * member's span is `@apply`'s alone, and is not read here.)
 */
function expectSpanInvariants(input: SourceExtractionInput, candidates: ClassCandidate[]): void {
	for (const candidate of candidates) {
		const { value, start, end, list } = candidate;
		expect(input.content.slice(start, end), value).toBe(value);
		if (list !== undefined) expect(list.start <= start && end <= list.end, value).toBe(true);
	}
}

/**
 * One file as both readings read it, and what they reported: the editor's
 * diagnostics, each with the span it points at (or null).
 */
export interface FileReading extends Said {
	/** The editor's candidates, as {@link candidatesOf} answers them. */
	readonly candidates: ClassCandidate[];
	/** The build's class set. */
	readonly classes: ReadonlySet<string>;
}

/**
 * Both readings of `input`, after asserting what {@link candidatesOf} does and
 * that they reported the same problems, places included, in the same order —
 * and that each span they report lies inside the content.
 *
 *     const { codes, found } = readFile({ path: "/p/a.html", content });
 *     expect(codes).toEqual(["RI-1413"]);
 *     expect(spanText(content, found[0])).toBe(group);
 */
export function readFile(input: SourceExtractionInput): FileReading {
	const build = hearing((report) => extractClassesFromSource(input, report));
	const { value: candidates, ...editor } = hearing((report) =>
		extractClassCandidates(input, report),
	);
	expect(new Set(candidates.map((c) => c.value))).toEqual(build.value);
	expectSpanInvariants(input, candidates);
	expect(editor.found, "the build and the editor report the same problems").toEqual(build.found);
	for (const { message, span } of editor.found) {
		if (span === null) continue;
		const [start, end] = span;
		expect(0 <= start && start <= end && end <= input.content.length, message).toBe(true);
	}
	return { candidates, classes: build.value, ...editor };
}

/**
 * The candidates `input` holds, after asserting that their values are exactly
 * the build's class set, that every span keeps the contract above, and that
 * both readings reported the same problems: {@link readFile}'s candidates.
 */
export function candidatesOf(input: SourceExtractionInput): ClassCandidate[] {
	return readFile(input).candidates;
}

/**
 * The build's class set for one file, as a list, read through {@link readFile}:
 * so it holds the editor's reading to the same values, spans and problems.
 */
export function classesOf(input: SourceExtractionInput): string[] {
	return [...readFile(input).classes];
}

/**
 * The build's class set for one file, and nothing else: no parity check, no
 * span contract, what it reported thrown away. For complexity guards only,
 * which time one reading; every other test reads through {@link readFile}.
 */
export function buildClasses(input: SourceExtractionInput): ReadonlySet<string> {
	return extractClassesFromSource(input);
}

/** The first candidate whose value is `value`; failing, named, when there is none. */
export function byValue(candidates: readonly ClassCandidate[], value: string): ClassCandidate {
	const found = candidates.find((c) => c.value === value);
	expect(found, `candidate "${value}" missing`).toBeDefined();
	return found as ClassCandidate;
}

/**
 * What {@link originsAt} answers for one value: the origin of the one
 * candidate that has it, each origin in source order where several do, and
 * `"absent"` where none does — never `"plain"` for a word nothing read.
 */
export type OriginAt = CandidateOrigin | "absent" | readonly CandidateOrigin[];

/**
 * Each of `values`' origins in `input`, read through {@link candidatesOf}, so
 * an origin row proves the value parity and the span contract as well. One
 * value a file holds twice — a variant key and the class of the same name — is
 * both origins, in the order they are written.
 */
export function originsAt(
	input: SourceExtractionInput,
	values: readonly string[],
): Record<string, OriginAt> {
	const candidates = candidatesOf(input);
	return Object.fromEntries(
		values.map((value) => {
			const origins = candidates.filter((c) => c.value === value).map((c) => c.origin);
			return [value, origins.length === 0 ? "absent" : origins.length === 1 ? origins[0] : origins];
		}),
	);
}

/**
 * `unit` repeated past the longest line the whole-file scan reads
 * (`MAX_LINE_LENGTH`), so a line holding it is one the scan drops and only the
 * context-aware collectors still read.
 */
export function pastLineLimit(unit = "x"): string {
	return unit.repeat(Math.ceil((MAX_LINE_LENGTH + 100) / unit.length));
}

/**
 * A file type the scanner reads, and how its authors write one class list in
 * it: in a class attribute where the dialect writes markup or JSX, and as a
 * helper call's argument where it is script alone.
 */
export interface FileKind {
	/** A path of the type, which is what the scanner reads the dialect from. */
	readonly path: string;
	/** A whole file holding `classes` as its one class list. */
	readonly classList: (classes: string) => string;
	/** The origin each class in that list carries. */
	readonly origin: CandidateOrigin;
}

const markup = (path: string): FileKind => ({
	path,
	classList: (classes) => `<div class="${classes}"></div>\n`,
	origin: "attribute",
});
const jsx = (path: string): FileKind => ({
	path,
	classList: (classes) => `export const A = () => <div className="${classes}" />;\n`,
	origin: "attribute",
});
const script = (path: string): FileKind => ({
	path,
	classList: (classes) => `export const a = cn("${classes}");\n`,
	origin: "helper",
});

/**
 * Every dialect the scanner reads (scanner/regions.ts), by its extension: a
 * property of the scanner that holds for a class list holds in each of them,
 * so a suite asks all of them rather than the few its author picked.
 */
export const DIALECTS = {
	html: markup("/app/index.html"),
	vue: {
		path: "/app/App.vue",
		classList: (classes) => `<template><div class="${classes}"></div></template>\n`,
		origin: "attribute",
	},
	svelte: markup("/app/App.svelte"),
	astro: markup("/app/Page.astro"),
	md: markup("/app/notes.md"),
	tsx: jsx("/app/App.tsx"),
	jsx: jsx("/app/App.jsx"),
	mdx: { ...jsx("/app/page.mdx"), classList: (classes) => `<div className="${classes}" />\n` },
	ts: script("/app/ui.ts"),
	js: script("/app/ui.js"),
} as const satisfies Readonly<Record<string, FileKind>>;

/**
 * A helper the scanner reads by its name (scanner/helper-names.ts), called the
 * way its kind is: its two classes, `flex` and `px-2`, each read with the
 * helper origin and the helper's name, and the code around them never a class.
 */
export interface Helper {
	readonly name: string;
	/** What the call's argument is: a class list (`cn`), a variant config (`cva`), a class map (`classMap`). */
	readonly form: "a class list" | "a variant config" | "a class map";
	/** A script file's text holding the one call. */
	readonly content: string;
	/** The classes the call writes, each read with the helper origin. */
	readonly classes: readonly string[];
	/** The code around them, by what {@link originsAt} answers for it. */
	readonly code: Readonly<Record<string, OriginAt>>;
}

/**
 * Every helper name the scanner reads, each called as its kind is: as with
 * {@link DIALECTS}, a property of the helpers holds for each name, so a suite
 * asks all of them rather than the few its author picked.
 */
export const HELPERS: readonly Helper[] = [
	...CLASS_HELPER_NAMES.map(
		(name): Helper => ({
			name,
			form: "a class list",
			content: `const a = ${name}("flex", on && "px-2");`,
			classes: ["flex", "px-2"],
			code: { on: "absent" },
		}),
	),
	...VARIANT_HELPER_NAMES.map(
		(name): Helper => ({
			name,
			form: "a variant config",
			content: `const v = ${name}({ base: "flex", variants: { size: { sm: "px-2" } } });`,
			classes: ["flex", "px-2"],
			code: { base: "absent", size: "absent", sm: "absent" },
		}),
	),
	...CLASS_MAP_HELPER_NAMES.map(
		(name): Helper => ({
			name,
			form: "a class map",
			content: `const m = ${name}({ flex: on, "px-2": off });`,
			classes: ["flex", "px-2"],
			code: { on: "absent", off: "absent" },
		}),
	),
];

/**
 * A class binding — Vue's `:class` and `v-bind:class`, Alpine's `:class` and
 * `x-bind:class` — whose value is an expression: its string literals are class
 * lists, and the identifiers and operands around them are code.
 */
export interface Binding {
	readonly path: string;
	readonly content: string;
	/** The classes its literals write, each read with the attribute origin. */
	readonly classes: readonly string[];
	/** The code around them, by what {@link originsAt} answers for it: never a class. */
	readonly code: Readonly<Record<string, OriginAt>>;
}

/**
 * The class bindings every suite about one asks, each property of its own over
 * the one list — the origins they give, that their bracketed expressions are
 * no class with whitespace in it.
 */
export const BINDINGS: readonly Binding[] = [
	{
		path: "a.vue",
		content: `<template><div :class="[active ? 'underline' : '', 'flex']"></div></template>`,
		classes: ["underline", "flex"],
		code: { active: "absent" },
	},
	{
		path: "a.vue",
		content: `<template><div :class="[isActive ? 'underline' : '', 'flex']"/></template>`,
		classes: ["underline", "flex"],
		code: { isActive: "absent" },
	},
	{
		path: "a.vue",
		content: `<template><div v-bind:class="active ? 'underline' : 'flex'"></div></template>`,
		classes: ["underline", "flex"],
		code: { active: "plain" },
	},
	{
		path: "a.vue",
		content: `<template><div v-bind:class="[size === 'lg' ? 'p-8' : 'p-4']"/></template>`,
		classes: ["p-8", "p-4"],
		code: { size: "absent", lg: "expression" },
	},
	{
		path: "a.html",
		content: `<div :class="[active ? 'underline' : '', 'flex']"></div>`,
		classes: ["underline", "flex"],
		code: { active: "absent" },
	},
	{
		path: "a.html",
		content: `<div x-data="{ active: true }" :class="[active ? 'underline' : '', 'flex']"></div>`,
		classes: ["underline", "flex"],
		code: { active: "plain" },
	},
	{
		path: "a.html",
		content: `<div x-data="{ a: true }" :class="[a ? 'underline' : '', 'flex']"></div>`,
		classes: ["underline", "flex"],
		code: { a: "plain" },
	},
	{
		path: "a.html",
		content: `<div x-bind:class="active ? 'underline' : 'flex'"></div>`,
		classes: ["underline", "flex"],
		code: { active: "plain" },
	},
	{
		path: "a.html",
		content: `<div x-bind:class="[a ? 'underline' : '', 'flex']"></div>`,
		classes: ["underline", "flex"],
		code: { a: "absent" },
	},
];

/** A run of SVG path data: what a `d="…"` holds, and what the token grammar tears into fragments. */
export const PATH_DATA = "M9.9,9.9c-.3-.1-.5-.2";

/**
 * What reading a file yields, and as what, as one row shape for the scanner
 * suites: a file, and each value it names with what the reading gives it — the
 * origin {@link originsAt} answers, `"absent"` where no candidate has it, or
 * `"read"` where a row is about the build's class set alone and any origin
 * will do. A kept/dropped pair, a `toContain` and a `not.toContain` are each
 * one value of such a row, and a row read here also proves the value parity,
 * the span contract and the diagnostics' parity {@link readFile} holds every
 * reading to.
 */

/** What a row says of one value: its origin, `"absent"`, or `"read"` for present with any origin. */
export type Reading = OriginAt | "read";

/**
 * A file, and what reading it gives each value it names; and, where the row is
 * about them, what the editor's checks take of it (`authoredCandidates`,
 * src/scanner/candidates.ts): the helper each named class is read as an
 * argument of, and which of the named values are authored.
 */
export interface ReadingRow extends SourceExtractionInput {
	readonly values: Readonly<Record<string, Reading>>;
	/** Value → the helper an authored candidate of it was read as an argument of. */
	readonly helpers?: Readonly<Record<string, string>>;
	/** The named values the authored reading keeps, in the order `values` names them. */
	readonly authored?: readonly string[];
}

/**
 * Assert what `row` says of each value it names, read through {@link originsAt},
 * and its `helpers` and `authored` where it gives them.
 */
export function expectReading({ values, helpers, authored, ...input }: ReadingRow): void {
	const names = Object.keys(values);
	const found = originsAt(input, names);
	const read = Object.fromEntries(
		names.map((name) => {
			const at = found[name];
			return [name, values[name] === "read" && at !== "absent" ? "read" : at];
		}),
	);
	expect(read).toEqual(values);
	if (helpers === undefined && authored === undefined) return;
	const candidates = authoredCandidates(input);
	if (helpers !== undefined) {
		const named = Object.fromEntries(
			candidates.flatMap(({ value, helperName }) =>
				helperName === undefined ? [] : [[value, helperName] as const],
			),
		);
		expect(named, "the helper each class is read as an argument of").toMatchObject(helpers);
	}
	if (authored !== undefined) {
		const kept = new Set(candidates.map(({ value }) => value));
		expect(
			names.filter((name) => kept.has(name)),
			"the named values authored",
		).toEqual(authored);
	}
}

/**
 * One test per row of `table`, each read through {@link expectReading}: the one
 * runner for a table of {@link ReadingRow}s. The rows `except` names are left
 * out, each with its reason, as {@link rows} has them.
 *
 *     readings({ "a class list": { path: "/p/a.html", content, values: read("p-4") } });
 */
export function readings(table: Table<ReadingRow>, except?: Reasons): void {
	rows(table, (_name, row) => expectReading(row), except);
}

/** Each of `values` read with any origin: a row's values where the row is about the class set. */
export function read(...values: readonly string[]): Record<string, Reading> {
	return Object.fromEntries(values.map((value) => [value, "read"]));
}

/**
 * A row per dialect ({@link DIALECTS}), named `in .<extension>` — or
 * `<label> in .<extension>` where a `label` says what the row is about: the
 * class list `list` written where the dialect writes one, holding `values`.
 */
export function everyDialect(
	list: string,
	values: Readonly<Record<string, Reading>>,
	label?: string,
): [string, ReadingRow][] {
	return EACH_DIALECT.map(([name, { path, classList }]) => [
		label === undefined ? `in .${name}` : `${label} in .${name}`,
		{ path, content: classList(list), values },
	]);
}

/** `kept` read with any origin and `dropped` absent: a kept/dropped row's values. */
export function keptAndDropped(
	kept: readonly string[],
	dropped: readonly string[],
): Record<string, Reading> {
	return {
		...Object.fromEntries(kept.map((value) => [value, "read"])),
		...Object.fromEntries(dropped.map((value) => [value, "absent"])),
	};
}

/** Each dialect, as `[name, dialect]`, for a table generated over all of them. */
export const EACH_DIALECT = Object.entries(DIALECTS);

/**
 * Each of `values`, by its first candidate, as one string: `value: origin`,
 * then the helper it was read as an argument of and its call — `px-2: helper ri
 * #0` — the calls numbered in the order they first appear here, since a call's
 * id is comparable only within one reading. Which candidates share a call is
 * then part of the value a test compares.
 */
export function assignments(
	candidates: readonly ClassCandidate[],
	values: readonly string[],
): string[] {
	const calls = new Map<number, number>();
	return values.map((value) => {
		const candidate = candidates.find((c) => c.value === value);
		if (candidate === undefined) return `${value}: absent`;
		const { origin, helperName, callId } = candidate;
		let call = "";
		if (callId !== undefined) {
			if (!calls.has(callId)) calls.set(callId, calls.size);
			call = ` #${calls.get(callId)}`;
		}
		return `${value}: ${origin}${helperName === undefined ? "" : ` ${helperName}`}${call}`;
	});
}
