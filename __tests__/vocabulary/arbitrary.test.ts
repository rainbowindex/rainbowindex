/**
 * Reading an arbitrary value (vocabulary/arbitrary.ts, vocabulary/rule-text.ts).
 * A type hint (`[length:1px]`, `(color:--x)`) comes off the value in one place,
 * `arbitraryParts`, so the parser and `ri()`'s split agree on every spelling of
 * it; and a value that is empty, or does not close a delimiter it opens, is no
 * value — whichever surface reaches the resolver, a scanned file, `@apply` or
 * `safelist()`.
 */

import { describe, expect, it, test } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { arbitraryParts, headOf, isUnreadable } from "../../src/vocabulary/arbitrary.js";
import {
	bracketText,
	decodeArbitraryValue,
	MAX_ARBITRARY_VALUE_LENGTH,
	readBracketAfterSlash,
} from "../../src/vocabulary/rule-text.js";
import { declsOf } from "../helpers/resolve.js";
import { emits, emitted, rows } from "../helpers/rows.js";
import { compileClasses } from "../helpers/rules.js";

describe("decoding", () => {
	test.each([
		["foo_bar", "foo bar"],
		["foo\\_bar", "foo_bar"],
		["a_b\\_c_d", "a b_c d"],
		["", ""],
		// A var()'s name keeps its underscore; its fallback is decoded.
		["var(--a_b,_1px_2px)", "var(--a_b, 1px 2px)"],
		["var(--a\\_b)", "var(--a_b)"],
		// A function name is matched in any ASCII case, as CSS matches one.
		["VAR(--a_b,_1px)", "VAR(--a_b, 1px)"],
		// Every value is read through the operator spacer, which spaces inside a
		// math call and leaves a value with none alone: `rem` in `1.5rem` is a unit.
		["calc(1px+2px)", "calc(1px + 2px)"],
		["1.5rem", "1.5rem"],
	])("reads %j as %j", (value, decoded) => {
		expect(decodeArbitraryValue(value)).toBe(decoded);
	});
});

describe("a type hint", () => {
	it("comes off the value past a modifier too, and the split keeps it", () => {
		expect(parseUtility("bg-[foo:x]/50")).toMatchObject({
			utility: "bg",
			value: "[x]/50",
			parts: { hint: "foo", written: "x", modifier: "50", empty: false },
		});
	});

	it("is the same hint to the merge's split", () => {
		expect(arbitraryParts("[foo:x]/50")).toEqual({
			hint: "foo",
			written: "x",
			modifier: "50",
			empty: false,
		});
	});

	it("is the same hint to the parser's bracket reader, in both spellings", () => {
		expect(parseUtility("bg-[foo:x]")).toMatchObject({
			value: "[x]",
			parts: { hint: "foo", written: "x", modifier: null, empty: false },
		});
		expect(parseUtility("bg-(foo:--x)")).toMatchObject({
			value: "[var(--x)]",
			parts: { hint: "foo" },
		});
	});

	it("is not the rule text's to read", () => {
		// The parser took the hint a class writes off its value, and what is left
		// is the value, colons and all.
		expect(bracketText("[foo:x]")).toBe("foo:x");
		expect(bracketText("['a:b']")).toBe("'a:b'");
	});

	it("that names no type is unreadable to the merge's split; one that names a type is read", () => {
		// That such a class compiles to nothing on every root, in every spelling,
		// is held in utilities/arbitrary.test.ts ("what no root reads").
		expect(isUnreadable(headOf("[foo:x]/50"))).toBe(true);
		expect(declsOf("bg-[color:red]/50")).toEqual({
			"background-color": "color-mix(in oklab, red 50%, transparent)",
		});
	});

	it("is refused on a modifier's bracket, which no modifier carries", () => {
		expect(readBracketAfterSlash("[length:50%]")).toBeNull();
		expect(readBracketAfterSlash("[50%]")).toBe("50%");
		expect(readBracketAfterSlash("[50%;color:red]")).toBeNull();
	});
});

/**
 * An empty bracket, or one that does not close what it opens, is no value. A
 * class carrying one emitted `padding: ;` or `padding: --x:(;`, which no CSS
 * parser reads, so one such class anywhere in a scanned file failed the whole
 * stylesheet rather than itself. Delimiters that do close — inside quotes too —
 * are kept. That every root refuses such a value is held once, over the whole
 * dispatch, in utilities/arbitrary.test.ts ("what no root reads").
 */
