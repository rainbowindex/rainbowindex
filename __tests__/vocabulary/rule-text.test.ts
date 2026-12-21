/**
 * The text a class writes into a rule (vocabulary/rule-text.ts). `ruleText`
 * reads it once for each place it lands — capped, cleaned, decoded, then
 * refused — and answers the text the rule takes or why it takes none;
 * `bracketText` and `readBracketAfterSlash` take a token's delimiters off
 * first; `refusalOfWritten` is the refusal RI-1002 names. Then the engine, which
 * writes the text a rule takes and nothing in place of what it refuses.
 */

import { describe, expect, test } from "vitest";
import {
	bracketText,
	encodeArbitraryValue,
	MAX_ARBITRARY_VALUE_LENGTH,
	type NoRuleText,
	type Refusal,
	readBracketAfterSlash,
	refusalOfWritten,
	type RuleTextKind,
	ruleText,
} from "../../src/vocabulary/rule-text.js";
import { emits } from "../helpers/engine/emits.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { themeOf } from "../helpers/engine/theme.js";

/** One row of what a place takes: the text as written, the text the rule takes, and why it takes none. */
type Takes = readonly [written: string, text: string | null, refused: NoRuleText | null];

/** One test per row: `ruleText(written, kind)` is the row's text, or the row's reason for none. */
function takes(kind: RuleTextKind, table: readonly Takes[]): void {
	test.each(table)(`%j is taken as %j, refused for %j`, (written, text, refused) => {
		expect(ruleText(written, kind)).toEqual({ text, refused });
	});
}

const MAX = MAX_ARBITRARY_VALUE_LENGTH;
const long = (length: number): string => "a".repeat(length);

/** Selector text `length` long, past which the `calc()` decoding spaces grows by two. */
const spaced = (length: number): string => {
	const tail = ":is(calc(1px+2px))";
	return `.${long(length - tail.length - 1)}${tail}`;
};

describe("a declaration's value", () => {
	takes("value", [
		// Each `_` is a space, and an escaped one an underscore.
		["foo_bar", "foo bar", null],
		["foo\\_bar", "foo_bar", null],
		["a_b\\_c_d", "a b_c d", null],
		["1px_2px", "1px 2px", null],
		// A var()'s name keeps its underscore, its function name matched in any
		// ASCII case as CSS matches one; its fallback is decoded.
		["var(--a_b,_1px_2px)", "var(--a_b, 1px 2px)", null],
		["var(--a\\_b)", "var(--a_b)", null],
		["VAR(--a_b,_1px)", "VAR(--a_b, 1px)", null],
		// The operator spacer spaces inside a math call and leaves a value with
		// none alone: `rem` in `1.5rem` is a unit.
		["calc(1px+2px)", "calc(1px + 2px)", null],
		["calc(1px+(2px))", "calc(1px + (2px))", null],
		["1.5rem", "1.5rem", null],
		["a b", "a b", null],
		// Cleaned: a control character goes and a confusable is folded, so one
		// NFKC folds into no structure stays.
		["\u0001red", "red", null],
		["20px\x00\x01\x1f", "20px", null],
		["ｒed", "red", null],
		["20px﹝*", "20px〔*", null],
		// A string is text: a delimiter, a vector's name or an escape in one.
		["'('", "'('", null],
		["'expression(1)'", "'expression(1)'", null],
		["'-moz-binding:x'", "'-moz-binding:x'", null],
		["'\\f101'", "'\\f101'", null],
		// `\73c` is one escape, U+073C, so CSS reads no scheme in this one.
		["url(java\\73cript:alert(1))", "url(java\\73cript:alert(1))", null],
		// An `@` in a URL, or one that opens no name, is a character.
		["url(/img/@2x.png)", "url(/img/@2x.png)", null],
		["a_@_b", "a @ b", null],
		["@1px", "@1px", null],
		["@_x", "@ x", null],
		[long(MAX), long(MAX), null],
		["a;b", null, "structure"],
		["(", null, "unclosed"],
		["--x:(", null, "unclosed"],
		["calc(1px", null, "unclosed"],
		["rgb(0_0_0", null, "unclosed"],
		["a)", null, "unclosed"],
		["[1px", null, "unclosed"],
		["'abc", null, "unclosed"],
		["'(", null, "unclosed"],
		// Refused as written: taking `expression(` out would re-form one.
		["expexpression(ression(1)", null, "unclosed"],
		["@import", null, "at-rule"],
		// An escaped underscore is one CSS reads, and it opens a name.
		["@\\_x", null, "at-rule"],
		["expression(1)", null, "vector"],
		// A vector spelled through what decoding turns into a space, or through an escape.
		["expression_(alert(1))", null, "vector"],
		["url(_javascript:alert(1))", null, "vector"],
		["url('_javascript:alert(1)')", null, "vector"],
		["url(_data:text/html,x)", null, "vector"],
		["url('java\\73_cript:alert(1)')", null, "vector"],
		["", null, "empty"],
		["\u0001", null, "empty"],
		[long(MAX + 1), null, "too-long"],
	]);
});

