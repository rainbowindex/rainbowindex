/**
 * Two hosts, one question: does this class mean anything in this project, and
 * does one class here undo another? The lint rules answer it through the
 * plugin (`rainbowindex/eslint`); an editor answers it through
 * `rainbowindex/editor`, the only entry a host outside the package can reach,
 * as the extension does. Each host's own suite pins that host alone, so the
 * answers could drift apart with every suite green. This holds them together.
 *
 * The editor side computes what a host can from the published entry: an
 * editor session over the project's entry and its imports, and the two
 * answers it hands out about a source file, `classProblems` and
 * `classConflicts` (editor/class-checks.ts), with the rules' own `ignore`. The
 * lint rules print those answers; this holds them to printing exactly that,
 * and the guard below holds them to reading nothing else of the engine.
 */

import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { Linter } from "eslint";
import { afterAll, describe, expect, it } from "vitest";
import { createEditorSession } from "../../src/entries/editor.js";
import plugin from "../../src/entries/eslint.js";
import { forgetProjects } from "../../src/project/project.js";
import { createNodeImportResolver } from "../../src/entries/index.js";
import { type Hit, holdRule } from "../helpers/policy.js";
import { importsOf, publishedNames, readRepoFile } from "../helpers/repo.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";
import { CLASS_CHECK_CASES, type ClassCheckCase } from "../helpers/class-check-cases.js";

const ENTRY = "index.css";
const MARKUP = "src/view.jsx";

/** What each host flags, as `rule:class:message` strings, sorted. */
interface Answers {
	readonly lint: readonly string[];
	readonly editor: readonly string[];
}

function lintAnswers(
	root: string,
	source: string,
	ignore: readonly string[] | undefined,
): string[] {
	const options = [{ cwd: root, ...(ignore ? { ignore: [...ignore] } : {}) }];
	// A flat config's `files` globs are read from the linter's own `cwd`.
	const messages = new Linter({ cwd: root }).verify(
		source,
		[
			{
				files: ["**/*.jsx"],
				plugins: { rainbowindex: plugin as never },
				languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
				rules: {
					"rainbowindex/no-unknown-class": ["error", ...options],
					"rainbowindex/no-conflicting-classes": ["error", ...options],
				},
			},
		],
		{ filename: join(root, MARKUP) },
	);
	const lines = source.split("\n");
	const offset = (line: number, column: number) =>
		lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0) + column - 1;
	return messages
		.map((message) => {
			if (message.ruleId === null) throw new Error(`lint could not run: ${message.message}`);
			const flagged = source.slice(
				offset(message.line, message.column),
				offset(message.endLine ?? message.line, message.endColumn ?? message.column),
			);
			const rule = message.ruleId === "rainbowindex/no-unknown-class" ? "unknown" : "conflict";
			return `${rule}:${flagged}:${message.message}`;
		})
		.sort();
}

function editorAnswers(
	root: string,
	source: string,
	ignore: readonly string[] | undefined,
): string[] {
	const cssPath = join(root, ENTRY);
	const session = createEditorSession({
		css: readFileSync(cssPath, "utf8"),
		cssPath,
		resolveImport: createNodeImportResolver({ cwd: root }),
	});
	const path = join(root, MARKUP);
	const options = ignore === undefined ? {} : { ignore };
	const written = (candidate: { start: number; end: number }) =>
		source.slice(candidate.start, candidate.end);
	const unknown = session
		.classProblems(source, path, options)
		.map(({ candidate, message }) => `unknown:${written(candidate)}:${message}`);
	const conflicts = session
		.classConflicts(source, path, options)
		.map(({ candidate, message }) => `conflict:${written(candidate)}:${message}`);
	return [...unknown, ...conflicts].sort();
}

/** What a row says each host flags, in the hosts' `rule:class:message` form, sorted. */
function expectedOf({ problems, conflicts }: ClassCheckCase): string[] {
	return [
		...problems.map(([written, message]) => `unknown:${written}:${message}`),
		...conflicts.map(([written, message]) => `conflict:${written}:${message}`),
	].sort();
}

describe("the lint rules and the editor entry give one answer", () => {
	afterAll(() => forgetProjects());

	const answered: ReadonlyArray<ClassCheckCase & Answers> = CLASS_CHECK_CASES.map((c) => {
		const root = testProject({ [ENTRY]: `${ACTIVATE}${c.entry ?? ""}`, ...c.files });
		const source = `export const View = () => <div className="${c.classes}" />;\n`;
		return {
			...c,
			lint: lintAnswers(root, source, c.ignore),
			editor: editorAnswers(root, source, c.ignore),
		};
	});

	it("on every case", () => {
		const differ = answered
			.filter(({ lint, editor }) => lint.join("\n") !== editor.join("\n"))
			.map(({ name, lint, editor }) => ({
				where: name,
				text: `lint [${lint.join(", ")}], editor [${editor.join(", ")}]`,
			}));
		holdRule(differ, {}, "give both hosts the same answer");
	});

	// So a host that stops answering — or two that drift together — cannot pass.
	it.each(answered)("each host says what the table says: $name", (row) => {
		const expected = expectedOf(row);
		expect(row.lint).toEqual(expected);
		expect(row.editor).toEqual(expected);
	});
});

/**
 * The modules the lint host reads beside `rainbowindex/editor`, and why each is
 * the host's own rather than an answer about a class: what an editor host does
 * with its own file access and its own option handling, the lint host does
 * with these.
 */
const HOST_PLUMBING = [
	{
		where: "integrations/lint/theme.ts → project/project.js",
		why: "the Node host's file access: the project read from disk and kept while its files keep their stamps",
	},
	{
		where: "integrations/lint/theme.ts → memo.js",
		why: "the host's own cache: one theme per project read",
	},
	{
		where: "integrations/lint/rules.ts → integrations/options.js",
		why: "reading the rule's option object, which Oxlint hands over unchecked, as every integration reads its options",
	},
	{
		where: "integrations/lint/rules.ts → scanner/source-files.js",
		why: "which path a linter's file is read as: one the scanner has no extractor for is linted as `.tsx`",
	},
];

describe("the lint host reads the engine through the editor entry", () => {
	/** Every name `rainbowindex/editor` publishes, values and types, as the record of its surface lists them. */
	const published = publishedNames("./editor");

	it("imports only what that entry exports, beside the host's own plumbing", () => {
		const hits: Hit[] = [];
		for (const file of ["integrations/lint/rules.ts", "integrations/lint/theme.ts"]) {
			const text = readRepoFile(`src/${file}`);
			for (const { specifier, line, names } of importsOf(text, file)) {
				const target = posix.join(posix.dirname(file), specifier);
				if (target.startsWith("integrations/lint/")) continue;
				const unpublished =
					names === "*"
						? ["*"]
						: names.map(({ name }) => name).filter((name) => !published.has(name));
				if (unpublished.length === 0) continue;
				hits.push({ where: `${file} → ${target}`, text: unpublished.join(", "), line });
			}
		}
		holdRule(
			hits,
			{ allowed: HOST_PLUMBING },
			"ask the session, or export it from rainbowindex/editor",
		);
	});
});
