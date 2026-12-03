/**
 * `walkCode` — which text in a JavaScript expression is code.
 *
 * The object-key pass reads keys from code alone, so a class list's colons are
 * never taken for keys. That rests on this split being right: literal text is
 * never code, a comment is neither, a regular expression is neither, and a
 * template's interpolations are code. A `'` or `"` literal ends on its line,
 * as JavaScript ends it, so a stray quote takes no more than that line.
 *
 * One bracket model and one regex drive sit under the readers built on it:
 * `splitTopLevelArgs` steps over a bracketed span exactly where
 * `findMatchingBracket` closes it, and `forEachMatch` keeps its own position,
 * so a regex shared at module level carries nothing between two drives.
 */

import { describe, expect, test } from "vitest";
import { literalTextEnd } from "../../src/js/cursor.js";
import {
	findMatchingBracket,
	opensMemberAccess,
	closingQuote,
	splitTopLevelArgs,
	walkCode,
} from "../../src/js/scan.js";
import { forEachMatch } from "../../src/scanner/regex-drive.js";
import { classesOf } from "../helpers/candidates.js";

/** The walk as text: each code run as written, each quoted literal in «», each template run in ‹›. */
function split(source: string): string[] {
	const parts: string[] = [];
	walkCode(source, {
		code: (start, end) => parts.push(source.slice(start, end)),
		quoted: (open, close) => parts.push(`«${source.slice(open, close + 1)}»`),
		template: (start, end, terminated) =>
			parts.push(`‹${source.slice(start, end)}›${terminated ? "" : "…"}`),
	});
	return parts;
}

describe("walkCode", () => {
	test("separates code from string literals", () => {
		expect(split(`cn({ flex: on, "p-4": x }, 'hover:underline')`)).toEqual([
			"cn({ flex: on, ",
			'«"p-4"»',
			": x }, ",
			"«'hover:underline'»",
			")",
		]);
	});

	test("a comment is neither code nor a literal", () => {
		expect(split("a /* hover: x */ b // focus: y\nc")).toEqual(["a ", " b ", "c"]);
		// A line comment ends at any line terminator, as a literal does: a file
		// whose lines end in a carriage return keeps its next line.
		for (const terminator of ["\r", "\r\n", "\u2028", "\u2029"]) {
			expect(split(`a // focus: y${terminator}"p-2"`), JSON.stringify(terminator)).toEqual([
				"a ",
				`«"p-2"»`,
			]);
		}
	});

	test("a template's text runs, and its interpolations as code between them", () => {
		// Assembled so the interpolation is data, not a template placeholder.
		expect(split(`\`gap-2 $\{cn({ grid: on ? 'a' : 'b' })} p-4\``)).toEqual([
			"‹gap-2 ›",
			"cn({ grid: on ? ",
			"«'a'»",
			" : ",
			"«'b'»",
			" })",
			"‹ p-4›",
		]);
		// A tail the input cut off is reported as such.
		expect(split(`\`p-2 $\{on} m`)).toEqual(["‹p-2 ›", "on", "‹ m›…"]);
	});

	test("an escaped quote does not end a literal, and an unterminated one runs to the end", () => {
		expect(split(`x("it\\"s: fine") y`)).toEqual(["x(", `«"it\\"s: fine"»`, ") y"]);
		expect(split(`x("open: `)).toEqual(["x(", `«"open: »`]);
	});

	test("a quote that does not close on its line ends there, and the next line is code", () => {
		// An apostrophe in text the walk was handed took the rest of the file
		// into one string; JavaScript ends the literal at the line terminator.
		expect(split(`a('it\nb("p-2")`)).toEqual(["a(", "«'it»", "\nb(", `«"p-2"»`, ")"]);
		for (const terminator of ["\r", "\u2028", "\u2029"]) {
			expect(split(`'a${terminator}b`)).toEqual(["«'a»", `${terminator}b`]);
		}
		// A backslash before the break continues the literal, CRLF included.
		expect(split(`'a\\\nb' c`)).toEqual(["«'a\\\nb'»", " c"]);
		expect(split(`'a\\\r\nb' c`)).toEqual(["«'a\\\r\nb'»", " c"]);
		// A template spans lines.
		expect(split("`a\nb` c")).toEqual(["‹a\nb›", " c"]);
	});

	test("a regular expression is neither code nor a literal, and its quote opens nothing", () => {
		expect(split(`const r = /'/; f("p-2")`)).toEqual(["const r = ", "; f(", `«"p-2"»`, ")"]);
		expect(split(`x = /[/"]/g.test(s)`)).toEqual(["x = ", "g.test(s)"]);
		// After an operand a `/` divides.
		expect(split(`a / b / "c"`)).toEqual(["a / b / ", `«"c"»`]);
		expect(split(`(a) / 2, x[0] / "y"`)).toEqual(["(a) / 2, x[0] / ", `«"y"»`]);
	});
});

