/**
 * A stylesheet's `@apply` statements as an editor reads them
 * (editor/apply-statements.ts): each statement's extent and list, and every
 * class it applies with the span it is written at. The classes are the ones
 * `applyClassLists` names — the build's reading — so the table pins only
 * where they are, and one corpus holds the two readings to each other.
 */

import { describe, expect, test } from "vitest";
import { applyClassLists } from "../../src/directives/apply-statement.js";
import { type AppliedClass, extractApplyStatements } from "../../src/editor/apply-statements.js";
import { DISCARD } from "../../src/report.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import { spanned } from "../helpers/kit/spans.js";

/**
 * One class of a statement in `css` as `value@written`, with its group prefix
 * as `[prefix]` and, when `groups`, the groups it stands in after `in`, each
 * whole.
 */
function asWritten(css: string, applied: AppliedClass, groups = false): string {
	const { value, groupPrefix } = applied;
	const prefix = groupPrefix ? `[${spanned(css, groupPrefix)}]` : "";
	const within =
		groups && applied.groups
			? ` in ${applied.groups.map((group) => css.slice(group.start, group.close + 1)).join(" > ")}`
			: "";
	return `${value}@${prefix}${spanned(css, applied)}${within}`;
}

/** Each class of each statement in `css`, {@link asWritten}. */
function written(css: string): string[][] {
	return extractApplyStatements(css).map(({ classes }) =>
		classes.map((applied) => asWritten(css, applied)),
	);
}

