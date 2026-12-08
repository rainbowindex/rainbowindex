/**
 * The lint rules, in the shape both Oxlint and ESLint read: two over the editor
 * API, and `prefer-ri`, which reads one import statement and needs no theme.
 *
 * Neither theme rule walks the AST for class positions, and that is deliberate. The
 * scanner already decides what a class position is — a `class`/`className`
 * attribute, an argument to a class helper, a `cva`/`tv` config, a safelist —
 * and a rule that re-derived that from the AST would drift from the compiler
 * it is supposed to be describing. So both rules run once per file over the
 * source text and print what the project's editor session answers about it —
 * `classProblems` and `classConflicts` (editor/class-checks.ts), the scanner's
 * own candidates with their exact spans. A class the build compiles and a class
 * the linter checks are then the same set by construction, and the answer the
 * rules print is the one an editor host is handed, words and fix included.
 *
 * The rule objects use only the slice of the linter API the two hosts share:
 * `create(context)`, `context.report({ message, node, loc })`, and a visitor
 * keyed by node type. ESLint suggestions are attached where the host supports
 * them, and ignored where it does not.
 */

import type { ClassCheckOptions, ClassProblem } from "../../editor/class-checks.js";
import type { ClassCandidate } from "../../scanner/sinks.js";
import { isSourceFile } from "../../scanner/source-files.js";
import {
	type OptionFields,
	optionSchema,
	projectRoot,
	readIntegrationOptions,
} from "../options.js";
import type { EditorSession } from "../../editor/session.js";
import { getProjectTheme, type ThemeSourceOptions } from "./theme.js";

// ---------------------------------------------------------------------------
// The slice of the linter API these rules use
// ---------------------------------------------------------------------------

export interface LintPosition {
	line: number;
	column: number;
}

export interface LintLoc {
	start: LintPosition;
	end: LintPosition;
}

export interface LintFix {
	range: [number, number];
	text: string;
}

export interface LintFixer {
	replaceTextRange(range: [number, number], text: string): LintFix;
}

export interface LintSuggestion {
	desc: string;
	fix(fixer: LintFixer): LintFix;
}

export interface LintReport {
	message: string;
	node?: unknown;
	loc?: LintLoc;
	suggest?: LintSuggestion[];
}

export interface LintSourceCode {
	getText(): string;
	getLocFromIndex(index: number): LintPosition;
}

export interface LintContext {
	report(report: LintReport): void;
	sourceCode: LintSourceCode;
	filename: string;
	options?: readonly unknown[];
	cwd?: string;
}

/** Node type → handler. A rule with nothing to do returns an empty one. */
export type LintVisitor = Partial<Record<string, (node: unknown) => void>>;

export interface LintRule {
	meta: {
		type: "problem" | "suggestion";
		docs: { description: string };
		hasSuggestions?: boolean;
		schema?: readonly unknown[];
	};
	create(context: LintContext): LintVisitor;
}

// ---------------------------------------------------------------------------
// Shared plumbing
// ---------------------------------------------------------------------------

/**
 * The path handed to the scanner, which picks its extractor from the
 * extension: `.html` reads markup, `.vue`/`.svelte`/`.astro` read both halves,
 * everything else reads JS with JSX.
 *
 * A linter does not always have a real path. ESLint's RuleTester reports
 * `<input>`, `--stdin` reports `<text>`, and an editor's unsaved buffer can
 * report anything. An unrecognized extension would silently extract nothing,
 * which is the worst failure a lint rule can have — clean output, no coverage.
 * So an unrecognized name is linted as `.tsx`: the superset grammar, and what
 * a JS linter is looking at whenever it does not say otherwise.
 */
function scanPathFor({ filename }: LintContext): string {
	return isSourceFile(filename) ? filename : `${filename}.tsx`;
}

/** What a rule reads out of its own option object: where the theme is, and what the session's checks leave alone. */
interface ThemeRuleOptions extends ThemeSourceOptions, ClassCheckOptions {}

/**
 * The rule's option object, read against {@link THEME_OPTION_FIELDS} — the table
 * the schema is made from, so the two cannot name different options. ESLint checks
 * a rule's options against its schema before `create` runs; Oxlint hands them over
 * as written. So the option is read key by key (integrations/options.ts), and a key
 * the schema does not name, or a value of another type, is RI-0002 naming it —
 * what a host shows when a rule's `create` throws. The project is the folder
 * `cwd` names, or the linter's own.
 */
function optionsOf(context: LintContext): ThemeRuleOptions & { readonly cwd: string } {
	const options = readIntegrationOptions<ThemeRuleOptions>(
		context.options?.[0],
		THEME_OPTION_FIELDS,
		"rainbowindex rule option",
	);
	return { ...options, cwd: projectRoot(options.cwd, context.cwd) };
}

function locOf(sourceCode: LintSourceCode, candidate: ClassCandidate): LintLoc {
	return {
		start: sourceCode.getLocFromIndex(candidate.start),
		end: sourceCode.getLocFromIndex(candidate.end),
	};
}

/** The shared `{ css, cwd, ignore }` option, field by field: what {@link THEME_OPTION_SCHEMA} and {@link optionsOf} are both made from. */
const THEME_OPTION_FIELDS: OptionFields<ThemeRuleOptions> = {
	css: "string",
	cwd: "project folder",
	ignore: "string[]",
};

