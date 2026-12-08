/**
 * `prefer-ri`, `no-unknown-class` and `no-conflicting-classes`, driven by
 * ESLint's own RuleTester.
 *
 * Rolling a fake linter context would test the rule against my idea of the
 * API. RuleTester runs the real one: it parses the source, walks it, asserts
 * the reported *locations* land where they are claimed to, and applies every
 * suggestion's fix and checks the output. That is what makes "the rule
 * underlines the typo, not the line" an assertion rather than a hope.
 *
 * Oxlint reads the same rule objects through `rainbowindex/oxlint`; only the
 * packaging differs, and the packaging block below pins that they are the same
 * objects.
 *
 * What the two class rules answer about one class list is the shared table's
 * (helpers/class-check-cases.ts), which editor/host-parity.test.ts runs through
 * these rules and the editor entry alike. The cases here are what only a
 * linter shows — where a report lands, the fix a suggestion applies, a class
 * position the scanner reads, an option a linter hands over — and a sentence
 * the table holds is read from it rather than spelled again.
 */

import { RuleTester } from "eslint";
import { afterAll, describe, expect, it } from "vitest";
import oxlintPlugin from "../../src/entries/oxlint.js";
import eslintPlugin, { rules } from "../../src/integrations/lint/index.js";
import {
	noConflictingClassesRule,
	noUnknownClassRule,
	type LintRule,
	preferRiRule,
} from "../../src/integrations/lint/rules.js";
import { forgetProjects } from "../../src/project/project.js";
import { classCheckCase, overridden } from "../helpers/class-check-cases.js";
import { throwsDiagnostic } from "../helpers/diagnostics.js";
import { BRAND_THEME } from "../helpers/fixture-css.js";
import { entry, testProject } from "../helpers/test-project.js";

// ---------------------------------------------------------------------------
// A project on disk, because that is what the rules read
// ---------------------------------------------------------------------------

const project = testProject({
	"index.css": `${BRAND_THEME}@breakpoint { sm: 40rem; }\n`,
});

/** A directory with a stylesheet that activates nothing. */
const foreign = testProject({ "index.css": `.button { color: red; }\n` });

/**
 * Projects that name their entry where it cannot be used — a rainbowindex.json
 * that is not JSON, a `css` naming no file. Every command stops there; a rule
 * cannot stop anything, and with no theme to validate against it says nothing.
 * The session a host reads says why (project/entry/aliases-and-naming.test.ts).
 */
const unusable = ["{ not json", '{ "css": "gone.css" }'].map((config) => [
	{
		cwd: testProject({ "index.css": BRAND_THEME, "rainbowindex.json": config }),
	},
]);

/**
 * A project that styles classes of its own — in the entry, under a `@media`,
 * and in a file the entry imports. Those names compile to CSS, so the rule has
 * nothing to say about them — calling them "unknown" would leave a disable
 * comment as the only answer.
 */
const styled = testProject({
	"tokens.css": `@color { ink: 0.2 260; }\n.legend { font-size: 12px; }\n`,
	"index.css": entry(
		`@import "./tokens.css";\n` +
			`.card { border: 1px solid; }\n` +
			`@media (min-width: 40rem) { .card-wide { display: grid; } }\n` +
			`.icon { background: url(./sprite.svg); }\n` +
			`[data-state=".ghost"] { opacity: 0.5; }\n`,
	),
});
const styledOptions = [{ cwd: styled }];

afterAll(() => {
	forgetProjects();
});

// Without this, RuleTester falls back to running every case inline at import
// time: the first mismatch throws during collection, the file reports "no
// tests", and the message never says which case failed.
RuleTester.describe = describe as unknown as typeof RuleTester.describe;
RuleTester.it = it as unknown as typeof RuleTester.it;
RuleTester.itOnly = it.only as unknown as typeof RuleTester.itOnly;

const tester = new RuleTester({
	languageOptions: {
		ecmaVersion: 2022,
		sourceType: "module",
		parserOptions: { ecmaFeatures: { jsx: true } },
	},
});

/** RuleTester types describe ESLint's rule shape; ours is the shared subset. */
const asESLintRule = (rule: LintRule) => rule as unknown as Parameters<typeof tester.run>[1];
const options = [{ cwd: project }];

// ---------------------------------------------------------------------------
// prefer-ri — run by ESLint itself, which never had it
// ---------------------------------------------------------------------------

