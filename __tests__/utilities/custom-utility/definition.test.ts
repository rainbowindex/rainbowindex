/**
 * Defining a custom utility: what a `@utility` names — one utility per
 * directive or per block of a group, a functional `name-*` root, a sign written
 * into the name — what a definition refuses, with the code it reports, and how
 * its body's whitespace is read.
 */

import { describe, expect, it } from "vitest";
import { ruleIn } from "../../helpers/engine/compiled-css.js";
import { claimsFor } from "../../helpers/engine/merge.js";
import { declsOf } from "../../helpers/engine/resolve.js";
import { emitted } from "../../helpers/engine/emits.js";
import { compileStylesheet } from "../../helpers/engine/stylesheet.js";
import { readTheme, shippedDefaults, themeOf } from "../../helpers/engine/theme.js";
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
		const names = Object.keys(utilities);
		expect(theme.customUtilities.map((utility) => utility.name)).toEqual(names);
		expect(Object.fromEntries(names.map((cls) => [cls, declsOf(cls, theme)]))).toEqual(utilities);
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

describe("a @utility name can carry the sign", () => {
	// A project owns the name it declares, and a leading `-` can be part of it:
	// Tailwind reads `@utility -mt-4` as the class `-mt-4`, built-in or not.
	it.each([
		["-mt-4", ["margin-block-start"]],
		["-zork", null],
		["-inset-auto", null],
	])("@utility %s answers the class itself (the built-in it replaces sets %j)", (cls, builtin) => {
		const theme = sheetTheme(`@utility ${cls} { color: red; }`);
		expect(declsOf(cls, theme)).toEqual({ color: "red" });
		expect(emitted(cls, shippedDefaults())?.map(([property]) => property) ?? null).toEqual(builtin);
	});

	it("takes a modifier past the signed name, as an unsigned one does", () => {
		// `-lift/50` is `-lift` at 50% alpha, as `text-shadow-lg/50` is the
		// preset's shadow at 50%: the sign is part of the name, and the modifier is
		// read past it. It used to be refused before the modifier was read, while
		// `ri()` claimed the shadow for it.
		const theme = themeOf(
			"@utility -lift { --ri-shadow-color: red; box-shadow: 0 0 2px var(--ri-shadow-color); }",
		);
		expect(declsOf("-lift/50", theme)).toMatchObject({ "--ri-shadow-alpha": "50%" });
		expect(claimsFor(theme)("-lift/50")).toEqual(["box-shadow"]);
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
});
