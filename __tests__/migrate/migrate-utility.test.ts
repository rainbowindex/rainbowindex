/**
 * Tailwind's `@utility` (migrate/utility.ts): carried through, with the
 * `--value()` and `--spacing()` calls in its body translated where a plain
 * `var(--value)` says the same thing, and each call it cannot translate
 * reported.
 */

import { describe, expect, test } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { compiled, expectActionable, expectMigrated, expectSteps, migrate } from "./helpers.js";

describe("@utility", () => {
	test("@utility is carried through untouched", () => {
		// Unlike `@source`, which means something else here
		// (migrate-sources.test.ts).
		const result = migrate(`@import "tailwindcss";
@utility card { padding: 1rem; }`);
		expect(result.css).toContain("@utility card { padding: 1rem; }");
		expectMigrated(result.css, { resolves: ["card"] });
	});
});

describe("@utility bodies", () => {
	test("`--value(<type>)` becomes `var(--value)`, and the utility emits real CSS", () => {
		// Tailwind's argument is a check it runs on the suffix before substituting
		// it; there is no check here, so dropping it only widens what resolves.
		// Carried through as written, the body would emit
		// `tab-size: --value(integer)` — not CSS, and no warning either.
		const result = migrate(`@import "tailwindcss";
@utility tabsz-* { tab-size: --value(integer); }`);
		expect(result.css).toContain("@utility tabsz-* { tab-size: var(--value); }");
		expectSteps(result, []);
		expect(compiled(expectMigrated(result.css), ["tabsz-4"]).css).toContain("tab-size: 4");
	});

	test("a list of data types translates the same way", () => {
		const result = migrate("@utility lh-* { line-height: --value(number, percentage); }");
		expect(result.css).toContain("line-height: var(--value);");
		expectSteps(result, []);
	});

	test("`--spacing(--value(…))` becomes the multiplication it stands for", () => {
		// `--spacing()` here is compiled at build time and takes a literal number, so
		// the substituted suffix would be RI-2005 and an unresolved function.
		const result = migrate(
			"@utility scroll-pad-* { scroll-padding: --spacing(--value(integer)); }",
		);
		expect(result.css).toContain("scroll-padding: calc(var(--value) * var(--spacing));");
		expect(compiled(expectMigrated(result.css), ["scroll-pad-2"]).css).toContain(
			"scroll-padding: calc(2 * var(--spacing))",
		);
	});

	test("a theme-namespace lookup is reported, with where its tokens went", () => {
		const result = migrate(`@theme { --tab-size-github: 8; }
@utility tab-* { tab-size: --value(--tab-size-*, integer); }`);
		// Left as written: substituting the suffix would emit the token's name.
		expect(result.css).toContain("tab-size: --value(--tab-size-*, integer);");
		expectSteps(result, [
			{
				found: "--value(--tab-size-*, integer) in @utility tab-*",
				kind: "utility/lookup",
				reason: "--tab-size-github",
			},
		]);
	});

	// The `-*` is what makes a key a namespace, in `@theme` and in `--value()`
	// alike (`namespacePrefix`): `--tab-size` names one token, so it is not a
	// lookup with no tokens to say, but a type Tailwind has no word for.
	test("an argument without `-*` is no namespace lookup", () => {
		const result = migrate(`@theme { --tab-size-github: 8; }
@utility tab-* { tab-size: --value(--tab-size); }`);
		expectSteps(result, [
			{ found: "--value(--tab-size) in @utility tab-*", kind: "utility/unknown-type" },
		]);
	});

	test("a bracketed type, a literal list and `--modifier()` are each reported", () => {
		const result = migrate(`@utility lh-* { line-height: --value([length]); }
@utility fl-* { flex-direction: --value('row', 'column'); }
@utility op-* { opacity: --modifier(percentage); }`);
		expectSteps(result, [
			{ found: "--value([length]) in @utility lh-*", kind: "utility/bracketed-type" },
			{ found: "--value('row', 'column') in @utility fl-*", kind: "utility/literals" },
			{ found: "--modifier(percentage) in @utility op-*", kind: "utility/modifier" },
		]);
		expectActionable(result);
	});

	test("what it cannot translate the compiler warns about, so a skipped step is not lost", () => {
		const result = migrate("@utility tab-* { tab-size: --value(--tab-size-*); }");
		// And RI-1032, since `tab-*` takes over the built-in `tab-<value>` family.
		const { analysis } = expectMigrated(result.css, { codes: ["RI-1051", "RI-1032"] });
		expect(withCode(analysis, "RI-1051")).toEqual([expect.stringContaining("tab-*")]);
	});

	test("a body with neither function is carried through byte for byte", () => {
		const body = '@utility card { padding: var(--spacing-4); content: "--value(integer)"; }';
		expect(migrate(body).css).toContain(body);
	});

	test("a quoted comma and a nested paren stay inside their argument", () => {
		// `--value('a, b')` is one literal, not two; `min(1px, 2px)` is one
		// argument, not one and a half. Read through the lexer, the call's
		// arguments split where CSS splits them.
		const result = migrate(`@utility fl-* { flex: --value('row, wrap', integer); }
@utility w-* { width: --value(min(1px, 2px), length); }`);
		expectSteps(result, [
			{
				found: "--value('row, wrap', integer) in @utility fl-*",
				kind: "utility/literals",
				action: "`@utility fl-row, wrap`",
			},
			{
				found: "--value(min(1px, 2px), length) in @utility w-*",
				kind: "utility/unknown-type",
				reason: "`min(1px, 2px), length` isn't a CSS data type",
			},
		]);
	});

	test("a call inside a comment is a comment", () => {
		const body = "@utility tab-* { /* --value(--tab-size-*) */ tab-size: --value(integer); }";
		const result = migrate(body);
		expect(result.css).toContain("/* --value(--tab-size-*) */ tab-size: var(--value);");
		expectSteps(result, []);
	});
});
