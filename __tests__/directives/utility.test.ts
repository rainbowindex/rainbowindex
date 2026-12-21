/**
 * `@utility` (directives/utility.ts): a named rule whose body is CSS, a
 * functional one whose name ends in `-*`, and what the body may not hold.
 */

import { describe, expect, it } from "vitest";
import { readTheme, themeOf } from "../helpers/engine/theme.js";
import { withCode } from "../helpers/kit/diagnostics.js";

/** `@utility <name> { <body> }` as a stylesheet reads it, and what it reported. */
function utilityOf(body: string, name: string) {
	const { theme, warnings, codes } = readTheme(`@utility ${name} { ${body} }`);
	return { utility: theme.customUtilities[0] ?? null, warnings, codes };
}

describe("an @utility", () => {
	it("is static under a plain name", () => {
		expect(utilityOf("background: var(--color-surface);", "card")).toEqual({
			utility: { name: "card", functional: false, body: "background: var(--color-surface);" },
			warnings: [],
			codes: [],
		});
	});

	it("is functional under a name that ends in -*", () => {
		expect(utilityOf("tab-size: var(--value);", "tab-size-*")).toMatchObject({
			utility: { name: "tab-size", functional: true, body: "tab-size: var(--value);" },
			codes: [],
		});
	});

	it("reads its body's comments as nothing, before checking it", () => {
		expect(
			utilityOf("\n\t/* comment with @apply should not warn */\n\tcolor: red;\n", "card"),
		).toEqual({
			utility: { name: "card", functional: false, body: "color: red;" },
			warnings: [],
			codes: [],
		});
	});

	it("measures the RI-1015 limit without its comments, in every form", () => {
		// Comments are not output, and a block arrives comment-stripped.
		const comment = `/* ${"x".repeat(10_100)} */`;
		expect(utilityOf(`${comment} color: red;`, "x").codes).toEqual([]);
		expect(readTheme(`@utility { x { ${comment} color: red; } }`).codes).toEqual([]);
	});

	it.each([
		["a named utility's body", (body: string) => `@utility nb {${body}}`, "nb"],
		["a block in a grouped @utility", (body: string) => `@utility {\n\tnb {${body}}\n}`, "nb"],
		["a scale's utility block", (body: string) => `@rounded {\n\tnb {${body}}\n}`, "rounded-nb"],
	])(
		"measures %s against the RI-1015 limit without the CSS whitespace around it",
		(_label, wrap, name) => {
			// Each reader hands the parser the body with different whitespace around
			// it, and the limit is the same for all three.
			const body = (length: number) => `--x: ${"a".repeat(length - 17)};color: red;`;
			const read = (length: number) => {
				const read = readTheme(wrap(`\n\t\t${body(length)}\n\t`));
				return {
					codes: read.codes,
					said: withCode(read, "RI-1015"),
					names: read.theme.customUtilities.map((utility) => utility.name),
				};
			};
			expect(body(10_000)).toHaveLength(10_000);

			expect(read(10_000)).toEqual({ codes: [], said: [], names: [name] });
			expect(read(10_001)).toEqual({
				codes: ["RI-1015"],
				said: [expect.stringMatching(/body exceeds 10000 characters \(10001\)/)],
				names: [],
			});
		},
	);

	it("keeps an unquoted url(https://…) and the declaration after it", () => {
		expect(
			utilityOf("background: url(https://cdn.x/bg.png); color: red;", "hero").utility?.body,
		).toBe("background: url(https://cdn.x/bg.png); color: red;");
	});

	it.each(["@utility;", "@utility {}", "@utility { /* later */ }"])(
		"is nothing in %s, which names no utility, and says so (RI-1035)",
		(css) => {
			// Dropped without a word, it read exactly like a utility that took effect.
			const { theme, codes } = readTheme(css);
			expect(codes).toEqual(["RI-1035"]);
			expect(theme.customUtilities).toEqual([]);
		},
	);

	it("is a custom utility of the theme", () => {
		expect(themeOf("@utility card { background: red; }").customUtilities).toEqual([
			{ name: "card", functional: false, body: "background: red;" },
		]);
	});
});