tester.run("prefer-ri", asESLintRule(preferRiRule), {
	valid: [
		{ code: `import { ri } from "rainbowindex";` },
		{ code: `import cva from "cva";` },
		{ code: `import { x } from "@scope/clsx";` },
		{ code: `import React from "react";` },
		{ code: `import "./styles.css";` },
		// A key every object inherits is no package the table lists.
		{ code: `import x from "constructor";` },
	],
	invalid: [
		{
			// The whole import is underlined, where Oxlint places it too.
			code: `import clsx from "clsx";`,
			errors: [
				{
					message: /Import \{ ri \} from "rainbowindex" instead of "clsx"/,
					line: 1,
					column: 1,
					endColumn: 25,
				},
			],
		},
		{
			code: `import classNames from "classnames";`,
			errors: [{ message: /Import \{ ri \} from "rainbowindex" instead of "classnames"/ }],
		},
		{
			code: `import { twMerge } from "tailwind-merge";`,
			errors: [{ message: /Import \{ ri \} from "rainbowindex" instead of "tailwind-merge"/ }],
		},
		{
			// A subpath of a replaced package is that package.
			code: `import { clsx } from "clsx/lite";`,
			errors: [{ message: /instead of "clsx"/ }],
		},
		{
			code: `import { twMerge } from "tailwind-merge/es5";`,
			errors: [{ message: /instead of "tailwind-merge"\. ri\(\) resolves class conflicts/ }],
		},
	],
});

// ---------------------------------------------------------------------------
// no-unknown-class
// ---------------------------------------------------------------------------

/** What the rule says of `felx`, as the shared table has it. */
const [[, UNKNOWN_FELX]] = classCheckCase("a utility the theme lacks").problems;

tester.run("no-unknown-class", asESLintRule(noUnknownClassRule), {
	valid: [
		{ code: `const a = <div className="flex p-4 bg-brand-500" />;`, options },
		{ code: `const a = <div className="sm:flex hover:bg-brand-600" />;`, options },
		// A word in prose is not a class position, and neither is a bare
		// identifier the scanner could not attribute to one.
		{ code: `const message = "felx is a typo people make";`, options },
		{ code: `const a = <p>felx</p>;`, options },
		// No theme to check against: a repository that does not use Rainbow
		// Index has to lint clean, not fail.
		{ code: `const a = <div className="felx" />;`, options: [{ cwd: foreign }] },
		...unusable.map((options) => ({ code: `const a = <div className="felx" />;`, options })),
		// A class the project's own CSS styles produces CSS, so the rule has
		// nothing to say: under a `@media`, and beside a `url()`. (One the entry
		// or an import styles is a row of the shared table.)
		{ code: `const a = <div className="card-wide" />;`, options: styledOptions },
		{ code: `const a = <div className="icon bg-ink-500" />;`, options: styledOptions },
		// `ignore` covers what neither the theme nor the entry knows: a name from
		// a component library, or one a build step produces.
		{
			code: `const a = <div className="swiper-slide legacy-grid" />;`,
			options: [{ cwd: project, ignore: ["swiper-*", "legacy-grid"] }],
		},
		// The offender is matched too, which is what makes a bare name cover the
		// variant forms of itself.
		{
			code: `const a = <div className="hover:legacy-grid" />;`,
			options: [{ cwd: project, ignore: ["legacy-grid"] }],
		},
	],
	invalid: [
		{
			code: `const a = <div className="flex felx" />;`,
			options,
			errors: [
				{
					message: UNKNOWN_FELX,
					line: 1,
					column: 32,
					endColumn: 36,
					suggestions: [
						{
							desc: 'Replace "felx" with "flex"',
							output: `const a = <div className="flex flex" />;`,
						},
					],
				},
			],
		},
		{
			// The offender is the variant, and only the variant gets rewritten.
			code: `const a = <div className="hovr:flex" />;`,
			options,
			errors: [
				{
					message: 'Unknown variant "hovr". "hovr:flex" compiles to nothing. Use "hover".',
					suggestions: [
						{
							desc: 'Replace "hovr" with "hover"',
							output: `const a = <div className="hover:flex" />;`,
						},
					],
				},
			],
		},
		{
			// A theme-defined class is unknown when the theme does not define it.
			code: `const a = ri("bg-ocean-500");`,
			options,
			errors: 1,
		},
		{
			// Only selectors count. `url(./sprite.svg)` sits in a declaration, and
			// `".ghost"` inside an attribute selector is a string, so neither
			// `svg` nor `ghost` is a class this project styles.
			code: `const a = <div className="svg ghost" />;`,
			options: styledOptions,
			errors: 2,
		},
	],
});

// ---------------------------------------------------------------------------
// no-conflicting-classes
// ---------------------------------------------------------------------------

