/**
 * A directive body's entries (directives/entries/), read as the resolver
 * reads them (`readDirectiveBody`): where an entry ends, what its key is once
 * a CSS escape is decoded, and which blocks a body takes.
 */

import { describe, expect, it } from "vitest";
import { createClassInspector } from "../../src/engine/inspector.js";
import { FLAT_SCALES } from "../../src/theme/scales.js";
import { collapse } from "../helpers/engine/compiled-css.js";
import { readKeyValues } from "../helpers/engine/directive-bodies.js";
import { readTheme, themeOf } from "../helpers/engine/theme.js";
import { ownEntries } from "./kit.js";

describe("a flat body", () => {
	it.each([
		["semicolons", "sm: 0.125rem; md: 0.375rem;"],
		["line breaks", "sm: 0.125rem\nmd: 0.375rem"],
		["blank lines around", "  \n  sm: 0.125rem;  \n  md: 0.375rem  \n  "],
	])("splits entries at %s", (_by, body) => {
		expect(readKeyValues(body)).toMatchObject({
			entries: [
				["sm", "0.125rem"],
				["md", "0.375rem"],
			],
			codes: [],
		});
	});

	it("takes a `name: initial` as a removal, not an entry", () => {
		expect(readKeyValues("slate: initial; zinc: initial; brand: 0.18 330;")).toMatchObject({
			entries: [["brand", "0.18 330"]],
			removals: [
				{ key: "slate", written: "slate" },
				{ key: "zinc", written: "zinc" },
			],
			codes: [],
		});
	});

	it("keeps a value wrapped after a trailing comma as one entry", () => {
		const { entries } = readKeyValues(
			"card: 0 1px 2px oklch(0 0 0 / 0.1),\n  0 4px 8px oklch(0 0 0 / 0.12);",
		);
		expect(entries).toHaveLength(1);
		expect(entries[0][0]).toBe("card");
		expect(collapse(entries[0][1])).toBe(
			"0 1px 2px oklch(0 0 0 / 0.1), 0 4px 8px oklch(0 0 0 / 0.12)",
		);
	});

	it("never splits inside parentheses that span lines", () => {
		const { entries } = readKeyValues("snappy: cubic-bezier(0.4,\n 0,\n 0.2,\n 1);");
		expect(entries).toHaveLength(1);
		expect(collapse(entries[0][1])).toBe("cubic-bezier(0.4, 0, 0.2, 1)");
	});

	it("reads a wrapped value as one scale entry, through the whole reading", () => {
		const { theme, codes } = readTheme(
			"@shadow { card: 0 1px 2px oklch(0 0 0 / 0.1),\n  0 4px 8px oklch(0 0 0 / 0.12); }",
		);
		expect(codes).toEqual([]);
		// The continuation line did not become a broken entry of its own.
		expect(Object.keys(ownEntries(theme, "shadows"))).toEqual(["card"]);
		expect(collapse(theme.shadows.card)).toContain("0 4px 8px");
	});

	it("takes a newline after the colon as a wrap, not an end", () => {
		// What a CSS formatter does to a long value: it puts the first item on
		// its own line. After the colon the scanner used to end the entry, and
		// the token vanished — `--shadow-md` simply stopped existing, with no
		// warning, from formatting the file.
		const { theme, codes } = readTheme(
			"@shadow {\n\tmd:\n\t\t0 4px 6px -1px rgb(0 0 0 / 0.1),\n\t\t0 2px 4px -2px rgb(0 0 0 / 0.1);\n}",
		);
		expect(codes).toEqual([]);
		expect(theme.shadows.md).toContain("0 4px 6px -1px");
		expect(theme.shadows.md).toContain("0 2px 4px -2px");
	});

	it("takes a newline after a slash as a wrap, not an end", () => {
		// What Prettier does past 80 columns and Oxfmt past 100. The scanner used to
		// end the entry at the line break, which lost the colour with two warnings.
		const { theme, codes } = readTheme(
			"@color {\n\tduo: oklch(0.9 0.01 286) /\n\t\toklch(0.3 0.01 286);\n\tveil: theme-282 /\n\t\t52;\n}",
		);
		expect(codes).toEqual([]);
		expect(theme.colors.duo).toEqual(
			themeOf("@color { duo: oklch(0.9 0.01 286) / oklch(0.3 0.01 286); }").colors.duo,
		);
		expect(theme.colors.veil).toEqual(themeOf("@color { veil: theme-282 / 52; }").colors.veil);
	});

	it("reports a slash that nothing follows rather than reading on silently", () => {
		const { codes } = readTheme(
			"@color {\n\tduo: oklch(0.9 0.01 286) /\n\tnext: oklch(0.3 0.01 286);\n}",
		);
		expect(codes).not.toEqual([]);
	});

	it("accepts a key that starts with a digit or with `--`", () => {
		expect(readKeyValues("2xl: 2rem; --roof: 1rem;", "rounded")).toMatchObject({
			entries: [
				["2xl", "2rem"],
				["--roof", "1rem"],
			],
			codes: [],
		});
	});
});

