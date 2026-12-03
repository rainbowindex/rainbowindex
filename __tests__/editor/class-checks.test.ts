/**
 * The class answers a session hands out about a source file
 * (editor/class-checks.ts through editor/session.ts): `classProblems`, the
 * classes an author wrote that compile to nothing and the project's own CSS
 * does not style, and `classConflicts`, the classes a later class of the same
 * list overrides. The shared rows (helpers/class-check-cases.ts) are held here to a
 * session, and to both hosts in host-parity.test.ts; here besides, what each
 * answer is at the edges only a session shows: its fix, a rule under an
 * at-rule, what an author did not write, the helpers it is told to read.
 */

import { describe, expect, test } from "vitest";
import { createEditorSession } from "../../src/editor/session.js";
import { memoryTree } from "../helpers/memory-tree.js";
import { ACTIVATE } from "../helpers/test-project.js";
import { CLASS_CHECK_CASES, type Flagged } from "../helpers/class-check-cases.js";

const THEME = `${ACTIVATE}.card { border: 0; }\n@media (width > 1px) { .panel { margin: 0; } }\n`;

const session = createEditorSession({ css: THEME });

/** A `.tsx` file whose one element carries `classes`. */
const markup = (classes: string) => `export const V = () => <div className="${classes}" />;`;

describe("the shared rows", () => {
	test.each(CLASS_CHECK_CASES)("$name", ({ entry, files = {}, classes, ignore, ...said }) => {
		const tree = memoryTree(
			Object.fromEntries(Object.entries(files).map(([path, text]) => [`/p/${path}`, text])),
			{ root: "/p" },
		);
		const row = createEditorSession({
			css: `${ACTIVATE}${entry ?? ""}`,
			cssPath: "/p/index.css",
			resolveImport: tree.resolve,
		});
		const source = markup(classes);
		const options = ignore === undefined ? {} : { ignore };
		const flagged = (found: { candidate: { start: number; end: number }; message: string }) =>
			[source.slice(found.candidate.start, found.candidate.end), found.message] as Flagged;
		expect(row.classProblems(source, "/p/view.tsx", options).map(flagged)).toEqual(said.problems);
		expect(row.classConflicts(source, "/p/view.tsx", options).map(flagged)).toEqual(said.conflicts);
	});
});

/** Each problem as `written: message`, and its fix applied, where it has one. */
function problems(source: string, ignore?: readonly string[]) {
	return session.classProblems(source, "view.tsx", ignore ? { ignore } : {}).map((problem) => ({
		written: source.slice(problem.candidate.start, problem.candidate.end),
		reason: problem.reason,
		offender: problem.offender,
		fixed:
			problem.fix === null
				? null
				: source.slice(0, problem.fix.span[0]) +
					problem.fix.text +
					source.slice(problem.fix.span[1]),
	}));
}

