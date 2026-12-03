import postcss from "postcss";
import { describe, expect, it } from "vitest";
import { applyClassLists, applyLikeStatements } from "../../src/directives/apply-statement.js";
import { DISCARD } from "../../src/report.js";
import { BRAND_THEME } from "../helpers/fixture-css.js";
import { withCode } from "../helpers/diagnostics.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { ACTIVATE } from "../helpers/test-project.js";
import { applyRun } from "./kit.js";

/**
 * The PostCSS plugin applies what PostCSS reads as an `@apply` rule's `params`,
 * split on whitespace. The engine's own reading of the same stylesheet — the
 * classes `compileProject` compiles for the token layer, and the RI-1005 it
 * reports — has to name exactly those classes, or one `@apply` gets two
 * answers depending on which surface built it.
 */

/** What the plugin applies: each `@apply`/`@a` rule's params, as PostCSS parsed them. */
function appliedByPostCSS(css: string): string[] {
	const classes: string[] = [];
	postcss.parse(css).walkAtRules(/^(?:apply|a)$/, (rule) => {
		classes.push(...rule.params.split(/\s+/).filter(Boolean));
	});
	return classes;
}

/** The RI-1005 messages a build reported, in a stable order. */
const unresolved = (source: Parameters<typeof withCode>[0]): string[] =>
	withCode(source, "RI-1005").sort();

const CASES: ReadonlyArray<[string, string]> = [
	["a comment beside whitespace is dropped", ".a { @apply flex /* note */ gap-2; }"],
	["an @apply inside a comment is no statement", ".a { @apply flex; }\n/* .b { @apply p-7; } */"],
	["a comment inside a bracket stays in the value", ".a { @apply bg-[/*x*/red] flex; }"],
	["a comment between two characters joins them", ".a { @apply flex/*a*/gap-2; }"],
	["a brace in a string ends nothing", ".a { @apply after:content-['{'] flex gap-2; }"],
	["a space in a string splits, as PostCSS splits it", ".a { @apply font-['Open Sans'] flex; }"],
	["comments at the edges are dropped", ".a { @apply flex /* a */ gap-2 /* b */; }"],
	["a leading comment is dropped", ".a { @apply /* lead */ flex; }"],
	["a comment after a comma is dropped", ".a { @apply grid-cols-[1fr,/*x*/2fr] flex; }"],
	["the alias reads the same way", ".a { @a flex /* x */ p-2; }"],
	["a name that runs on is another at-rule", ".a { @apply!p-4 flex; }\n.b { @a:p-7 gap-2; }"],
	["a name that runs into a no-break space is another at-rule", ".a { @apply\u00a0flex p-7; }"],
	[
		"a parenthesis PostCSS reads whole owes no bracket",
		".a { @apply x-([) flex; }\n.b { @apply p-4; }",
	],
	[
		"a parenthesis with a string in it is read through",
		".a { @apply x-(';') flex; }\n.b { @apply p-4; }",
	],
	["a closer that is not owed pays nothing", ".a { @apply x-[);] flex; }\n.b { @apply p-4; }"],
];

describe("an @apply list reads the same on every surface", () => {
	it.each(CASES)("%s", async (_name, rule) => {
		const css = `${ACTIVATE}${rule}`;
		const expected = appliedByPostCSS(css);
		expect(
			applyLikeStatements(css).flatMap(({ body }) => body.split(/\s+/).filter(Boolean)),
		).toEqual(expected);

		const project = await compileStylesheet(css);
		for (const className of expected) expect(project.classNames).toContain(className);

		expect([...applyClassLists(css, DISCARD)].flat()).toEqual(expected);

		const plugin = await applyRun(css);
		expect(unresolved(project)).toEqual(unresolved(plugin.warnings));
	});

	it("compiles no rule for an @apply in a comment", async () => {
		const css = `${ACTIVATE}.a { @apply flex; }\n/* .b { @apply p-7; } */`;
		const project = await compileStylesheet(css);
		expect(project.classNames).not.toContain("p-7");
		expect(unresolved(project)).toEqual([]);
	});

	it("reports a class joined by a comment as one unknown class", async () => {
		const css = `${ACTIVATE}.a { @apply flex/*a*/gap-2; }`;
		const project = await compileStylesheet(css);
		expect(unresolved(project)).toEqual([expect.stringContaining("flex/*a*/gap-2")]);
	});

	it("keeps the classes of a rule after a malformed one in the token layer", async () => {
		// A bracket PostCSS does not owe used to run the statement to the end of
		// the file, so the next rule's classes never reached the token layer and
		// its variable was emitted but never defined.
		const css = `${BRAND_THEME}.a { @apply x-([) flex; }\n.b { @apply text-brand-700; }`;
		const project = await compileStylesheet(css);
		expect(project.classNames).toContain("text-brand-700");
		expect(project.css).toContain("--color-brand-700");
	});

	it("expands a variant group before a skin's classes are resolved", () => {
		expect([
			...applyClassLists(".x { @a hover:(bg-muted text-foreground) p-2; }", DISCARD),
		]).toEqual([["hover:bg-muted", "hover:text-foreground", "p-2"]]);
	});
});