/**
 * A scale key is written as a CSS property name, and a property name may not
 * begin with a digit — so `2xl: 96rem;` makes the whole file unparseable to a
 * formatter, which is what stands between a directive file and 1.0. CSS's own
 * answer is an escape, and the two spellings are one token.
 */
describe("a key written with a CSS escape", () => {
	it.each(["2xl", "\\32 xl"])("is the same token as the one it spells: %s", (key) => {
		const theme = themeOf(`@breakpoint { sm: 40rem; ${key}: 96rem; }`);
		expect(createClassInspector(theme).validate("2xl:hidden")).toEqual({ ok: true });
	});

	it.each([
		// The decode lives where an entry key is produced, not where one reader
		// consumes it: `@rounded` and `@font` check the key again themselves, and
		// a fix at one reader left the others rejecting a key the theme defines.
		"@rounded { xl: 0.75rem; \\32 xl: 1rem; }",
		"@shadow { \\32 xl: 0 1px 2px #000; }",
		"@text { \\34 xl: 2.25rem; }",
	])("reaches every directive that checks its own keys: %s", (css) => {
		expect(readTheme(css).codes).toEqual([]);
	});

	it("is applied to a block's name as to a key", () => {
		// A block's name is decoded by the scanner too, so a nested entry and a
		// declaration name the same token. `@color` and `@animate` once held a
		// block's name to the key rules as written, and refused `\32 xl { … }`
		// beside an accepted `\32 xl: …`.
		const color = readTheme("@color { \\32 xl { ramp: 0.18 330; } }");
		expect(color.codes).toEqual([]);
		expect(Object.keys(color.theme.colors)).toContain("2xl");
		const animate = readTheme(
			"@animate { sp\\69 n { animation: spin 1s linear infinite; @keyframes spin { to { rotate: 1turn } } } }",
		);
		expect(animate.codes).toEqual([]);
		expect(Object.keys(animate.theme.animations)).toEqual(["spin"]);
	});

	it("is still refused when what it decodes to is not a key", () => {
		// The escape is a spelling, not a way past the rule: `\3a` is a colon.
		expect(readTheme("@breakpoint { \\3a bad: 40rem; }").codes).toEqual(["RI-1035"]);
	});
});

describe("a block in a body", () => {
	it("is a utility in a scale's body, keyframes or not", () => {
		// The keyframes rule is `@animate`'s alone: it is what tells an animation
		// entry from a utility block there. Applied to every scale, it left this
		// block in @rounded's body, where it was dropped without a word.
		const { theme, codes } = readTheme(
			"@rounded { glow { border-radius: 4px; @keyframes g { to { opacity: 0; } } } }",
		);
		expect(codes).toEqual([]);
		expect(theme.customUtilities.map((u) => u.name)).toEqual(["rounded-glow"]);
		expect(ownEntries(theme, "radii")).toEqual({});
	});

	it.each([
		["shadow", "box-shadow: 0 0 4px red"],
		["blur", "filter: blur(2px)"],
	] as const)("is no token of @%s, whatever its declarations name", (directive, declaration) => {
		// Read brace-blind, the block's declaration became a token named after its
		// property — `box-shadow`, `filter` — and the rest a garbled RI-1035.
		const { theme, codes } = readTheme(
			`@${directive} {\n\tglow {\n\t\t${declaration};\n\t\t@keyframes g { to { opacity: 0; } }\n\t}\n\tsoft: 1px;\n}`,
		);
		expect(codes).toEqual([]);
		expect(theme.customUtilities.map((u) => u.name)).toEqual([`${directive}-glow`]);
		expect(ownEntries(theme, FLAT_SCALES[directive].field)).toEqual({ soft: "1px" });
	});

	it("after a scale entry's value is reported, and the entries after it survive", () => {
		const { theme, codes } = readTheme("@shadow { card: 0 1px red { a: b; } soft: 0 0 1px blue; }");
		expect(codes).toEqual(["RI-1053"]);
		expect(ownEntries(theme, "shadows")).toEqual({ soft: "0 0 1px blue" });
	});

	it("is reported in a body that takes none", () => {
		const { theme, codes } = readTheme("@breakpoint { glow { x: 1px; } tab: 40rem; }");
		expect(codes).toEqual(["RI-1053"]);
		expect(ownEntries(theme, "breakpoints")).toEqual({ tab: "40rem" });
	});

	it("does not swallow the entry after it", () => {
		const { theme, codes } = readTheme(
			"@rounded { roof-minus-\\* { border-radius: 0; } hut: 8px; }",
		);
		expect(codes).toEqual([]);
		expect(ownEntries(theme, "radii")).toEqual({ hut: "8px" });
	});
});

