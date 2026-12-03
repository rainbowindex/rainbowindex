/**
 * The one table of what the class checks answer about one class list: each row
 * a project (its entry after the activation line, the files beside it), the
 * list an author wrote, the names the project ignores, and what the session's
 * `classProblems` and `classConflicts` say — the sentences included, here once.
 *
 * editor/class-checks.test.ts holds a session to every row;
 * editor/host-parity.test.ts runs every row through both hosts, the lint rules
 * and the editor entry, and holds each to the row; and
 * integrations/lint-rules.test.ts runs every row through ESLint's RuleTester,
 * which also checks where each report lands. A new edge is a row, and so
 * checked on every host.
 */

/** What a check flags: the class as written, and what every host says about it. */
export type Flagged = readonly [written: string, message: string];

export interface ClassCheckCase {
	readonly name: string;
	/** The entry's text after the activation line. */
	readonly entry?: string;
	/** The project's files beside the entry, by path from its folder. */
	readonly files?: Readonly<Record<string, string>>;
	/** One class list, as an author writes it in markup. */
	readonly classes: string;
	/** The lint rules' `ignore` option, which an editor host applies to the same names. */
	readonly ignore?: readonly string[];
	/** What `classProblems` flags, in order. */
	readonly problems: readonly Flagged[];
	/** What `classConflicts` flags, in order. */
	readonly conflicts: readonly Flagged[];
}

/** What a conflict says, of the class that has no effect and the one that overrides it. */
export const overridden = (dropped: string, by: string): Flagged => [
	dropped,
	`"${dropped}" is overridden by "${by}" in the same class string, so it has no effect.`,
];

export const CLASS_CHECK_CASES: readonly ClassCheckCase[] = [
	{
		name: "a utility the theme lacks",
		classes: "felx p-2",
		problems: [["felx", 'Unknown utility "felx". "felx" compiles to nothing. Use "flex".']],
		conflicts: [],
	},
	{
		name: "a variant the theme lacks",
		classes: "huver:p-2",
		problems: [
			["huver:p-2", 'Unknown variant "huver". "huver:p-2" compiles to nothing. Use "hover".'],
		],
		conflicts: [],
	},
	{
		name: "a class the entry styles",
		entry: ".card { border: 1px solid; }\n",
		classes: "card p-2",
		problems: [],
		conflicts: [],
	},
	{
		name: "a class an imported stylesheet styles",
		entry: '@import "./parts.css";\n',
		files: { "parts.css": ".legend { font-size: 12px; }\n" },
		classes: "legend p-2",
		problems: [],
		conflicts: [],
	},
	{
		name: "a variant on a class the entry styles: a variant cannot apply to it",
		entry: ".card { border: 0; }\n",
		classes: "md:card",
		problems: [
			[
				"md:card",
				'Unknown utility "card". "md:card" compiles to nothing. Correct the name, or declare it in a directive.',
			],
		],
		conflicts: [],
	},
	{
		name: "an ignored name",
		classes: "legacy-grid p-2",
		ignore: ["legacy-*"],
		problems: [],
		conflicts: [],
	},
	{
		name: "an ignored fragment",
		classes: "hover:legacy-grid",
		ignore: ["legacy-*"],
		problems: [],
		conflicts: [],
	},
	{
		name: "an ignored pattern, matched whole",
		classes: "is-legacy-grid",
		ignore: ["legacy-*"],
		problems: [
			[
				"is-legacy-grid",
				'Unknown utility "is-legacy-grid". "is-legacy-grid" compiles to nothing. Correct the name, or declare it in a directive.',
			],
		],
		conflicts: [],
	},
	{
		name: "a conflict",
		classes: "px-2 px-4",
		problems: [],
		conflicts: [overridden("px-2", "px-4")],
	},
	{
		name: "a shorthand after both axes",
		classes: "px-2 py-1 p-4",
		problems: [],
		conflicts: [overridden("px-2", "p-4"), overridden("py-1", "p-4")],
	},
	{
		name: "a conflict across a class the project ignores",
		classes: "px-2 legacy-x px-4",
		ignore: ["legacy-*"],
		problems: [],
		conflicts: [overridden("px-2", "px-4")],
	},
	{
		name: "a conflict across a brace group",
		classes: "px-2 hover:{underline} px-4",
		problems: [],
		conflicts: [overridden("px-2", "px-4")],
	},
	// The build reports the group (RI-1413): no word in it is read as a class.
	{
		name: "a brace group's words, which are no classes",
		classes: "hover:{felx px-2 px-4}",
		problems: [],
		conflicts: [],
	},
];

/** The row named `name`: a suite that also checks what only it can (a location, a fix) reads the sentence there. */
export function classCheckCase(name: string): ClassCheckCase {
	const found = CLASS_CHECK_CASES.find((row) => row.name === name);
	if (found === undefined) throw new Error(`No class-check case is named "${name}".`);
	return found;
}