describe("a value that does not close its delimiters", () => {
	test.each(["[]", "[--x:(]", "[calc(1px]", "[a)]", "[[1px]", "['abc]"])(
		"%s is no value",
		(value) => {
			expect(bracketText(value)).toBeNull();
		},
	);

	// A value whose delimiters close is kept.
	emits([
		["w-[calc(1px_+_2px)]", { width: "calc(1px + 2px)" }],
		["w-[var(--a,_calc(1px))]", { width: "var(--a, calc(1px))" }],
		["w-[calc((1px))]", { width: "calc((1px))" }],
	]);

	// Every family reads its bracket through the same reading: the colour, the
	// gradient, the weight, the shadow and the arbitrary property each emit
	// nothing for an unclosed value and one rule once it closes.
	test.each([
		["bg-[rgb(0_0_0]", "bg-[rgb(0_0_0)]"],
		["text-[rgb(0_0_0]", "text-[rgb(0_0_0)]"],
		["border-[rgb(0_0_0]", "border-[rgb(0_0_0)]"],
		["fill-[a(]", "fill-[a()]"],
		["from-[a(]", "from-[a()]"],
		["via-[calc(1px]", "via-[calc(1px)]"],
		["to-[(]", "to-[()]"],
		["bg-linear-[rgb(]", "bg-linear-[rgb()]"],
		["bg-conic-[a(]", "bg-conic-[a()]"],
		["bg-radial-[a(]", "bg-radial-[a()]"],
		["bg-linear-45/[in_(]", "bg-linear-45/[in_()]"],
		["font-[(]", "font-[()]"],
		["decoration-[(]", "decoration-[()]"],
		["shadow-[0_0_rgb(0_0_0]", "shadow-[0_0_rgb(0_0_0)]"],
		["[width:rgb(0_0_0]", "[width:rgb(0_0_0)]"],
		["bg-ink/[calc(1px]", "bg-ink/[calc(1px)]"],
	])("%s compiles to nothing where %s compiles to one rule", (open, closed) => {
		expect(compileClasses([open]).rules).toEqual([]);
		expect(compileClasses([closed]).rules).toHaveLength(1);
	});
});

/**
 * A value holding `;`, `{` or `}` — or a fullwidth or small form NFKC folds
 * into one — is refused whole (`refusalOf`): the class compiles to nothing, and
 * says so (RI-1002), on every root (utilities/arbitrary.test.ts, "what no root
 * reads"). Stripping the character instead wrote a value nobody wrote,
 * `20pxcolor:red`.
 */
describe("a value written to break out of its declaration", () => {
	it("leaves a confusable NFKC does not fold into structure in the value", () => {
		// U+FE5D is a tortoise-shell bracket, which NFKC reads as U+3014.
		expect(emitted("p-[20px﹝*]")).toEqual([["padding", "20px〔*"]]);
	});
});

/**
 * A vector — `expression(`, `-moz-binding:`, a `javascript:` or `data:` URL — is
 * refused whole, read with its escapes resolved and its underscores decoded, so
 * no spelling of one reaches a declaration and nothing is taken out of a value to
 * re-form one. Control and line-separator characters go, and what is left is read
 * again.
 */
