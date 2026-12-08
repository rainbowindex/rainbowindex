// @ts-check

/**
 * Regenerates `src/vocabulary/root-names.generated.ts` — every root the registration rows
 * register (`src/utilities/roots/`), which is the list the parser, the dispatch
 * and `ri()` find a class's root in (`src/vocabulary/roots.ts`), and what the
 * rows say each root takes: a sign, a modifier with no value, a modifier of
 * its own past a value, a `color` hint.
 *
 * The rows are where a root is named: each binds it to its readings, its value
 * space and those facts. The vocabulary ships to the browser with `ri()` and
 * imports nothing of the utility layer, so it cannot read them; it reads this
 * file, which they decide. A root added to a row is a root of the vocabulary
 * once this runs, and `__tests__/core/generated.test.ts` fails until it has.
 */

// What this reads of the engine: the registration rows, and two lists no row states.
import { MASK_STOP_ROOT_NAMES } from "../src/utilities/effects/masks.js";
import { ROOT_GROUPS, wholeNamesOf } from "../src/utilities/roots/index.js";
import { BORDER_DIR_PROPS } from "../src/utilities/sides.js";
import { STATIC_CLASS_NAMES } from "../src/utilities/statics.js";
import { command, moduleDoc } from "./lib/generated.mjs";
import { constList } from "./lib/layout.mjs";

/** @typedef {(typeof ROOT_GROUPS)[number]} RootRow */

/**
 * What the module lists, in the order it lists them: each constant, its doc
 * comment, and the roots it holds — read off the rows, or, for a fact no row
 * states, off the engine module that lists them. A fact added here is one row
 * of this table.
 *
 * @type {readonly { name: string; doc: string; roots: (rows: readonly RootRow[]) => readonly string[] }[]}
 */
const FACTS = [
	{
		name: "ROOT_NAMES",
		doc: "/** Every root a functional class can be built on, in row order. */",
		roots: (rows) => rows.flatMap((row) => row.roots),
	},
	{
		name: "NEGATIVE_ROOT_NAMES",
		doc: "/** The roots a leading `-` negates (`RootFacts.negates`). */",
		roots: (rows) => rootsWhere(rows, (row) => row.negates),
	},
	{
		name: "BARE_MODIFIER_ROOT_NAMES",
		doc: "/** The roots `<root>/<modifier>` is a class of (`RootFacts.bareModifier`). */",
		roots: (rows) => rootsWhere(rows, (row) => row.bareModifier),
	},
	{
		name: "VALUE_MODIFIER_ROOT_NAMES",
		doc: "/** The roots that read a modifier past a value as their own (`RootFacts.valueModifier`). */",
		roots: (rows) => rootsWhere(rows, (row) => row.valueModifier),
	},
	{
		name: "COLOR_ROOT_NAMES",
		doc: "/** The roots that read a colour, which a `color` hint asks for (`RootGroup.readsColor`). */",
		roots: (rows) => rootsWhere(rows, (row) => row.readsColor),
	},
	{
		name: "BORDER_SIDE_ROOT_NAMES",
		doc: "/** The border's side roots, whose values `ri()` reads as a width or a colour (utilities/sides.ts). */",
		roots: () => Object.keys(BORDER_DIR_PROPS),
	},
	{
		name: "MASK_STOP_ROOT_NAMES",
		doc: "/** The mask stop roots, whose values `ri()` reads as a position or a colour (utilities/effects/masks.ts). */",
		roots: () => MASK_STOP_ROOT_NAMES,
	},
];

/**
 * The roots of the rows `holds` is true of, in row order.
 *
 * @param {readonly RootRow[]} rows
 * @param {(row: RootRow) => boolean | undefined} holds
 */
function rootsWhere(rows, holds) {
	return rows.filter(holds).flatMap((row) => row.roots);
}

/**
 * The module: every root, in row order, and the roots each fact holds for.
 *
 * @param {readonly RootRow[]} rows
 * @returns {string}
 */
function renderRootNames(rows) {
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"What the registration rows (utilities/roots/) say of each root, as",
				"vocabulary/roots.ts reads it: every root, and the roots each fact holds for.",
			],
			why: "a root and what it takes are stated on its registration row, and this follows.",
		}),
		"",
		...FACTS.flatMap(({ name, doc, roots }) => [
			...constList({ name, doc, names: roots(rows) }),
			"",
		]),
	].join("\n");
}

/**
 * The names the parser reads whole, in the order a reader iterates them: the
 * families' statics, then every row's whole names of both kinds (`whole`, the
 * names a resolver answers; `wholeByRoot`, the keywords a root claims), each
 * once. The parser cannot import the families to learn them, which would load
 * every generator for the one cut every surface shares.
 *
 * @returns {string}
 */
function renderWholeNames() {
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"Every class name the parser reads whole (utilities/parser.ts), as",
				"vocabulary/whole-names.ts reads it.",
			],
			why: "a static is stated in its family's table and a whole name on its registration row, and this follows.",
		}),
		"",
		...constList({
			name: "WHOLE_CLASS_NAMES",
			doc: "/** The statics, then each row's `whole` and `wholeByRoot` names, each once. */",
			names: [
				...new Set([
					...STATIC_CLASS_NAMES,
					...wholeNamesOf("whole"),
					...wholeNamesOf("wholeByRoot"),
				]),
			],
		}),
		"",
	].join("\n");
}

/**
 * The modules, as path → source. A root registered by two rows throws: a root
 * has one row, which is the order its readings are tried in.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	const seen = new Set();
	for (const root of ROOT_GROUPS.flatMap((row) => row.roots)) {
		if (seen.has(root)) throw new Error(`"${root}" is registered by two rows.`);
		seen.add(root);
	}
	return new Map([
		["src/vocabulary/root-names.generated.ts", renderRootNames(ROOT_GROUPS)],
		["src/vocabulary/whole-names.generated.ts", renderWholeNames()],
	]);
}

await command(import.meta.url, generate);