describe("a value after a slash", () => {
	takes("slash-value", [
		["50%", "50%", null],
		["a_b", "a b", null],
		// An alpha or a length has to read as written: text cleaning would change is refused.
		["\u000150%", null, "unclean"],
		["５０%", null, "unclean"],
		["50%;color:red", null, "structure"],
		["@import", null, "at-rule"],
		["", null, "empty"],
	]);
});

describe("a bracket variant's selector", () => {
	takes("selector", [
		[".a_.b", ".a .b", null],
		["&:hover", "&:hover", null],
		["\\_x", "_x", null],
		// Selector text may be an at-rule, so an at-rule or a vector passes here,
		// to be answered later or not at all.
		["@media(min-width:40rem)", "@media(min-width:40rem)", null],
		["@import_url(x)", "@import url(x)", null],
		[".a:has(@x)", ".a:has(@x)", null],
		["[data-x=url(javascript:x)]", "[data-x=url(javascript:x)]", null],
		[".a:is(expression(1))", ".a:is(expression(1))", null],
		// Kept as written, and refused for what it holds once folded.
		[".a\u0001b", ".a\u0001b", null],
		[".a b", ".a b", null],
		[".a\\(", ".a\\(", null],
		[".a;b", null, "structure"],
		[".a{", null, "structure"],
		[".a；b", null, "structure"],
		[".a﹔b", null, "structure"],
		["(.a", null, "unclosed"],
		[".a)", null, "unclosed"],
		["[x='a]", null, "unclosed"],
		[".a\\\u0001(", null, "unclosed"],
		["", null, "empty"],
		[long(MAX), long(MAX), null],
		[long(MAX + 1), null, "too-long"],
		// Repeated in every rule that uses it, so the decoded text is capped too.
		[spaced(MAX - 2), spaced(MAX - 2).replace("1px+2px", "1px + 2px"), null],
		[spaced(MAX), null, "too-long"],
	]);
});

describe("a @custom declaration's selector", () => {
	takes("declared-selector", [
		// CSS the author wrote: nothing decoded, so an underscore is an underscore.
		["&[data-state=my_value]", "&[data-state=my_value]", null],
		["@media (hover: hover)", "@media (hover: hover)", null],
		["@import url(x)", "@import url(x)", null],
		["&:is(url(javascript:x))", "&:is(url(javascript:x))", null],
		["&\u0001", "&\u0001", null],
		// Its length is the declaration's to cap (RI-1016).
		[long(600), long(600), null],
		["a；b", null, "structure"],
		["&:is(.a", null, "unclosed"],
		["", null, "empty"],
	]);
});

describe("a functional utility's bare suffix", () => {
	takes("suffix", [
		["4", "4", null],
		// Written as is, with no cap.
		["a_b", "a_b", null],
		["ａ", "ａ", null],
		["[2px_4px]", "[2px_4px]", null],
		[long(600), long(600), null],
		["a；b", null, "structure"],
		["rgb(0", null, "unclosed"],
		["(", null, "unclosed"],
		["'x", null, "unclosed"],
		["@import", null, "at-rule"],
		["url(javascript:x)", null, "vector"],
		["expression(1)", null, "vector"],
	]);
});

describe("the refusal RI-1002 names", () => {
	test.each<[string, Refusal | null]>([
		// Each character that ends a declaration or a rule, and each form NFKC folds
		// into one, which is the structure it becomes.
		...[";", "{", "}", "；", "｛", "｝", "﹔", "﹛", "﹜"].map(
			(character) => [`[a${character}b]`, "structure"] as [string, Refusal],
		),
		["[(]", "unclosed"],
		["[@import]", "at-rule"],
		["[expression(1)]", "vector"],
		// The first that holds, in the order structure, unclosed, at-rule, vector.
		["[a;@import]", "structure"],
		["[@import_(]", "unclosed"],
		// Read cleaned, and at any length.
		["[a\u0001;b]", "structure"],
		[`[${long(600)};]`, "structure"],
		["[1px]", null],
		["", null],
	])("reads %j as refused for %j", (written, refusal) => {
		expect(refusalOfWritten(written)).toBe(refusal);
	});
});