/** What the rule says of `px-2` before `px-4` in one string. */
const [, OVERRIDDEN] = overridden("px-2", "px-4");

tester.run("no-conflicting-classes", asESLintRule(noConflictingClassesRule), {
	valid: [
		{ code: `const a = <div className="flex p-4 bg-brand-500" />;`, options },
		// Different properties, no conflict.
		{ code: `const a = <div className="px-2 py-4" />;`, options },
		// Separate arguments are the whole point of ri(): the later one is
		// meant to win, and saying so is not a finding.
		{ code: `const a = ri("px-2", "px-4");`, options },
		{ code: `const a = ri("px-2", cond && "px-4");`, options },
		// Two attributes on two elements are two class strings.
		{ code: `const a = <><i className="p-2" /><b className="p-4" /></>;`, options },
		{ code: `const a = <div className="felx flex" />;`, options: [{ cwd: foreign }] },
		...unusable.map((options) => ({ code: `const a = <div className="px-2 px-4" />;`, options })),
		// `ignore` means the same thing in both rules: a name these rules leave
		// alone is one this one does not reason about either.
		{
			code: `const a = <div className="px-2 px-4" />;`,
			options: [{ cwd: project, ignore: ["px-2"] }],
		},
	],
	invalid: [
		{
			code: `const a = <div className="px-2 px-4" />;`,
			options,
			errors: [
				{
					message: OVERRIDDEN,
					line: 1,
					column: 27,
					endColumn: 31,
				},
			],
		},
		{
			code: `const a = <div className="flex flex" />;`,
			options,
			errors: 1,
		},
	],
});

// ---------------------------------------------------------------------------
// Packaging
// ---------------------------------------------------------------------------

describe("lint rule packaging", () => {
	it("exposes the same rule objects from both entries", () => {
		expect(eslintPlugin.rules["no-unknown-class"]).toBe(noUnknownClassRule);
		expect(eslintPlugin.rules["no-conflicting-classes"]).toBe(noConflictingClassesRule);
		expect(oxlintPlugin.rules["no-unknown-class"]).toBe(noUnknownClassRule);
		expect(oxlintPlugin.rules["no-conflicting-classes"]).toBe(noConflictingClassesRule);
	});

	it("exposes prefer-ri from both entries, one rule object", () => {
		// It was the oxlint plugin's alone, so an ESLint project was never told
		// that clsx or tailwind-merge resolves classes against the wrong table.
		expect(Object.keys(oxlintPlugin.rules).sort()).toEqual([
			"no-conflicting-classes",
			"no-unknown-class",
			"prefer-ri",
		]);
		expect(Object.keys(rules).sort()).toEqual([
			"no-conflicting-classes",
			"no-unknown-class",
			"prefer-ri",
		]);
		expect(eslintPlugin.rules["prefer-ri"]).toBe(preferRiRule);
		expect(oxlintPlugin.rules["prefer-ri"]).toBe(preferRiRule);
	});

	it("names itself so flat config can spell the rule ids, under both entries", () => {
		expect(eslintPlugin.meta.name).toBe("rainbowindex");
		expect(oxlintPlugin.meta.name).toBe("rainbowindex");
	});
});

describe("the rule option, read without a linter to check it", () => {
	// ESLint checks the option against the rule's schema before `create` runs;
	// Oxlint hands it over as written. So the rule reads it against the same
	// schema itself, and an option the schema does not admit is an error that
	// names it rather than a cast that lets `{ ignore: "legacy-*" }` through.
	const sourceCode = { getText: () => "", getLocFromIndex: () => ({ line: 1, column: 0 }) };
	const create = (option: unknown) =>
		noUnknownClassRule.create({
			report() {},
			sourceCode,
			filename: "a.tsx",
			options: [option],
			cwd: project,
		});

	it("accepts every key the schema names", () => {
		const schema = noUnknownClassRule.meta.schema?.[0] as { properties: Record<string, unknown> };
		expect(Object.keys(schema.properties).sort()).toEqual(["css", "cwd", "ignore"]);
		expect(() => create({ css: "index.css", cwd: project, ignore: ["legacy-*"] })).not.toThrow();
	});

	it("names a value of the wrong type for the option only a lint rule takes", () => {
		// A key the schema does not name, a `cwd` of another type and an option
		// that is not an object are every integration's refusal (options.test.ts).
		expect(() => create({ ignore: "legacy-*" })).toThrow(
			throwsDiagnostic(
				"RI-0002",
				'The rainbowindex rule option "ignore" must be an array of strings.',
			),
		);
	});
});
