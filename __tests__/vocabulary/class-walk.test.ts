/**
 * The one walk of the class grammar (vocabulary/grammar.ts, `walkClass`), and
 * the same walk over group text (`walkGroupText`), on the edges where the two
 * loops it replaced used to part: a bracket that never closes, a trailing `\`,
 * an escape and a quote inside a bracket, a paren inside one, and a closer of
 * the other kind.
 *
 * The class walk hands each character its depths before it counts — written
 * here `parens` then `brackets` — and the group walk skips every bracket whole.
 * Two rows moved when the loops became one, each on purpose:
 *
 * - A trailing `\` is an escape of nothing, and reaches no visitor. The class
 *   scan handed it over as an ordinary character; the group walk skipped it.
 *   No reader of a class asks for a `\`, so no answer moved with it.
 * - A closer of one kind closes nothing of the other. The class scan counted
 *   `[` and `(` as one depth, so the `]` of `(a]b)` closed the paren and `b` was
 *   at the top level; it is inside the paren now, as CSS reads it and as the
 *   CSS lexer's walk counts it. `modifierIndex("(a]/b")` is -1 rather than 3,
 *   and `findVariantColon("x(a]:b)")` finds no colon.
 *
 * A bracket that never closes holds the rest of the text to both, as it did:
 * the class scan counted it open to the end, and the group walk ran to its end.
 */

import { describe, expect, it } from "vitest";
import { CC_BRACKET_OPEN } from "../../src/chars.js";
import {
	findVariantColon,
	modifierIndex,
	type QuotePolicy,
	walkClass,
	walkGroupText,
} from "../../src/vocabulary/grammar.js";
import { topLevelWords } from "../../src/vocabulary/value-types.js";

/**
 * What the class walk hands over: each character, its index, and its paren and
 * bracket depths, from `from` (the walk's own default quote policy and start
 * when left out).
 */
function walked(input: string, quotes?: QuotePolicy, from?: number): string {
	const seen: string[] = [];
	walkClass(
		input,
		(code, i, parens, brackets) => {
			seen.push(`${String.fromCharCode(code)}@${i}:${parens}${brackets}`);
			return undefined;
		},
		quotes,
		from,
	);
	return seen.join(" ");
}

/** The characters the class walk hands over, in order, with nothing between them. */
const handed = (input: string, quotes: QuotePolicy): string =>
	walked(input, quotes)
		.split(" ")
		.map((step) => step.slice(0, step.lastIndexOf("@")))
		.join("");

/** What the group walk hands over, and where it says it stopped. */
function grouped(input: string): string {
	const seen: string[] = [];
	const stop = walkGroupText(input, 0, input.length, (code, i) => {
		seen.push(`${String.fromCharCode(code)}@${i}`);
		return undefined;
	});
	return `${seen.join(" ")} → ${stop}`;
}

const ROWS: ReadonlyArray<
	readonly [edge: string, input: string, never: string, always: string, group: string]