describe("EditorSession.classProblems", () => {
	test.each([
		["a known utility", "flex p-4", []],
		["a class the entry styles", "card p-4", []],
		["a class a rule under an at-rule styles", "panel", []],
		[
			"an unknown utility, fixed in place",
			"felx",
			[{ written: "felx", reason: "unknown-utility", offender: "felx", fixed: markup("flex") }],
		],
		[
			"an unknown utility behind a variant: the fix keeps the variant",
			"hover:felx",
			[
				{
					written: "hover:felx",
					reason: "unknown-utility",
					offender: "felx",
					fixed: markup("hover:flex"),
				},
			],
		],
		[
			"an unknown variant",
			"huver:p-2",
			[
				{
					written: "huver:p-2",
					reason: "unknown-variant",
					offender: "huver",
					fixed: markup("hover:p-2"),
				},
			],
		],
		[
			"a variant on a class the entry styles: a variant cannot apply to it",
			"md:card",
			[{ written: "md:card", reason: "unknown-utility", offender: "card", fixed: null }],
		],
		[
			"an offender written twice in the class gets no fix",
			"data-[felx]:felx",
			[
				{
					written: "data-[felx]:felx",
					reason: "unknown-utility",
					offender: "felx",
					fixed: null,
				},
			],
		],
		// The build reports the group (RI-1413): no class in it is read, so none is unknown.
		["a brace group's words", "hover:{felx}", []],
	] as const)("%s", (_name, classes, expected) => {
		expect(problems(markup(classes))).toEqual(expected);
	});

	test("names the suggestion its sentence and its fix use", () => {
		// The sentences are the shared rows'; the nearest name is a field of its own.
		const [problem] = session.classProblems(markup("felx"), "view.tsx");
		expect(problem.suggestion).toBe("flex");
		expect(problem.message).toContain(`Use "${problem.suggestion}"`);
	});

	test("leaves alone what `ignore` names, as written or as the fragment it would report", () => {
		const classes = "legacy-grid hover:legacy-grid felx";
		expect(problems(markup(classes), ["legacy-*"])).toEqual([
			{
				written: "felx",
				reason: "unknown-utility",
				offender: "felx",
				fixed: markup("legacy-grid hover:legacy-grid flex"),
			},
		]);
	});

	test("checks only what an author wrote: not prose, not a bare identifier", () => {
		const source = `// felx is a typo\nconst mode = felx;\n${markup("p-4")}`;
		expect(problems(source)).toEqual([]);
	});

	test("forgets the classes an imported stylesheet styles with the analysis", () => {
		const tree = memoryTree({ "/p/parts.css": ".legend { color: red; }" }, { root: "/p" });
		const imported = createEditorSession({
			css: `${ACTIVATE}@import "./parts.css";\n`,
			cssPath: "/p/index.css",
			resolveImport: tree.resolve,
		});
		expect(imported.classProblems(markup("legend"), "view.tsx")).toEqual([]);
		tree.write("/p/parts.css", ".other { color: red; }");
		imported.invalidate();
		expect(imported.classProblems(markup("legend"), "view.tsx")).toHaveLength(1);
	});
});

/** Each conflict as `dropped < winners`. */
function conflicts(source: string, options: { ignore?: string[]; helpers?: string[] } = {}) {
	return session
		.classConflicts(source, "view.tsx", options)
		.map(
			({ candidate, overriddenBy }) =>
				`${candidate.value} < ${overriddenBy.map((winner) => winner.value).join(" ")}`,
		);
}

describe("EditorSession.classConflicts", () => {
	test.each([
		["no conflict", markup("px-2 py-4"), []],
		["separate arguments are not one list", `ri("px-2", "px-4");`, []],
		["two branches are two lists", `<div className={on ? "px-2" : "px-4"} />;`, []],
		["one literal in a helper is one list", `ri("px-2 px-4");`, ["px-2 < px-4"]],
		["a join-only helper's list is checked too", `clsx("px-2 px-4");`, ["px-2 < px-4"]],
		["two attributes are two lists", `<><i className="p-2" /><b className="p-4" /></>;`, []],
	] as const)("%s", (_name, source, expected) => {
		expect(conflicts(source)).toEqual(expected);
	});

	test("leaves out a conflict whose class `ignore` names", () => {
		// That the lists are split before what it names is left out is a shared row.
		expect(conflicts(markup("px-2 px-4"), { ignore: ["px-2"] })).toEqual([]);
	});

	test("looks only in the helpers named, beside every class attribute, when told to", () => {
		const source = `${markup("px-2 px-4")}\nclsx("m-1 m-2");\nri("p-1 p-2");\nsafelist("gap-1 gap-2");`;
		expect(conflicts(source)).toEqual(["px-2 < px-4", "m-1 < m-2", "p-1 < p-2", "gap-1 < gap-2"]);
		expect(conflicts(source, { helpers: ["ri"] })).toEqual(["px-2 < px-4", "p-1 < p-2"]);
	});
});
