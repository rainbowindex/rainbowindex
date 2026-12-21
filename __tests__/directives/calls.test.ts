/**
 * A function a directive names — `light-dark()` and the colour functions in
 * `@color`, `selector()` in `@color dark`, `superellipse()` in `@rounded`,
 * `var()` as an `@font` family — read the way CSS reads a call, by every
 * directive alike.
 *
 * CSS has one rule for a call — a function's name is ASCII case-insensitive,
 * its `(` follows the name straight away, and the call is the value only when
 * nothing follows its `)` — so one table holds each spelling, each directive's
 * answer a column, and the columns agree.
 */

import { describe, expect, it } from "vitest";
import { readTheme } from "../helpers/engine/theme.js";

/** How a call is spelled: its name, the text between name and `(`, and what follows the `)`. */
type Spell = (name: string, args: string) => string;

/** What one directive makes of a spelling: `"read"` when it reads the call, else the codes it reported. */
type Column = (spell: Spell) => string;

const answer = (read: boolean, codes: readonly string[]): string =>
	read ? "read" : codes.join(" ") || "ignored";

const COLUMNS: Readonly<Record<string, Column>> = {
	"light-dark": (spell) => {
		const { theme, codes } = readTheme(`@color { x: ${spell("light-dark", "red, blue")}; }`);
		return answer(theme.colors.x?.type === "pair", codes);
	},
	oklch: (spell) => {
		const { theme, codes } = readTheme(`@color { x: ${spell("oklch", "0.5 0.1 30")}; }`);
		return answer(theme.colors.x?.type === "explicit", codes);
	},
	selector: (spell) => {
		const { theme, codes } = readTheme(`@color dark { variant: ${spell("selector", '".dark"')}; }`);
		return answer(theme.darkConfig.variant.kind === "selector", codes);
	},
	superellipse: (spell) => {
		const { theme, codes } = readTheme(`@rounded ${spell("superellipse", "2")} { sm: 2px; }`);
		return answer(theme.corner !== null, codes);
	},
	"var family": (spell) => {
		const { theme, codes } = readTheme(`@font { sans { family: ${spell("var", "--brand")}; } }`);
		return answer(theme.fonts.find((slot) => slot.slot === "sans")?.kind === "reference", codes);
	},
};

/** `answer` in every column. */
const everywhere = (value: string): Record<string, string> =>
	Object.fromEntries(Object.keys(COLUMNS).map((name) => [name, value]));

/** What each directive says of a spelling that is no call it reads. */
const NOT_A_CALL = {
	"light-dark": "RI-1101",
	oklch: "RI-1101",
	selector: "RI-1111",
	superellipse: "RI-1054",
	"var family": "RI-1217",
};

/** One spelling of a call, what the row says of it, and every column's answer. */
interface Spelling {
	readonly label: string;
	readonly spell: Spell;
	readonly expected: Readonly<Record<string, string>>;
}

const SPELLINGS: readonly Spelling[] = [
	{
		label: "is read as CSS writes it",
		spell: (name, args) => `${name}(${args})`,
		expected: everywhere("read"),
	},
	{
		label: "is read in upper case, because a function's name is ASCII case-insensitive",
		spell: (name, args) => `${name.toUpperCase()}(${args})`,
		expected: everywhere("read"),
	},
	{
		label: "is no call with a space before its (, which CSS reads as a word and a group",
		spell: (name, args) => `${name} (${args})`,
		expected: NOT_A_CALL,
	},
	{
		label: "is not the value when text follows its )",
		spell: (name, args) => `${name}(${args}) x`,
		expected: NOT_A_CALL,
	},
];

describe("a call a directive names", () => {
	it.each(SPELLINGS)("$label", ({ spell, expected }) => {
		const answers = Object.entries(COLUMNS).map(([name, column]) => [name, column(spell)]);
		expect(Object.fromEntries(answers)).toEqual(expected);
	});
});

describe("a call that never closes", () => {
	it("is no colour, rather than a value written out with its `(` open (RI-1101)", () => {
		// Read by its head alone, `oklch(0.5 0.1 30` was a colour, and the
		// variable it wrote left a parenthesis open in the stylesheet.
		const { theme, codes } = readTheme("@color { x: oklch(0.5 0.1 30; }");
		expect(codes).toEqual(["RI-1101"]);
		expect(theme.colors.x).toBeUndefined();
	});
});

describe("a call with text after the `)` that closes it", () => {
	it("is no selector, rather than one read to the value's last `)` (RI-1111)", () => {
		// The pattern took `.a) .b` for the selector, and the variant wrapped
		// every `dark:` class in it.
		const { theme, codes } = readTheme("@color dark { variant: selector(.a) .b); }");
		expect(codes).toEqual(["RI-1111"]);
		expect(theme.darkConfig.variant.kind).toBe("media");
	});
});