describe("a bracket's text", () => {
	test.each<[string, string | null]>([
		["[1px_2px]", "1px 2px"],
		// The parser took a type hint off already: what is left is the value, colons and all.
		["[foo:x]", "foo:x"],
		["['a:b']", "'a:b'"],
		["[]", null],
		["[a;b]", null],
		// Not one bracket: a value and a modifier, or no bracket at all.
		["[3px]/[7]", null],
		["3px", null],
	])("bracketText reads %j as %j", (token, text) => {
		expect(bracketText(token)).toBe(text);
	});

	test.each<[string, string | null]>([
		["[50%]", "50%"],
		["[a_b]", "a b"],
		// A modifier carries no hint, and no modifier of its own.
		["[length:50%]", null],
		["[50%]/7", null],
		["[５０%]", null],
		["[50%;color:red]", null],
		["[@import]", null],
		["[]", null],
		["50%", null],
	])("readBracketAfterSlash reads %j as %j", (token, text) => {
		expect(readBracketAfterSlash(token)).toBe(text);
	});
});

describe("a value spelled as an arbitrary value", () => {
	test.each([
		["a b", "a_b"],
		["a_b", "a\\_b"],
		["var(--a_b, 1px)", "var(--a\\_b,_1px)"],
		["calc(1px + 2px)", "calc(1px_+_2px)"],
	])("%j is spelled %j, which a value reads back as it", (value, spelled) => {
		expect(encodeArbitraryValue(value)).toBe(spelled);
		expect(ruleText(spelled, "value")).toEqual({ text: value, refused: null });
	});
});

/** What RI-1002 says of a class refused for what its text holds. */
const SAYS: Readonly<Record<Exclude<Refusal, "unclosed">, string>> = {
	structure: "which end a declaration or a rule",
	"at-rule": "holds an at-rule keyword",
	vector: "`expression()`",
};

describe("a class whose text is refused", () => {
	test.each<[string, Exclude<Refusal, "unclosed">]>([
		["p-[a；b]", "structure"],
		["from-(length:a;color:red)", "structure"],
		["w-[expression(alert(1))]", "vector"],
		["w-[EXPRESSION(alert(1))]", "vector"],
		["w-[expression  (alert(1))]", "vector"],
		["w-[expression（alert(1)）]", "vector"],
		["w-[expression_(alert(1))]", "vector"],
		["w-[\\65xpression(alert(1))]", "vector"],
		["w-[\\45xpression(alert(1))]", "vector"],
		["w-[\\000065xpression(alert(1))]", "vector"],
		["w-[\\65 xpression(alert(1))]", "vector"],
		["w-[\\65\\78pression(alert(1))]", "vector"],
		["[background:-moz-binding:url(evil)]", "vector"],
		["[background:-moz-binding_:url(evil)]", "vector"],
		["bg-[url(javascript:alert(1))]", "vector"],
		["bg-[url(_javascript:alert(1))]", "vector"],
		["bg-[url('_javascript:alert(1)')]", "vector"],
		["bg-[url(java\\73_cript:alert(1))]", "vector"],
		["bg-[url('java\\73_cript:alert(1)')]", "vector"],
		["bg-[url(data:text/html,<script>alert(1)</script>)]", "vector"],
		["bg-[url(DATA:text/html,<script>alert(1)</script>)]", "vector"],
		["bg-[url(_data:text/html,x)]", "vector"],
		// Every `data:` URL, not only HTML: an image one is a vector to some reader too.
		["bg-[url(data:image/png,abc)]", "vector"],
		["[--x:url(javascript:alert(1))]", "vector"],
		// Stripping the keyword instead wrote what was left: `bg-[@import url('evil.css')]`
		// compiled to `background-color: url('evil.css')`.
		["bg-[@import url('evil.css')]", "at-rule"],
		["bg-[@import_url('evil.css')]", "at-rule"],
		["bg-[@IMPORT_url(evil.css)]", "at-rule"],
		["bg-[@charset 'utf-7']", "at-rule"],
		["bg-[@namespace_svg_url(http://www.w3.org/2000/svg)]", "at-rule"],
		["bg-[@keyframes evil]", "at-rule"],
		["bg-[@media_print]", "at-rule"],
		// After a word, a space, a paren: an at-keyword wherever CSS reads one.
		["bg-[red@import_url(a)]", "at-rule"],
		["bg-[red_@import_url(a)]", "at-rule"],
		["bg-[var(--x,@import)]", "at-rule"],
		["bg-[＠import_url(a)]", "at-rule"],
	])("%s compiles to nothing, and RI-1002 says it holds %s", (cls, refusal) => {
		expect(compileClasses([cls])).toMatchObject({
			rules: [],
			codes: ["RI-1002"],
			warnings: [expect.stringContaining(SAYS[refusal])],
		});
	});

	// Every family reads its bracket through `ruleText`: the colour, the
	// gradient, the weight, the shadow and the arbitrary property each emit
	// nothing for a value left open and one rule once it closes.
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

	test.each([
		"from-(length:calc(1px)",
		"to-(length:1px)",
		"via-(length:--x}a{color:red)",
		"mask-t-from-(length:a;b)",
		"mask-l-from-(--x;color:red)",
		"mask-l-from-(foo)",
		"[width:expexpression(ression(1)]",
		"w-[expexpexpression(ression(ression(1)]",
	])("%s writes nothing", (cls) => {
		expect(compileClasses([cls]).rules).toEqual([]);
	});

	test("one past the cap writes nothing, and says nothing", () => {
		expect(compileClasses([`p-[${long(MAX + 1)}]`])).toMatchObject({ rules: [], codes: [] });
	});
});

