/**
 * Defining a custom utility: what a `@utility` names — one utility per
 * directive or per block of a group, a functional `name-*` root, a sign written
 * into the name — what a definition refuses, with the code it reports, and how
 * its body's whitespace is read.
 */

import { describe, expect, it } from "vitest";
import { extractDirectives } from "../../../src/directives/extract.js";
import { DISCARD } from "../../../src/report.js";
import { withCode } from "../../helpers/diagnostics.js";
import { ruleIn } from "../../helpers/compiled-css.js";
import { claimsFor } from "../../helpers/merge.js";
import { resolveClass } from "../../helpers/resolve.js";
import { compileStylesheet } from "../../helpers/stylesheet.js";
import { defaultTheme, readTheme, themeOf } from "../../helpers/theme.js";
import { sheetTheme } from "./sheets.js";

describe("what a @utility defines", () => {
	it.each([
		[
			"one utility per directive",
			`@utility flex-center {
				display: flex;
				align-items: center;
			}
			@utility text-shadow {
				text-shadow: 0 2px 4px rgb(0 0 0 / 0.1);
			}`,
			{
				"flex-center": { display: "flex", "align-items": "center" },
				"text-shadow": { "text-shadow": "0 2px 4px rgb(0 0 0 / 0.1)" },
			},
		],
		[
			"one utility per block of a group, beside the named form",
			`@utility card { background: white; }
			@utility {
				flex-center {
					display: flex;
					align-items: center;
				}
				stack { @apply flex flex-col; }
			}`,
			{
				card: { background: "white" },
				"flex-center": { display: "flex", "align-items": "center" },
				stack: { display: "flex", "flex-direction": "column" },
			},
		],
	])("%s", (_label, css, utilities) => {
		const { theme, codes } = readTheme(css);
		expect(codes).toEqual([]);
		expect(theme.customUtilities.map((utility) => utility.name)).toEqual(Object.keys(utilities));
		for (const [cls, decls] of Object.entries(utilities)) {
			expect(resolveClass(cls, theme).decls, cls).toEqual(decls);
		}
	});

	it("reads a group block's functional name through CSS's escape, the way the scales do", () => {
		// A block's name sits where CSS expects a selector, and `*` is not an
		// identifier character there: `bare-*` names nothing, and says so.
		const { theme, codes } = readTheme(
			"@utility { tab-\\* { tab-size: var(--value); } bare-* { tab-size: var(--value); } }",
		);
		expect(theme.customUtilities).toEqual([
			expect.objectContaining({ name: "tab", functional: true }),
		]);
		expect(codes).toEqual(["RI-1035"]);
	});

	it("skips what a group holds besides blocks, and reports RI-1035", () => {
		const { theme, codes } = readTheme("@utility { color: red; card { padding: 1rem; } }");
		expect(resolveClass("card", theme).decls).toEqual({ padding: "1rem" });
		expect(codes).toEqual(["RI-1035"]);
	});

	it("defines nothing for an empty group, and says so (RI-1035)", () => {
		// It reported nothing, and the reader cannot tell it from `@utility;`: a
		// directive the author can see that the theme does not hold.
		const { theme, codes } = readTheme("@utility { }");
		expect(theme.customUtilities).toEqual([]);
		expect(codes).toEqual(["RI-1035"]);
	});

	it("compiles a grouped utility used in markup, and leaves nothing of the group behind", async () => {
		const { css, codes } = await compileStylesheet(
			"@utility {\n\tmax-w-page {\n\t\t@a mx-auto;\n\t\tmax-width: 120rem;\n\t}\n}",
			["max-w-page"],
		);
		expect(codes).toEqual([]);
		const rule = ruleIn(css, ".max-w-page");
		expect(rule).toContain("margin-inline: auto;");
		expect(rule).toContain("max-width: 120rem;");
		// Neither the at-rule nor its block as a type selector reaches the output.
		expect(css).not.toContain("@utility");
		expect(css).not.toMatch(/(^|\n)\s*max-w-page \{/);
	});
});

describe("a @utility name is bare: a leading dot defines nothing and reports RI-1035", () => {
	it.each([
		["@utility .card { background: red; }", [], "card"],
		["@utility .a { color: red; }\n@utility b { color: blue; }", ["b"], "a"],
		["@utility .tab-size-* { x: 1; }", [], "tab-size-4"],
	])("%s defines %j, and %s is no class", (css, names, refused) => {
		const { theme, codes } = readTheme(css);
		expect(codes).toEqual(["RI-1035"]);
		expect(theme.customUtilities.map((utility) => utility.name)).toEqual(names);
		expect(resolveClass(refused, theme).result).toBeNull();
	});

	it("still defines an undotted name beside a dotted one", () => {
		const { theme, codes } = readTheme("@utility .a { color: red; }\n@utility b { color: blue; }");
		expect(codes).toEqual(["RI-1035"]);
		expect(resolveClass("b", theme).decls).toEqual({ color: "blue" });
	});
});

describe("a @utility name can carry the sign", () => {
	// A project owns the name it declares, and a leading `-` can be part of it:
	// Tailwind reads `@utility -mt-4` as the class `-mt-4`, built-in or not.
	it.each([
		["-mt-4", ["margin-block-start"]],
		["-zork", null],
		["-inset-auto", null],
	])("@utility %s answers the class itself (the built-in it replaces sets %j)", (cls, builtin) => {
		const theme = sheetTheme(`@utility ${cls} { color: red; }`);
		expect(resolveClass(cls, theme).decls).toEqual({ color: "red" });
		const before = resolveClass(cls, defaultTheme());
		expect(before.result === null ? null : before.order).toEqual(builtin);
	});

	it("takes a modifier past the signed name, as an unsigned one does", () => {
		// `-lift/50` is `-lift` at 50% alpha, as `text-shadow-lg/50` is the
		// preset's shadow at 50%: the sign is part of the name, and the modifier is
		// read past it. It used to be refused before the modifier was read, while
		// `ri()` claimed the shadow for it.
		const theme = themeOf(
			"@utility -lift { --ri-shadow-color: red; box-shadow: 0 0 2px var(--ri-shadow-color); }",
		);
		expect(resolveClass("-lift/50", theme).decls).toMatchObject({ "--ri-shadow-alpha": "50%" });
		expect(claimsFor(theme)("-lift/50")).toEqual(["box-shadow"]);
	});

	it("does not open the sign gate for a name nobody declared", () => {
		// `-flex` is still no class: the gate decides every built-in reading,
		// the one under a nested-only body included.
		const nested = sheetTheme("@utility -flex { &:hover { color: red; } }");
		expect(resolveClass("-flex", nested).decls).toEqual({});
		const plain = sheetTheme("@utility flex { gap: 1rem; }");
		expect(resolveClass("-flex", plain).result).toBeNull();
	});
});

describe("a custom utility body's whitespace", () => {
	it("trims and collapses CSS whitespace alone, so a no-break space stays what it was written as", async () => {
		// CSS reads a no-break space as part of the token beside it, not as a
		// separator: a value that starts with one names a font family that starts
		// with one, and in a selector it joins `.is` and `on` into one class
		// rather than making `on` a descendant. The parse keeps it at a value's
		// ends, between words and in a nested block's selector, while the tabs,
		// line breaks and spaces around it go. A grid map keeps its line breaks
		// and still loses the ones at its ends; the printer indents each of its
		// lines with the block, as it does every line of a block.
		const { css } = await compileStylesheet(
			"@utility nb {\n" +
				"\tfont-family: a  b ;\n" +
				'\tgrid-template-areas:\n\t\t"a b"\n\t\t"c d"\n\t;\n' +
				"\t&:hover,\n\t&.is on {\n\t\tfont-family:  c ;\n\t}\n" +
				"}",
			["nb"],
		);
		expect(ruleIn(css, ".nb")).toBe(
			".nb {\n" +
				"  font-family:  a  b ;\n" +
				'  grid-template-areas: "a b"\n  \t\t"c d";\n' +
				"  &:hover, &.is on {\n    font-family:  c;\n  }\n" +
				"}",
		);
	});

	// A body reaches that parser through the directive reader, and a grouped or
	// scale block through the entry scan too. A trim on either way in that took
	// more than CSS whitespace would drop a no-break space that opens or closes
	// the body before the rule above could keep it.
	it.each([
		[
			"ends a named utility's body",
			"@utility nb {\n\tfont-family: a b }",
			"nb",
			"font-family: a b ;",
		],
		["opens a named utility's body", "@utility nb { color: red;\n}", "nb", " color: red;"],
		[
			"ends a block in a grouped @utility",
			"@utility {\n\tnb { font-family: a b }\n}",
			"nb",
			"font-family: a b ;",
		],
		[
			"ends a scale's utility block",
			"@rounded {\n\troof { border-radius: 1px }\n}",
			"rounded-roof",
			"border-radius: 1px ;",
		],
		[
			"opens a block in a grouped @utility",
			"@utility {\n\tnb { color: red; }\n}",
			"nb",
			" color: red;",
		],
		// A comment in front of it comes out before the trim, which leaves the
		// no-break space at the edge.
		[
			"opens a named utility's body after a comment",
			"@utility nb {\n\t/* why */ color: red;\n}",
			"nb",
			" color: red;",
		],
		[
			"opens a scale's utility block after a comment",
			"@rounded {\n\troof { /* why */ border-radius: 1px }\n}",
			"rounded-roof",
			" border-radius: 1px;",
		],
	])("keeps a no-break space that %s", async (_label, css, name, declaration) => {
		const { css: output } = await compileStylesheet(css, [name]);
		expect(output).toContain(`.${name} {\n  ${declaration}\n}`);
	});

	it("hands the editor every directive's body trimmed as CSS", () => {
		// `ParsedDirective.body` is what the editor API returns. Every body is CSS
		// text, so each keeps the no-break space CSS reads as part of a token.
		const [utility, color] = extractDirectives(
			"@utility nb {\n\t color: red; \n}\n@color {\n\t brand: 0.5 250; \n}",
			DISCARD,
		);
		expect(utility.body).toBe(" color: red; ");
		expect(color.body).toBe(" brand: 0.5 250; ");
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
});