describe("template nesting", () => {
	const nested = (depth: number) => `${"`a${".repeat(depth)}x${"}`".repeat(depth)}`;

	test("is walked on a stack, however deep, by every walker", () => {
		const source = `cn(${nested(3_000)})`;
		expect(split(source).length).toBeGreaterThan(0);
		expect(splitTopLevelArgs(source)).toHaveLength(1);
		expect(findMatchingBracket(source, 2)).toBe(source.length - 1);
	});

	test("does not cost a helper call its file", () => {
		const content = `const a = cn(${nested(3_000)}, "flex");`;
		expect(classesOf("a.ts", content)).toContain("flex");
	});
});

describe("where a regular expression opens, and a bracket reads a property", () => {
	test("a regular expression opens where an operand is expected, and only there", () => {
		// `/'/` read as a regular expression holds a quote that opens nothing; read
		// as a division, its `'` opens a literal.
		const opensAt = (before: string) => !split(`${before}/'/`).some((part) => part.startsWith("«"));
		for (const before of ["", "(", "x = ", "a, ", "return ", "typeof ", "case ", "!", "&& ", "{"]) {
			expect(opensAt(before), JSON.stringify(before)).toBe(true);
		}
		for (const before of ["a", "x.return", "f()", "a[0]", "}", "1", "this"]) {
			expect(opensAt(before), before).toBe(false);
		}
	});

	test("a bracket reads a property after an operand, and opens an array elsewhere", () => {
		const readsAt = (source: string) => opensMemberAccess(source, source.lastIndexOf("["));
		for (const source of [
			'styles["a"]',
			"f()[0]",
			"a[0][1]",
			'"ab"[0]',
			"row?.[k]",
			"x.return [0]",
		]) {
			expect(readsAt(source), source).toBe(true);
		}
		for (const source of [
			'["a"]',
			'cn(["a"])',
			'on && ["a"]',
			"return [a]",
			"{ [k]: v }",
			"a, [b]",
		]) {
			expect(readsAt(source), source).toBe(false);
		}
	});

	test("a regular expression closes on its line, outside a class, past an escape", () => {
		/** Where the walk reports the first code after `source`'s leading `/`: past the expression, or at it when it is none. */
		const codeFrom = (source: string) => {
			let first = -1;
			walkCode(source, {
				code: (start) => {
					if (first === -1) first = start;
				},
			});
			return first;
		};
		expect(codeFrom("/a/ x")).toBe(3);
		expect(codeFrom("/[/]a/ x")).toBe(6);
		expect(codeFrom("/a\\/b/ x")).toBe(6);
		expect(codeFrom("/a\nb/")).toBe(0);
		expect(codeFrom("/a")).toBe(0);
	});
});

// ---------------------------------------------------------------------------
// The other readers are written on the same walker
// ---------------------------------------------------------------------------

describe("closingQuote and literalTextEnd", () => {
	test("closes each kind of quote, escapes and interpolations included", () => {
		expect(closingQuote(`"a\\"b" c`, 0)).toBe(5);
		expect(closingQuote(`'a' b`, 0)).toBe(2);
		// A backtick inside an interpolation closes nothing.
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		const template = "`a ${`b`} c` d";
		expect(closingQuote(template, 0)).toBe(template.lastIndexOf("`"));
	});

	test("a literal its line or the input ends first closes nowhere, and says where it stopped", () => {
		for (const [source, stopped] of [
			[`"open`, 5],
			[`"open\nnext"`, 5],
			[`"\n"`, 1],
			[`"a\\"`, 4],
			[`"`, 1],
		] as const) {
			expect(closingQuote(source, 0), source).toBe(-1);
			expect(literalTextEnd(source, 0), source).toBe(stopped);
		}
		expect(closingQuote("`open", 0)).toBe(-1);
	});

	test("closes nothing past its bound", () => {
		expect(closingQuote(`"ab"`, 0, 3)).toBe(-1);
		expect(closingQuote(`"ab"`, 0, 4)).toBe(3);
		expect(literalTextEnd(`"ab"`, 0, 2)).toBe(2);
	});
});