describe("a class whose text is taken", () => {
	emits([
		["w-[calc(1px_+_2px)]", { width: "calc(1px + 2px)" }],
		["w-[var(--a,_calc(1px))]", { width: "var(--a, calc(1px))" }],
		["w-[calc((1px))]", { width: "calc((1px))" }],
		["p-[20px\x00\x01\x1f]", { padding: "20px" }],
		["p-[20px  ]", { padding: "20px  " }],
		["p-[20px﹝*]", { padding: "20px〔*" }],
		[`p-[${long(MAX)}]`, { padding: long(MAX) }],
		["bg-[url('image.png')]", { "background-image": "url('image.png')" }],
		["bg-[url(/img/@2x.png)]", { "background-image": "url(/img/@2x.png)" }],
		["bg-[url(java\\73cript:alert(1))]", { "background-image": "url(java\\73cript:alert(1))" }],
		["content-['\\2014']", { content: "'\\2014'" }],
		["content-['expression(1)']", { content: "'expression(1)'" }],
		["content-['-moz-binding:x']", { content: "'-moz-binding:x'" }],
		["content-['@']", { content: "'@'" }],
		["content-['Follow_@rainbowindex']", { content: "'Follow @rainbowindex'" }],
		["content-['@import']", { content: "'@import'" }],
	]);

	test.each([
		["before:content-['\\f101']", "content: '\\f101';"],
		["[content:'\\f101']", "content: '\\f101';"],
		// A fallback that holds a call, on every family.
		["p-(--x,calc(1px))", "padding: var(--x,calc(1px));"],
		["bg-(--x,rgb(0_0_0))", "background-color: var(--x,rgb(0 0 0));"],
		["from-(length:--x,calc(1px))", "--ri-gradient-from-position: var(--x,calc(1px));"],
		["mask-l-from-(--x,calc(1px))", "--ri-mask-left-from-position: var(--x,calc(1px));"],
	])("%s writes %s", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});
});

describe("a functional custom utility's suffix", () => {
	const glow = themeOf("@utility glow-* { gap: var(--value); }");

	test.each<[string, string | null]>([
		["glow-4", "4"],
		["glow-a_b", "a_b"],
		["glow-ａ", "ａ"],
		[`glow-${long(600)}`, long(600)],
		// A bracket is a value, decoded.
		["glow-[2px_4px]", "2px 4px"],
		["glow-[rgb(0]", null],
		["glow-rgb(0", null],
		["glow-(", null],
		["glow-'x", null],
		["glow-@import", null],
		["glow-a；b", null],
		["glow-url(javascript:x)", null],
		["glow-expression(1)", null],
	])("%s writes %j", (cls, text) => {
		expect(compileClasses([cls], glow).rules.map((rule) => rule.css)).toEqual(
			text === null ? [] : [expect.stringContaining(`gap: ${text};`)],
		);
	});
});

describe("a bracket with no dash before it", () => {
	test.each(["p[13px]", "w[1px]", "bg[red]"])("%s is no class", (cls) => {
		expect(compileClasses([cls]).rules).toEqual([]);
	});

	test("a lone bracket still reports what it is", () => {
		expect(compileClasses(["[13px]"])).toMatchObject({ rules: [], codes: ["RI-1002"] });
		expect(compileClasses(["[a-b]"])).toMatchObject({ rules: [], codes: [] });
		expect(compileClasses(["[1:2]"])).toMatchObject({ rules: [], codes: ["RI-1002"] });
	});
});