/**
 * What each reader makes of an entry that is not what it takes. A reader states
 * this as a policy (`wellFormed`), so these are the policies' cells.
 */
describe("a malformed entry", () => {
	it.each([
		// A stray word: a body of names has no key for it, and a body of options
		// reads it as a key it does not know.
		["@shadow { card; }", "RI-1035"],
		["@color { brand; }", "RI-1035"],
		["@animate { spin; }", "RI-1035"],
		["@font { sans; }", "RI-1035"],
		["@fluid { bogus; }", "RI-1054"],
		["@spacing { bogus; }", "RI-1054"],
		["@preflight { bogus; }", "RI-1054"],
		["@cascade { bogus; }", "RI-1120"],
		["@register { --a: 1px; bogus; }", "RI-1031"],
		["@color dark { bogus; }", "RI-1104"],
		['@font { sans { family: "Inter"; bogus; } }', "RI-1217"],
		["@color { brand { ramp: 0.18 330; bogus; } }", "RI-1127"],
		// Nothing before the colon or the block.
		["@shadow { : 1px; }", "RI-1035"],
		["@color { { ramp: 0.18 330; } }", "RI-1035"],
		// A key with no value.
		["@color { brand: ; }", "RI-1056"],
		["@shadow { card: ; }", "RI-1056"],
		["@fluid { min: ; }", "RI-1056"],
		["@font { sans: ; }", "RI-1056"],
		['@font { sans { family: "Inter"; weight: ; } }', "RI-1217"],
		['@font { sans { family: "Inter"; face: ; } }', "RI-1217"],
		// A block after a declaration, or where a body takes none.
		["@shadow { card: 1px { a: b; } }", "RI-1053"],
		["@color { brand: 0.18 330 { a: b; } }", "RI-1053"],
		["@animate { spin: 1s { to { top: 0; } } }", "RI-1053"],
		['@font { sans: "Inter" { a: b; } }', "RI-1053"],
		["@color { brand { ramp: 0.18 330; dark: fixed { a: b; } } }", "RI-1127"],
		["@color { brand { ramp: 0.18 330; nested { a: b; } } }", "RI-1127"],
		['@font { sans { family: "Inter" { a: b; } } }', "RI-1217"],
		['@font { sans { family: "Inter"; weight: 400 { a: b; } } }', "RI-1217"],
	])("is said of, once: %s", (css, code) => {
		expect(readTheme(css).codes).toEqual([code]);
	});

	it("keeps the value of a slot's declaration a block follows", () => {
		// `no family:` would be false of a slot that writes one.
		const theme = themeOf('@font { sans { family: "Inter" { a: b; } } }', {
			expecting: ["RI-1217"],
		});
		expect(theme.fonts).toEqual([expect.objectContaining({ slot: "sans", family: "Inter" })]);
	});

	it("reads a `--` key with no value in @register as the block's initial-value", () => {
		const { theme, codes } = readTheme(
			'@register { syntax: "<length>"; initial-value: 4px; --a:; --b: 8px; }',
		);
		expect(codes).toEqual([]);
		expect(theme.registeredProperties.map((r) => [r.name, r.initial])).toEqual([
			["--a", "4px"],
			["--b", "8px"],
		]);
	});

	it("takes `initial` in any case as the removal it is, and reads a block after it as a block", () => {
		expect(readKeyValues("slate: INITIAL;").removals).toEqual([{ key: "slate", written: "slate" }]);
		expect(readTheme("@shadow { card: initial { a: b; } }").codes).toEqual(["RI-1053"]);
	});
});
