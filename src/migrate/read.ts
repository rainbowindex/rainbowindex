/**
 * The read: every statement of a Tailwind entry, visited in source order, each
 * by its step, into the {@link MigrationModel} every step after it reads.
 *
 * `imports.ts` translates `@import` and reports `@layer`, `theme-place.ts`
 * places `@theme` (read by `theme.ts`), `variants.ts` reads `@custom-variant`,
 * `sources.ts` translates `@source`, and `utility.ts` and `keyframes.ts` keep
 * their at-rules for later. An at-rule with no counterpart is reported here.
 * Whatever no step reads is carried through as written.
 */

import { trimCSSWhitespace } from "../chars.js";
import { scanAtRules } from "../css/at-rules.js";
import { parentPath } from "../paths.js";
import { headerPosition, importFacts, reportLayerStatement, translateImport } from "./imports.js";
import { readKeyframes } from "./keyframes.js";
import type { MigrationModel, Reading, Statement } from "./model.js";
import { sourceTranslator } from "./sources.js";
import { readOpening, removeStatement } from "./statements.js";
import { type ManualStepKind, manualStep } from "./steps.js";
import { translateTheme } from "./theme-place.js";
import { readUtility } from "./utility.js";
import { translateCustomVariant } from "./variants.js";

/** At-rules with no Rainbow Index equivalent, the step each reports, and whether it is carried through. */
const NO_COUNTERPART: ReadonlyMap<
	string,
	{ readonly step: ManualStepKind; readonly carried?: true }
> = new Map([
	["plugin", { step: "at-rule/plugin" }],
	["config", { step: "at-rule/config" }],
	["reference", { step: "at-rule/reference" }],
	["variant", { step: "at-rule/variant", carried: true }],
]);

/** Report an at-rule of {@link NO_COUNTERPART}, and take it out unless it is carried. */
function reportNoCounterpart(reading: Reading, statement: Statement): void {
	const { name, prelude } = statement.rule;
	const row = NO_COUNTERPART.get(name);
	if (row === undefined) return;
	if (row.carried !== true) removeStatement(reading, statement);
	reading.steps.push(manualStep(row.step, trimCSSWhitespace(`@${name} ${prelude}`)));
}

/**
 * The step for each at-rule name, made for one run: a step that keeps state
 * across the statements it reads keeps it for that run alone. A name with none
 * is carried through as written. Looked up as written, as Tailwind reads an
 * at-rule's name.
 */
const translators = (): ReadonlyMap<string, (reading: Reading, statement: Statement) => void> =>
	new Map([
		["import", translateImport],
		["layer", reportLayerStatement],
		["theme", translateTheme],
		["keyframes", readKeyframes],
		["custom-variant", translateCustomVariant],
		["source", sourceTranslator()],
		["utility", readUtility],
		...[...NO_COUNTERPART.keys()].map((name) => [name, reportNoCounterpart] as const),
	]);

/**
 * Read every statement of `input`, in source order, each by its step. `entry`
 * is the entry's path from the project root, which `@source` is rebased by.
 */
export function readTailwindEntry(input: string, entry: string | undefined): MigrationModel {
	const rules = scanAtRules(input);
	const { lead, statements, firstImport } = readOpening(input, rules);
	const reading: Reading = {
		input,
		lead,
		firstImport,
		header: headerPosition(
			statements.find(({ rule }) => rule === firstImport),
			lead.end,
		),
		...importFacts(rules),
		base: entry === undefined ? null : parentPath(entry),
		theme: { directives: new Map(), utilities: new Map(), root: new Map(), modifiers: [] },
		steps: [],
		splices: [],
		handedBack: [],
		variants: [],
		imports: [],
		tailwindFiles: new Set(),
		dark: null,
		utilities: [],
		keyframes: new Map(),
		topLevelKeyframes: [],
		themeBlocks: [],
	};
	const translate = translators();
	for (const statement of statements) translate.get(statement.rule.name)?.(reading, statement);
	return reading;
}