> = [
	[
		"a bracket that never closes",
		"a[b c",
		"a@0:00 [@1:00 b@2:01  @3:01 c@4:01",
		"a@0:00 [@1:00 b@2:01  @3:01 c@4:01",
		"a@0 → -1",
	],
	["a trailing \\", "a\\", "a@0:00", "a@0:00", "a@0 → -1"],
	[
		"an escape inside a bracket",
		String.raw`[a\]b]c`,
		"[@0:00 a@1:01 b@4:01 ]@5:01 c@6:00",
		"[@0:00 a@1:01 b@4:01 ]@5:01 c@6:00",
		"c@6 → -1",
	],
	[
		// Outside the brackets a string could be written in, a quote is a
		// character, and the first `]` closes; inside them it is a string.
		"a quote inside a bracket",
		"['a]']c",
		"[@0:00 '@1:01 a@2:01 ]@3:01 '@4:00 ]@5:00 c@6:00",
		"[@0:00 ]@5:01 c@6:00",
		"c@6 → -1",
	],
	[
		"a paren inside a bracket",
		"[a(b]c)d",
		"[@0:00 a@1:01 (@2:01 b@3:11 ]@4:11 c@5:10 )@6:10 d@7:00",
		"[@0:00 a@1:01 (@2:01 b@3:11 ]@4:11 c@5:10 )@6:10 d@7:00",
		"c@5 )@6 d@7 → -1",
	],
	[
		"a `]` inside a paren",
		"(a]b)c",
		"(@0:00 a@1:10 ]@2:10 b@3:10 )@4:10 c@5:00",
		"(@0:00 a@1:10 ]@2:10 b@3:10 )@4:10 c@5:00",
		"(@0 a@1 ]@2 b@3 )@4 c@5 → -1",
	],
	[
		"a `)` inside a bracket",
		"[a)b]c",
		"[@0:00 a@1:01 )@2:01 b@3:01 ]@4:01 c@5:00",
		"[@0:00 a@1:01 )@2:01 b@3:01 ]@4:01 c@5:00",
		"c@5 → -1",
	],
	[
		"stray closers",
		"a])b",
		"a@0:00 ]@1:00 )@2:00 b@3:00",
		"a@0:00 ]@1:00 )@2:00 b@3:00",
		"a@0 ]@1 )@2 b@3 → -1",
	],
	[
		"a quote at the top level",
		"'a'[b'c]",
		"'@0:00 a@1:00 '@2:00 [@3:00 b@4:01 '@5:01 c@6:01 ]@7:01",
		"[@3:00 b@4:01 '@5:01 c@6:01 ]@7:01",
		"'@0 a@1 '@2 → -1",
	],
];

describe("the class walk and the group walk", () => {
	it.each(ROWS)("%s: %s", (_edge, input, never, always, group) => {
		expect(walked(input, "never")).toBe(never);
		expect(walked(input, "always")).toBe(always);
		expect(grouped(input)).toBe(group);
	});

	it("reads a closer of the other kind as closing nothing, in every reader of a class", () => {
		expect(modifierIndex("(a]/b")).toBe(-1);
		expect(modifierIndex("[a)/b]")).toBe(-1);
		expect(findVariantColon("x(a]:b)")).toBe(-1);
		expect(topLevelWords("a_(b]_c)")).toEqual(["a", "(b]_c)"]);
		// A stray one still hides nothing.
		expect(modifierIndex("a)/b")).toBe(2);
		expect(findVariantColon("[a)]:p-4")).toBe(4);
	});

	it("stops the group walk at `to`, and skips a bracket that closes past it to there", () => {
		const seen: number[] = [];
		const stop = walkGroupText("ab[c]d", 0, 4, (_code, i) => {
			seen.push(i);
			return undefined;
		});
		expect(seen).toEqual([0, 1]);
		expect(stop).toBe(-1);
	});
});

describe("walkClass", () => {
	it("hands each character its depths before it counts, parens and brackets apart", () => {
		expect(walked("a[b(c)d]e")).toBe(
			"a@0:00 [@1:00 b@2:01 (@3:01 c@4:11 )@5:11 d@6:01 ]@7:01 e@8:00",
		);
	});

	it("skips escaped characters, hex escapes whole", () => {
		expect(walked(String.raw`a\[b\5d c[d]`)).toBe("a@0:00 b@3:00 c@8:00 [@9:00 d@10:01 ]@11:01");
	});

	it("stops where the visitor says, and answers there, or -1 at the end", () => {
		const seen: string[] = [];
		const stop = walkClass("abc[def]", (code) => {
			seen.push(String.fromCharCode(code));
			return code === CC_BRACKET_OPEN;
		});
		expect(seen).toEqual(["a", "b", "c", "["]);
		expect(stop).toBe(3);
		expect(walkClass("abc", () => undefined)).toBe(-1);
	});

	it("skips a closed quoted span by its policy, and never one that does not close", () => {
		expect(handed(`a'b'[c'd']`, "never")).toBe(`a'b'[c'd']`);
		expect(handed(`a'b'[c'd']`, "always")).toBe("a[c]");
		// `nested` skips a span inside a bracket only: a quote at the top level of
		// a class is a stray character.
		expect(handed(`a'b'[c'd']`, "nested")).toBe(`a'b'[c]`);
		expect(handed(`[x=it's]`, "always")).toBe(`[x=it's]`);
	});

	it("starts where it is told, at depth 0", () => {
		expect(walked("[a]b(c)", "never", 3)).toBe("b@3:00 (@4:00 c@5:10 )@6:10");
	});
});
