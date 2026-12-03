/**
 * The `@import` statements of a Tailwind entry → the migrated file's.
 *
 * Tailwind's own import is replaced by the header — the activation import and
 * the preset — and so is the header an earlier run wrote, so that migrating
 * twice is the same as migrating once. Every other import is the project's:
 * one that leads the file stays where it is, and one that followed a rule is
 * moved up to the lead, because CSS ignores an `@import` after a rule and every
 * directive block the migration writes is one.
 */

import { type AtRule, isCSSAtRuleNamed, scanAtRules } from "../css/at-rules.js";
import { wholeCall } from "../css/calls.js";
import { readImportPrelude } from "../css/imports.js";
import { topLevelCSSWords } from "../css/top-level.js";
import {
	classifySpecifier,
	isPackageSpecifier,
	RI_ACTIVATION_SPECIFIER,
	RI_PRESET_IMPORT_SPECIFIER,
	type SpecifierKind,
	tailwindFileOf,
} from "../directives/package-imports.js";
import type { Reading, Splice, Statement } from "./model.js";
import { removeStatement, replaceStatement } from "./statements.js";
import { type ManualStepKind, manualStep } from "./steps.js";

/** The comment above the preset's import, which says what dropping it does. */
const PRESET_COMMENT = `/* Tailwind's default scales, so the familiar class names keep resolving.
   Drop this line and only what you declare below exists. */`;

/**
 * What every migrated entry starts with, line by line: the activation import,
 * and the preset — Tailwind's default scales as directives — under the comment
 * that says what dropping it does.
 */
export const HEADER = {
	activation: `@import "${RI_ACTIVATION_SPECIFIER}";`,
	presetComment: PRESET_COMMENT,
	preset: `@import "${RI_PRESET_IMPORT_SPECIFIER}";`,
} as const;

/** Options on `@import "tailwindcss"` with no counterpart, and the step each one reports. */
const IMPORT_OPTIONS: ReadonlyMap<string, ManualStepKind> = new Map([
	["prefix", "import-option/prefix"],
	["important", "import-option/important"],
	["source", "import-option/source"],
	["theme", "import-option/theme"],
]);

/** One `@import` of the entry, read: what it names, the condition after it, and whose file that is. */
interface EntryImport {
	readonly target: string;
	readonly condition: string;
	readonly kind: SpecifierKind;
}

/** `rule`, an `@import`, read: null for one whose prelude names nothing. */
function readEntryImport(rule: AtRule): EntryImport | null {
	const read = readImportPrelude(rule.prelude);
	return read === null ? null : { ...read, kind: classifySpecifier(read.target) };
}

/**
 * Whether the header takes the place of an import: Tailwind's, or the header's
 * own from an earlier run. Migrating twice has to be the same as migrating once,
 * while any other `rainbowindex/…` import, a theme say, is the project's.
 */
function replacedByHeader(read: EntryImport | null): boolean {
	return read?.kind === "tailwind" || read?.kind === "marker" || read?.kind === "preset";
}

/**
 * Where the header goes in the input: where the first import that leads the file
 * stands when the header replaces it, so the comments above it stay above the
 * header; ahead of its comments otherwise; and at the lead's end when nothing is
 * imported there.
 */
export function headerPosition(first: Statement | undefined, leadEnd: number): number {
	if (first === undefined) return leadEnd;
	return replacedByHeader(readEntryImport(first.rule)) ? first.rule.start : first.withComments;
}

/** What the entry's imports say about it: see the fields of the same names on the model and the read. */
export function importFacts(rules: readonly AtRule[]): {
	readonly migrated: boolean;
	readonly projectImports: string[];
} {
	const read = rules
		.filter((rule) => rule.name === "import")
		.map(readEntryImport)
		.filter((entry) => entry !== null);
	return {
		migrated:
			read.some(({ target }) => isPackageSpecifier(target)) &&
			!read.some(({ kind }) => kind === "tailwind"),
		projectImports: read
			.filter(({ target, kind }) => kind !== "tailwind" && !isPackageSpecifier(target))
			.map(({ target }) => target),
	};
}

/** The splices that take out the header's comment from an earlier run, each occurrence: the header is written again whole. */
export function presetCommentSplices(input: string): Splice[] {
	const splices: Splice[] = [];
	for (
		let at = input.indexOf(PRESET_COMMENT);
		at !== -1;
		at = input.indexOf(PRESET_COMMENT, at + 1)
	) {
		splices.push({ start: at, end: at + PRESET_COMMENT.length, text: "" });
	}
	return splices;
}

/** Translate one `@import`. */
export function translateImport(reading: Reading, statement: Statement): void {
	const { rule, comments } = statement;
	const read = readEntryImport(rule);
	if (replacedByHeader(read)) {
		// The header goes where the first import stood, under the comments above it.
		if (rule === reading.firstImport) replaceStatement(reading, statement, "");
		else removeStatement(reading, statement);
	} else if (rule.start >= reading.lead.end) {
		// Any other import that follows a rule moves up to the lead: CSS ignores
		// an `@import` after a rule, and every directive block this writes is one.
		removeStatement(reading, statement);
		reading.imports.push([...comments, reading.input.slice(rule.start, rule.end)].join("\n"));
	}
	if (read === null) return;
	const file = tailwindFileOf(read.target);
	if (file === null) return;
	reading.tailwindFiles.add(file);
	for (const option of topLevelCSSWords(read.condition)) {
		const step = IMPORT_OPTIONS.get(wholeCall(option)?.name ?? option);
		if (step) reading.steps.push(manualStep(step, `@import "${read.target}" ${option}`));
	}
}

/**
 * Report a `@layer` statement of one name. It stays as it was: it declares the
 * layer, as it did under Tailwind, while `@cascade <name>;`, the spelling RI-1046
 * names, would put every generated rule in that layer. A statement that lists
 * its names is plain CSS and draws no warning.
 */
export function reportLayerStatement({ steps }: Reading, { rule }: Statement): void {
	const { body, prelude } = rule;
	if (body !== null || topLevelCSSWords(prelude, { separators: "," }).length !== 1) return;
	steps.push(manualStep("layer/one-name", `@layer ${prelude};`, prelude));
}

/**
 * Does inlined text still name an `@import` nobody read?
 *
 * The inliner replaces what it reads, so an `@import` left in the text is one
 * whose contents nobody here has seen: an unresolved path (RI-1041), a chain
 * past the depth or byte cap (RI-1043, RI-1044), and a remote `url(…)` or
 * site-root path, which it warns nothing about because leaving those for the
 * browser is correct, which is why this reads the text rather than the
 * warnings. A conditioned import is not one of them: it is read, inside the
 * at-rule its condition spells.
 *
 * Two kinds do not count, because neither is a file to read: the Tailwind
 * stylesheets skipped on purpose, and the activation markers, which name the
 * package rather than carrying CSS.
 */
export function hasUnreadImport(css: string): boolean {
	return scanAtRules(css).some((rule) => {
		// In any case, as the inliner reads one (project/imports.ts): this text is its
		// output, and an `@IMPORT` it inlined is gone from it.
		if (!isCSSAtRuleNamed(rule.name, "import")) return false;
		const kind = readEntryImport(rule)?.kind;
		return kind !== undefined && kind !== "tailwind" && kind !== "marker";
	});
}
