/**
 * The `@apply`-like statements of a stylesheet (directives/apply-statement.ts) —
 * `@apply` and its alias `@a` — as the one statement reader every surface
 * shares finds them, and `expandGroupsInStylesheet`, which expands each one's
 * parenthesised variant groups in place and copies everything around the
 * statements as written.
 */

import { describe, expect, test } from "vitest";
import { hasApplyLikeDirective } from "../../src/directives/activation.js";
import {
	applyLikeStatements,
	expandGroupsInStylesheet,
} from "../../src/directives/apply-statement.js";
import { hearing } from "../helpers/kit/diagnostics.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";

/** Expanding the groups in `css`, and what that reported. */
const expansion = (css: string) => hearing((report) => expandGroupsInStylesheet(css, report));

describe("expandGroupsInStylesheet", () => {
	test.each([
		[
			"a group inside @apply",
			`[data-slot="content-wrapper"] {\n\t@apply hover:(flex-1 z-10 p-4);\n}`,
			`[data-slot="content-wrapper"] {\n\t@apply hover:flex-1 hover:z-10 hover:p-4;\n}`,
		],
		[
			"a group inside the @a alias",
			".foo { @a hover:(px-2 leading-none); }",
			".foo { @a hover:px-2 hover:leading-none; }",
		],
		[
			"groups across several rules",
			".a { @apply focus:(outline-2 outline-blue-500); }\n.b { @a disabled:(opacity-50 cursor-not-allowed); }",
			".a { @apply focus:outline-2 focus:outline-blue-500; }\n.b { @a disabled:opacity-50 disabled:cursor-not-allowed; }",
		],
		[
			"chained variants",
			".foo { @apply sm:hover:(bg-gray-700 text-white); }",
			".foo { @apply sm:hover:bg-gray-700 sm:hover:text-white; }",
		],
		[
			"one statement among plain rules, whose braces are left alone",
			".foo:hover { color: red; } .bar { @apply hover:(flex-1); } .baz { color: blue; }",
			".foo:hover { color: red; } .bar { @apply hover:flex-1; } .baz { color: blue; }",
		],
	])("expands %s", (_case, css, expected) => {
		expect(expansion(css)).toMatchObject({ value: expected, codes: [] });
	});

	test.each([
		["an @apply with no group", ".foo { @apply flex items-center p-4; }"],
		[
			"a stylesheet with no @apply",
			".foo { color: red; padding: 4px; }\n.bar:hover { background: blue; }",
		],
		["a stylesheet with no @ at all", ".foo { color: red; }"],
		["a stylesheet with no brace at all", "/* nothing here */"],
	])("returns %s as written", (_case, css) => {
		expect(expansion(css)).toMatchObject({ value: css, codes: [] });
	});
});

const bodyOf = ({ body }: { body: string }): string => body;

describe("an @apply statement", () => {
	test.each([
		String.raw`before:content-[\2014]`,
		String.raw`[&_.\32xl]:flex p-4`,
		String.raw`[&_.\31 23]:flex`,
		String.raw`w-1\/2`,
	])("keeps an escape whole: %s", (body) => {
		expect(applyLikeStatements(`.a { @apply ${body}; }`).map(bodyOf)).toEqual([body]);
	});

	// The CLI turns a yes into RI-1009, so a comment mentioning `@apply` or a
	// `content: "@a"` is no statement.
	test.each([
		["a comment", "/* @apply p-4 */ .x { color: red; }"],
		["a string", '.x { content: "@a"; }'],
	])("is not one in %s", (_where, css) => {
		expect(hasApplyLikeDirective(css)).toBe(false);
		expect(applyLikeStatements(css)).toEqual([]);
		expect(expansion(css)).toMatchObject({ value: css, codes: [] });
	});

	test("is one where an at-rule is, and only under its own name", () => {
		expect(hasApplyLikeDirective(".x { @apply p-4; }")).toBe(true);
		expect(hasApplyLikeDirective(".x { @a p-4 }")).toBe(true);
		// PostCSS ends an at-word at these characters, so `@apply!p-4` is an
		// at-rule named `apply!p-4`, not an `@apply`.
		expect(hasApplyLikeDirective(".x { @apply!p-4; }")).toBe(false);
	});

	test("ends a semicolon-less body at a brace", async () => {
		// `&:hover {` ends the statement exactly where CSS ends an at-rule's prelude.
		const compiled = await compileStylesheet(
			entry("@utility card { @apply p-4\n\t&:hover { color: red; } }\n"),
			["card"],
		);
		expect(compiled.codes).toEqual([]);
		expect(applyLikeStatements("@apply p-4\n\t&:hover { color: red; }").map(bodyOf)).toEqual([
			"p-4\n\t&:hover",
		]);
		// So does a brace after a variant's colon, which is no group.
		expect(
			applyLikeStatements("@apply sm:hover:{px-2 py-1} underline; color: red").map(bodyOf),
		).toEqual(["sm:hover:"]);
	});

	test("is spliced in place by the stylesheet expansion, and nothing between statements is", () => {
		// A group inside a comment or a string is text; only the statements the
		// grammar reads are rewritten, and everything between them is copied as
		// written.
		const css =
			'/* @apply hover:(a b) */\n.x { content: "@apply hover:(a b)"; @apply hover:(px-2 py-1) /* keep */; }';
		expect(expansion(css)).toMatchObject({
			value:
				'/* @apply hover:(a b) */\n.x { content: "@apply hover:(a b)"; @apply hover:px-2 hover:py-1 /* keep */; }',
			codes: [],
		});
		const [statement] = applyLikeStatements(".x { @apply p-4 ; }");
		expect(statement.body).toBe("p-4");
		expect(".x { @apply p-4 ; }".slice(statement.start, statement.end)).toBe("p-4");
	});
});

describe("an @apply in a directive's body", () => {
	// A directive's body is read as directive text, where `//` opens a note
	// anywhere (css/lexer.ts DIRECTIVE_TEXT): the parser reads it so, and so do
	// the `@apply` grammar and activation, through one walk (directives/at-rules.ts).
	const noted = "@color {\n  brand: oklch(0.6 0.1 200) // pairs with @apply bg-brand\n}\n";

	test("is no statement inside a `//` note", () => {
		expect(applyLikeStatements(noted)).toEqual([]);
		expect(hasApplyLikeDirective(noted)).toBe(false);
	});

	test("is still one in a `@utility` body, its own note left out", () => {
		const css = "@utility card {\n  @apply p-4 // the padding\n;\n}\n";
		expect(applyLikeStatements(css).map(({ body }) => body)).toEqual(["p-4"]);
		expect(hasApplyLikeDirective(css)).toBe(true);
	});

	test("is still one in a plain rule, read by the stylesheet's rules", () => {
		const css = ".a { color: red; } // @apply p-2\n.b { @apply p-4; }\n";
		expect(applyLikeStatements(css).map(({ body }) => body)).toEqual(["p-4"]);
	});
});