describe("an @utility group", () => {
	it("reads what it holds besides blocks as stray, quoting each, and keeps its blocks (RI-1035)", () => {
		const { theme, warnings, codes } = readTheme(
			"@utility { card { padding: 1rem; } color: red; loose }",
		);
		expect(theme.customUtilities).toEqual([
			{ name: "card", functional: false, body: "padding: 1rem;" },
		]);
		expect(codes).toEqual(["RI-1035", "RI-1035"]);
		expect(withCode(warnings, "RI-1035")).toEqual([
			expect.stringContaining('group holds "color: red"'),
			expect.stringContaining('group holds "loose"'),
		]);
	});

	it("takes no removals, as no body of blocks does: one is reported (RI-1054) and the blocks stand", () => {
		// A removal reads through the resolver as in every other body, rather
		// than as stray text of the group's own.
		const { theme, warnings, codes } = readTheme(
			"@utility { card { padding: 1rem; } card: initial; }",
		);
		expect(codes).toEqual(["RI-1054"]);
		expect(withCode(warnings, "RI-1054")).toEqual([
			expect.stringContaining('@utility takes no removals. "card: initial"'),
		]);
		expect(theme.customUtilities).toEqual([
			{ name: "card", functional: false, body: "padding: 1rem;" },
		]);
	});
});

describe("an @utility name", () => {
	it("that is not a name is refused (RI-1035)", () => {
		const { utility, warnings, codes } = utilityOf("color: red;", "my util");
		expect(utility).toBeNull();
		expect(codes).toEqual(["RI-1035"]);
		expect(withCode(warnings, "RI-1035")).toEqual([expect.stringContaining('"my util"')]);
	});

	it("with a capital is kept, and reported as one no scanner reads (RI-1038)", () => {
		const { utility, warnings, codes } = utilityOf("color: red;", "cardHeader");
		expect(utility).not.toBeNull();
		expect(codes).toEqual(["RI-1038"]);
		expect(withCode(warnings, "RI-1038")).toEqual([expect.stringContaining('"cardHeader"')]);
	});

	it("in lower case is not reported", () => {
		expect(utilityOf("color: red;", "card-header")).toMatchObject({ codes: [] });
	});

	// A name is bare: a leading dot is a selector's, and names no utility.
	it.each([
		["@utility .card { background: red; }", []],
		[
			"@utility .a { color: red; }\n@utility b { color: blue; }",
			[{ name: "b", functional: false, body: "color: blue;" }],
		],
		["@utility .tab-size-* { x: 1; }", []],
	])("with a leading dot defines nothing, and is refused (RI-1035): %s", (css, defined) => {
		const { theme, codes } = readTheme(css);
		expect(codes).toEqual(["RI-1035"]);
		expect(theme.customUtilities).toEqual(defined);
	});
});

// Tailwind's `--value()` / `--modifier()` are how a Tailwind v4 functional
// utility reads a class suffix. Neither is CSS: a body that keeps one emits a
// declaration the browser drops, while the class itself still resolves, so the
// rule disappears without anything saying so. `migrate tailwind` rewrites what
// it can and reports the rest; RI-1051 is what catches the rest at build time.
describe("an @utility body that reads Tailwind's suffix functions", () => {
	it("is kept, and reported with the call as written (RI-1051)", () => {
		const read = utilityOf("tab-size: --value(integer);", "tabsz-*");
		// Kept, not skipped: the other declarations in the body are still CSS.
		expect(read.utility).not.toBeNull();
		expect(read.codes).toEqual(["RI-1051"]);
		// The call as written, so the body is greppable from the message.
		expect(withCode(read, "RI-1051")).toEqual([
			expect.stringMatching(/"tabsz-\*".*--value\(integer\)|--value\(integer\).*"tabsz-\*"/),
		]);
	});

	it("names --modifier() the same way", () => {
		const { warnings } = utilityOf("opacity: --modifier(percentage);", "op-*");
		expect(warnings).toEqual([expect.stringContaining("--modifier(percentage)")]);
	});

	it.each([
		[
			"`var(--value)`, which is the substitution",
			"tab-size: var(--value); margin: var(--value, 0);",
		],
		["a string that spells the function", 'content: "--value(integer)";'],
	])("is not reported for %s", (_written, body) => {
		expect(utilityOf(body, "t-*").codes).toEqual([]);
	});
});