/** The `schema` both hosts read for the shared option. */
const THEME_OPTION_SCHEMA = optionSchema(THEME_OPTION_FIELDS);

/** What a theme rule reads of one file, once the project it lints against is known. */
interface ThemeRuleFile {
	readonly context: LintContext;
	readonly sourceCode: LintSourceCode;
	/** The file's text, as the linter holds it. */
	readonly text: string;
	/** The path the scanner reads it as ({@link scanPathFor}). */
	readonly path: string;
	/** The project's editor session. */
	readonly session: EditorSession;
	/** What the session's checks leave alone: the option's `ignore`. */
	readonly checks: ClassCheckOptions;
}

/**
 * A rule over the project's theme: the prologue both theme rules share — the
 * option and the project, or nothing to do with no project to read — and one
 * `Program` visit over the file. The rule says only which of the session's answers
 * it prints, and whether it offers suggestions.
 */
function themeRule(
	meta: Pick<LintRule["meta"], "docs" | "hasSuggestions">,
	visit: (file: ThemeRuleFile, node: unknown) => void,
): LintRule {
	return {
		meta: { type: "problem", ...meta, schema: THEME_OPTION_SCHEMA },
		create(context) {
			const { sourceCode } = context;
			const checks = optionsOf(context);
			const session = getProjectTheme(checks);
			if (session === null) return {};
			return {
				Program(node: unknown): void {
					const text = sourceCode.getText();
					visit({ context, sourceCode, text, path: scanPathFor(context), session, checks }, node);
				},
			};
		},
	};
}

// ---------------------------------------------------------------------------
// no-unknown-class
// ---------------------------------------------------------------------------

/** The one suggestion a problem offers: its rename, when it has one the source can take. */
function suggestionsFor({ fix, offender }: ClassProblem): LintSuggestion[] | undefined {
	if (fix === null) return undefined;
	const replace = (fixer: LintFixer) =>
		fixer.replaceTextRange([fix.span[0], fix.span[1]], fix.text);
	return [{ desc: `Replace "${offender}" with "${fix.text}"`, fix: replace }];
}

export const noUnknownClassRule: LintRule = themeRule(
	{
		docs: {
			description:
				"Every class in a class position must compile against the project theme, or be styled by the project's own CSS.",
		},
		hasSuggestions: true,
	},
	({ context, sourceCode, text, path, session, checks }, node) => {
		for (const problem of session.classProblems(text, path, checks)) {
			context.report({
				message: problem.message,
				node,
				loc: locOf(sourceCode, problem.candidate),
				suggest: suggestionsFor(problem),
			});
		}
	},
);

// ---------------------------------------------------------------------------
// no-conflicting-classes
// ---------------------------------------------------------------------------

export const noConflictingClassesRule: LintRule = themeRule(
	{ docs: { description: "One class string must not contain classes that override each other." } },
	({ context, sourceCode, text, path, session, checks }, node) => {
		for (const conflict of session.classConflicts(text, path, checks)) {
			context.report({
				message: conflict.message,
				node,
				loc: locOf(sourceCode, conflict.candidate),
			});
		}
	},
);

// ---------------------------------------------------------------------------
// prefer-ri
// ---------------------------------------------------------------------------

/**
 * Packages `ri()` replaces, and the job each one does. A project that keeps
 * one of them merges classes with a table of Tailwind utilities, so it
 * resolves conflicts against the wrong utility set: every RI-only utility is
 * unknown to it, and a theme change never reaches it.
 */
const REPLACED_PACKAGES: ReadonlyMap<string, string> = new Map([
	["clsx", "composes conditional classes"],
	["classnames", "composes conditional classes"],
	["tailwind-merge", "resolves class conflicts"],
]);

/** The bare package name of an import specifier, without any subpath. */
function packageName(specifier: string): string {
	return specifier.startsWith("@")
		? specifier.split("/").slice(0, 2).join("/")
		: (specifier.split("/")[0] ?? "");
}

/** What an `ImportDeclaration` node imports from, as both hosts' trees spell it. */
function importedFrom(node: unknown): string | null {
	if (typeof node !== "object" || node === null || !("source" in node)) return null;
	const { source } = node;
	if (typeof source !== "object" || source === null || !("value" in source)) return null;
	return typeof source.value === "string" ? source.value : null;
}

export const preferRiRule: LintRule = {
	meta: {
		type: "suggestion",
		docs: { description: "Merge class names with ri() from rainbowindex." },
		schema: [],
	},
	create(context) {
		return {
			ImportDeclaration(node: unknown): void {
				const specifier = importedFrom(node);
				if (specifier === null) return;
				const name = packageName(specifier);
				const job = REPLACED_PACKAGES.get(name);
				if (job === undefined) return;
				context.report({
					message: `Import { ri } from "rainbowindex" instead of "${name}". ri() ${job}, and it reads the same theme the compiler emits.`,
					node,
				});
			},
		};
	},
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

/** The rules both entry points expose, under the names both hosts use. */
export const rules: Readonly<Record<string, LintRule>> = Object.freeze({
	"prefer-ri": preferRiRule,
	"no-unknown-class": noUnknownClassRule,
	"no-conflicting-classes": noConflictingClassesRule,
});