describe("extractApplyStatements", () => {
	test.each([
		["one statement", ".a { @apply p-4 m-2; }", [["p-4@p-4", "m-2@m-2"]]],
		["the `@a` alias", ".a { @a p-4; }", [["p-4@p-4"]]],
		[
			"a parenthesised group, each member where it is written",
			".a { @apply p-4 hover:(px-2 py-1); }",
			[["p-4@p-4", "hover:px-2@[hover:]px-2", "hover:py-1@[hover:]py-1"]],
		],
		[
			"a nested group, its prefix written as a chain",
			".a { @apply sm:(hover:(p-2) m-1); }",
			[["sm:hover:p-2@[sm:(hover:(]p-2", "sm:m-1@[sm:]m-1"]],
		],
		// A brace ends the statement where CSS ends an at-rule's prelude.
		[
			"a brace after a variant's colon",
			".a { @apply hover:{px-2 py-1} m-2; }",
			[["hover:@hover:"]],
		],
		[
			"a comment beside a space, dropped",
			".a { @apply p-4 /* note */ m-2; }",
			[["p-4@p-4", "m-2@m-2"]],
		],
		[
			"a comment after a comma, dropped: one class, written across it",
			".a { @apply a,/*x*/b; }",
			[["a,b@a,/*x*/b"]],
		],
		[
			"a comment wedged in a token, kept in it as PostCSS keeps it",
			".a { @apply flex/*a*/gap-2; }",
			[["flex/*a*/gap-2@flex/*a*/gap-2"]],
		],
		["a statement inside a comment is none", "/* .a { @apply p-4; } */", []],
		["a statement inside a string is none", '.a { content: "@apply p-4;"; }', []],
		["a `//` line where a statement could start is a comment", ".a {\n// @apply p-4;\n}", []],
		[
			"an unclosed string ends at its line, as CSS reads it",
			'.a { content: "x\n@apply p-4; }',
			[["p-4@p-4"]],
		],
		[
			"statements nested in at-rules and rules",
			"@media (width > 1px) { .a { @apply p-4; &:hover { @apply m-2; } } }",
			[["p-4@p-4"], ["m-2@m-2"]],
		],
		["an empty statement", ".a { @apply ; }", [[]]],
	] as const)("%s", (_name, css, expected) => {
		expect(written(css)).toEqual(expected);
	});

	test("names a statement's extent and its list's span", () => {
		const css = ".a {\n\t@apply  p-4 m-2 ;\n\t@a p-1\n}\n.b { @apply flex";
		const statements = extractApplyStatements(css);
		expect(
			statements.map(({ start, end, list }) => ({
				head: css.slice(start, start + 2),
				ends: css[end] ?? "end",
				list: spanned(css, list),
			})),
		).toEqual([
			{ head: "@a", ends: ";", list: "p-4 m-2" },
			// A statement missing its `;` stops at the `}` that closes its block…
			{ head: "@a", ends: "}", list: "p-1" },
			// …and one still being typed at the end of the text.
			{ head: "@a", ends: "end", list: "flex" },
		]);
		const [empty] = extractApplyStatements(".a { @apply; }");
		expect(empty.list[0]).toBe(empty.list[1]);
	});

	test("carries every group a member stands in, its delimiters at their offsets", () => {
		const css = ".a { @apply sm:(hover:(p-2 m-1) gap-2); }";
		const [{ classes }] = extractApplyStatements(css);
		const p2 = classes.find((c) => c.value === "sm:hover:p-2");
		expect(
			p2?.groups?.map(({ start, open, close }) => ({
				group: css.slice(start, close + 1),
				body: css.slice(open + 1, close),
			})),
		).toEqual([
			{ group: "sm:(hover:(p-2 m-1) gap-2)", body: "hover:(p-2 m-1) gap-2" },
			{ group: "hover:(p-2 m-1)", body: "p-2 m-1" },
		]);
		expect(classes.find((c) => c.value === "gap-2")).toBeUndefined();
		expect(classes.find((c) => c.value === "sm:gap-2")?.groups).toHaveLength(1);
		expect(classes.find((c) => c.value === "flex")).toBeUndefined();
	});

	/** Each class of `list` in one `@apply`, as `written` gives it, and the groups it stands in after `in`, each whole. */
	const withGroups = (list: string): string[] => {
		const css = `.a { @apply ${list}; }`;
		return extractApplyStatements(css).flatMap(({ classes }) =>
			classes.map((applied) => asWritten(css, applied, true)),
		);
	};

	// The `!` after a group is the group's, as it is in markup: every member is
	// important, each where it is written. It used to be the last member's,
	// whose span then ran over the whole group.
	test.each([
		[
			"a group",
			"hover:(p-4 p-2)!",
			["hover:p-4!@[hover:]p-4 in hover:(p-4 p-2)", "hover:p-2!@[hover:]p-2 in hover:(p-4 p-2)"],
		],
		["a group of one", "hover:(p-4)!", ["hover:p-4!@[hover:]p-4 in hover:(p-4)"]],
		[
			"a member marked inside an unmarked group",
			"hover:(p-4! p-2)",
			["hover:p-4!@[hover:]p-4! in hover:(p-4! p-2)", "hover:p-2@[hover:]p-2 in hover:(p-4! p-2)"],
		],
		[
			"a member marked inside a marked group",
			"hover:(p-4! p-2)!",
			["hover:p-4!@[hover:]p-4! in hover:(p-4! p-2)", "hover:p-2!@[hover:]p-2 in hover:(p-4! p-2)"],
		],
		// A nested group marked was read as no group: `sm:hover:{p-1` and `p-2}!`
		// were applied, two classes nobody wrote.
		[
			"a nested group marked",
			"sm:(hover:(p-1 p-2)! m-1)",
			[
				"sm:hover:p-1!@[sm:(hover:(]p-1 in sm:(hover:(p-1 p-2)! m-1) > hover:(p-1 p-2)",
				"sm:hover:p-2!@[sm:(hover:(]p-2 in sm:(hover:(p-1 p-2)! m-1) > hover:(p-1 p-2)",
				"sm:m-1@[sm:]m-1 in sm:(hover:(p-1 p-2)! m-1)",
			],
		],
		[
			"the group around a nested one marked",
			"sm:(hover:(p-1 p-2) m-1)!",
			[
				"sm:hover:p-1!@[sm:(hover:(]p-1 in sm:(hover:(p-1 p-2) m-1) > hover:(p-1 p-2)",
				"sm:hover:p-2!@[sm:(hover:(]p-2 in sm:(hover:(p-1 p-2) m-1) > hover:(p-1 p-2)",
				"sm:m-1!@[sm:]m-1 in sm:(hover:(p-1 p-2) m-1)",
			],
		],
		// The group takes one `!`. An `@apply` list is split on whitespace, so the
		// second stays on the last class, as on `p-4!!`: one unknown class,
		// written across the group's close, so its span is the group whole.
		[
			"a second `!`",
			"hover:(p-4 p-2)!!",
			["hover:p-4!@[hover:]p-4 in hover:(p-4 p-2)", "hover:p-2!!@hover:(p-4 p-2)!!"],
		],
		// A leading `!` is no syntax, before a group as before a class.
		[
			"a `!` before the group",
			"!hover:(p-4 p-2)",
			["!hover:p-4@p-4", "hover:p-2@[hover:]p-2 in hover:(p-4 p-2)"],
		],
		[
			"a `!` before the parenthesis opens no group",
			"hover:!(p-4 p-2)",
			["hover:!(p-4@hover:!(p-4", "p-2)@p-2)"],
		],
	])("a group marked important — %s: %s", (_name, list, expected) => {
		expect(withGroups(list)).toEqual(expected);
	});

	test("reports what expanding a list finds, where the build reports it", () => {
		const nested = `${"a:(".repeat(40)}p-1${")".repeat(40)}`;
		const { codes } = hearing((report) =>
			extractApplyStatements(`.a { @apply ${nested}; }`, report),
		);
		expect(codes).toEqual(["RI-1409"]);
	});

	test("applies exactly the classes the build applies, statement by statement", () => {
		const corpus = [
			".a { @apply p-4 hover:(px-2 py-1) focus:(outline-2 sm:(m-1 m-2)); }",
			".a { @apply hover:{p-2} m-2 a,/*x*/b flex/*a*/gap-2 /* x */ p-1; }",
			"@utility card { @apply p-4; } .b { @a md:(flex! gap-2); }",
			'.c { content: "@apply x"; @apply [&:hover]:(p-2) bg-[url(a.png)] -mt-4; }',
			".d { @apply p-4 } .e {\n// @apply nope;\n@apply m-1\n}",
			".f { @apply hover:(p-4 p-2)! sm:(hover:(p-1)! m-1)! !hover:(p-3) hover:{p-5}! m-2; }",
		];
		for (const css of corpus) {
			const ours = extractApplyStatements(css)
				.map(({ classes }) => classes.map(({ value }) => value))
				.filter((classes) => classes.length > 0);
			expect(ours, css).toEqual([...applyClassLists(css, DISCARD)]);
		}
	});
});