/** What no declaration may carry: an expression or binding, a script or data URL, an at-rule, a control character. */
const INJECTED =
	/expression\s*\(|-moz-binding|javascript:|data:|@import|@charset|@keyframes|\p{Cc}/iu;

describe("a value written to inject what is not CSS", () => {
	test.each([
		"w-[expression(alert(1))]",
		"w-[EXPRESSION(alert(1))]",
		"w-[expression  (alert(1))]",
		"w-[expression（alert(1)）]",
		"w-[\\65xpression(alert(1))]",
		"w-[\\45xpression(alert(1))]",
		"w-[\\000065xpression(alert(1))]",
		"w-[\\65 xpression(alert(1))]",
		"w-[\\65\\78pression(alert(1))]",
		"[background:-moz-binding:url(evil)]",
		"bg-[url(javascript:alert(1))]",
		"bg-[url(java\\73_cript:alert(1))]",
		"bg-[url(data:text/html,<script>alert(1)</script>)]",
		"bg-[url(DATA:text/html,<script>alert(1)</script>)]",
		// Every `data:` URL, not only HTML: an image one is a vector to some reader too.
		"bg-[url(data:image/png,abc)]",
		"[--x:url(javascript:alert(1))]",
	])("refuses %s, and says why", (cls) => {
		expect(compileClasses([cls])).toMatchObject({
			rules: [],
			codes: ["RI-1002"],
			warnings: [expect.stringContaining("expression()")],
		});
	});

	rows(
		[
			["p-[20px\x00\x01\x1f]", [["padding", "20px"]]],
			["p-[20px  ]", [["padding", "20px  "]]],
			// A plain value is left as written.
			["bg-[url('image.png')]", [["background-image", "url('image.png')"]]],
			["content-['\\2014']", [["content", "'\\2014'"]]],
		],
		(cls, declared) => {
			expect(emitted(cls)).toEqual(declared);
			const written = (emitted(cls) ?? []).map(([property, value]) => `${property}: ${value}`);
			expect(written.join("; ")).not.toMatch(INJECTED);
		},
	);

	// The value's limit, `MAX_ARBITRARY_VALUE_LENGTH`: the length of what
	// the brackets hold, past which a value is refused rather than written into
	// the output. (An empty one is refused on every root in
	// utilities/arbitrary.test.ts.)
	it("refuses a value longer than the limit: the class compiles to nothing", () => {
		const cls = `p-[${"a".repeat(MAX_ARBITRARY_VALUE_LENGTH + 1)}]`;
		expect(compileClasses([cls])).toMatchObject({ rules: [], codes: [] });
	});

	it("keeps a value as long as the limit", () => {
		const value = "a".repeat(MAX_ARBITRARY_VALUE_LENGTH);
		expect(emitted(`p-[${value}]`)).toEqual([["padding", value]]);
	});
});

/**
 * An at-keyword — `@import`, `@charset`, any `@` that opens a name — is where a
 * rule of its own starts, so a value holding one is no value: it is refused
 * whole, the class compiles to nothing and says so (RI-1002), as for
 * `;` (utilities/arbitrary.test.ts, "what no root reads"). Stripping the
 * keyword instead wrote what was left: `bg-[@import url('evil.css')]` compiled
 * to `background-color: url('evil.css')`. CSS reads none in a quoted string or
 * an unquoted `url()`, so a `@` there is text, and stays.
 */
describe("a value holding an at-rule", () => {
	test.each([
		"bg-[@import url('evil.css')]",
		"bg-[@import_url('evil.css')]",
		"bg-[@IMPORT_url(evil.css)]",
		"bg-[@charset 'utf-7']",
		"bg-[@namespace_svg_url(http://www.w3.org/2000/svg)]",
		"bg-[@keyframes evil]",
		"bg-[@media_print]",
		// After a word, a space, a paren: an at-keyword wherever CSS reads one.
		"bg-[red@import_url(a)]",
		"bg-[red_@import_url(a)]",
		"bg-[var(--x,@import)]",
		// A fullwidth `＠`, which NFKC folds into `@`, is the `@` it would become.
		"bg-[＠import_url(a)]",
	])("refuses %s: the class compiles to nothing, with RI-1002", (cls) => {
		expect(bracketText(cls.slice(cls.indexOf("[")))).toBeNull();
		expect(compileClasses([cls])).toMatchObject({
			rules: [],
			codes: ["RI-1002"],
			warnings: [expect.stringContaining("holds an at-rule keyword")],
		});
	});

	emits({
		"content-['@']": { content: "'@'" },
		"content-['Follow_@rainbowindex']": { content: "'Follow @rainbowindex'" },
		"content-['@import']": { content: "'@import'" },
		"bg-[url(/img/@2x.png)]": { "background-image": "url(/img/@2x.png)" },
	});

	it("leaves an `@` that opens no name, which is a character and not a keyword", () => {
		expect(bracketText("[a_@_b]")).toBe("a @ b");
		expect(bracketText("[@1px]")).toBe("@1px");
		expect(bracketText("[@_x]")).toBe("@ x");
		// An escaped underscore is one CSS reads, and it opens a name.
		expect(bracketText("[@\\_x]")).toBeNull();
	});
});