describe("findMatchingBracket", () => {
	test("skips brackets inside literals, comments and regular expressions", () => {
		const source = `(a, ")", /* ) */ // )\n [b], /)/)`;
		expect(findMatchingBracket(source, 0)).toBe(source.length - 1);
		expect(findMatchingBracket("(open", 0)).toBe(-1);
		expect(findMatchingBracket("x", 0)).toBe(-1);
	});

	test("walks a template nested in its interpolations on its own stack, however deep", () => {
		const depth = 20_000;
		const nested = `(${"`$".repeat(depth).replaceAll("$", "${")}x${"}`".repeat(depth)})`;
		expect(findMatchingBracket(nested, 0)).toBe(nested.length - 1);
		// A backtick in an interpolation opens a template; one in its text closes it.
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		expect(findMatchingBracket("(`a ${`)`} )` )", 0)).toBe(14);
	});

	test("closes nothing past its bound", () => {
		expect(findMatchingBracket("(a) b", 0, 2)).toBe(-1);
		expect(findMatchingBracket("(a) b", 0, 3)).toBe(2);
	});
});

/** Each top-level part of `source`, as its text. */
function parts(source: string): string[] {
	return splitTopLevelArgs(source).map(({ start, end }) => source.slice(start, end));
}

describe("splitTopLevelArgs", () => {
	test("splits at top-level commas only, with each part's offset", () => {
		const source = ` "a, b", [c, d], { e: f }, \`g,\${h}\` `;
		expect(splitTopLevelArgs(source)).toEqual([
			{ start: 1, end: 7 },
			{ start: 9, end: 15 },
			{ start: 17, end: 25 },
			{ start: 27, end: 35 },
		]);
		expect(splitTopLevelArgs(`  `)).toEqual([]);
	});

	test("splits where findMatchingBracket matches", () => {
		const source = "a, [b), c], d";
		expect(findMatchingBracket(source, 3)).toBe(source.indexOf("]"));
		expect(parts(source)).toEqual(["a", "[b), c]", "d"]);
	});

	test("takes the rest of the input into a bracket that never closes, and ignores a stray closer", () => {
		expect(parts("a, [b, c")).toEqual(["a", "[b, c"]);
		expect(parts("a, (b, c")).toEqual(["a", "(b, c"]);
		expect(parts("a), b")).toEqual(["a)", "b"]);
	});

	test("reads a literal and a comment as no code", () => {
		// The comment stays in its part: a part is the text between two commas,
		// and what to make of a comment is the reader's decision.
		expect(parts(`a /* , */, b`)).toEqual(["a /* , */", "b"]);
		const template = "`e $" + "{f, g}`";
		expect(parts(`"a, b", /* c, ( */ d, ${template}`)).toEqual([
			`"a, b"`,
			"/* c, ( */ d",
			template,
		]);
	});

	test("a template literal is opaque: a comma operator in an interpolation splits nothing", () => {
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		const source = "`m-1 ${a, b}`, c";
		expect(splitTopLevelArgs(source)).toEqual([
			{ start: 0, end: 13 },
			{ start: 15, end: 16 },
		]);
	});
});

describe("forEachMatch", () => {
	const WORD = /\w+/g;

	test("starts every drive at the start, whatever another left behind", () => {
		WORD.lastIndex = 5;
		const seen: string[] = [];
		forEachMatch(WORD, "ab cd", (match) => {
			seen.push(match[0]);
			return undefined;
		});
		expect(seen).toEqual(["ab", "cd"]);
	});

	test("is not moved by a drive of the same regex nested in its visit", () => {
		const outer: string[] = [];
		forEachMatch(WORD, "ab cd ef", (match) => {
			outer.push(match[0]);
			forEachMatch(WORD, "xyz", () => undefined);
			return undefined;
		});
		expect(outer).toEqual(["ab", "cd", "ef"]);
	});

	test("resumes where a visit says, and steps past an empty match", () => {
		const seen: string[] = [];
		forEachMatch(WORD, "ab cd ef", (match) => {
			seen.push(match[0]);
			return match.index === 0 ? 6 : undefined;
		});
		expect(seen).toEqual(["ab", "ef"]);

		const empties: number[] = [];
		forEachMatch(/x*/g, "ab", (match) => {
			empties.push(match.index);
			return undefined;
		});
		expect(empties).toEqual([0, 1, 2]);
	});
});
