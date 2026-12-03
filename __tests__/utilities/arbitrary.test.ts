/**
 * Arbitrary values, properties and variants, and the `(--x)` shorthand: how
 * the parser reads each, what each compiles to, and the one reading every
 * bracket value goes through (vocabulary/arbitrary.ts) — sanitized, decoded,
 * balanced — on every root the dispatch registers.
 */

import { describe, expect, it, test } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { bracketText, refusalOf, refusalOfWritten } from "../../src/vocabulary/rule-text.js";
import { readFile } from "../helpers/candidates.js";
import { colorMix } from "../helpers/emitted.js";
import { sweepRoots } from "../helpers/roots.js";
import { parseError } from "../helpers/css-parse.js";
import { declsOf, resolveClass } from "../helpers/resolve.js";
import { rows } from "../helpers/rows.js";
import { compileClasses, ruleShape, rulesOf } from "../helpers/rules.js";
import { themeOf, withFixtures } from "../helpers/theme.js";

/** A value no family reads: every spelling of it, and what compiling one reports. */
interface Refusal {
	/** Each spelling, written after every root, signed and not. */
	readonly spellings: readonly string[];
	/** What compiling any of them reports, in order. */
	readonly codes: readonly string[];
	/** The roots that report more, unsigned: the root, and what it reports instead. */
	readonly roots?: Readonly<Record<string, readonly string[]>>;
}

/**
 * `fluid-<range>` reads its value as the name of a `@fluid` range, so it says
 * first that no range has that name (RI-1503); signed, it is no scope class.
 */
const FLUID_SCOPE = (codes: readonly string[]) => ({ fluid: ["RI-1503", ...codes] });

/**
 * The values no family reads, each refused the same way on every root the
 * dispatch registers, signed or not: the class emits no rule, and the compile
 * reports the row's codes. Each rule is decided once for every family —
 * `resolveWith` refuses a hint that names no type (utilities/index.ts), and the
 * one bracket reader refuses an empty, unclosed or structure-breaking value
 * (vocabulary/arbitrary.ts) — so each is held once here, over every root, rather
 * than on the families a test happened to pick. A root that does not fit a row
 * is a bug, or a named exception in it.
 *
 * - A type hint is how a class asks for one of a family's readings, so a hint
 *   naming a type that does not exist has asked for a reading nothing has: a
 *   family that read the hint as part of its value would write
 *   `border-width: foo:bar`, which is no CSS. A `/modifier` keeps the hint in
 *   the value instead of having it stripped, so that spelling is read by
 *   another path, to the same verdict.
 * - An arbitrary value whose brackets close over nothing is the shape an
 *   interpolated class makes when the interpolated value is empty, and one
 *   `extractClassesFromSource` takes out of markup. `(--)` is the shorthand
 *   naming a custom property with no name — in that spelling the `--` is the
 *   name's prefix, not the value — and a hint with nothing after it is as empty
 *   as no hint at all. Nothing is there to report.
 * - A value that does not close a delimiter it opens emitted `padding: ;` or
 *   `padding: --x:(;`, which no CSS parser reads, so one such class anywhere in a
 *   scanned file failed the whole stylesheet rather than itself.
 * - `;`, `{` and `}` — or a fullwidth or small form NFKC folds into one — end a
 *   declaration or a rule. A value holding one is refused whole, never stripped
 *   of it (which wrote `20pxcolor:red`), inside quotes too, and a `data:` URL's
 *   `;base64` is a `;` like any other.
 * - An at-keyword — `@import`, `@media`, any `@` that opens a name — opens a
 *   rule of its own wherever CSS reads one, which is outside a string and an
 *   unquoted `url()`. A value holding one is refused whole the same way.
 *
 * The claim side of the same rules is swept over every root in
 * __tests__/merge/merge-parity-props.test.ts.
 */
const REFUSED: Readonly<Record<string, Refusal>> = {
	"a hint that names no type": {
		spellings: ["[foo:bar]", "(foo:--x)", "[foo:bar]/50"],
		codes: ["RI-1002"],
	},
	"a value that names nothing": {
		spellings: ["[]", "()", "(--)", "[color:]"],
		codes: [],
	},
	"a value that does not close its delimiters": {
		spellings: [
			"[rgb(0_0_0]",
			"[a(]",
			"[(]",
			"[rgb(]",
			"[calc(1px]",
			"[0_0_rgb(0_0_0]",
			"[a)]",
			"['abc]",
		],
		codes: ["RI-1002"],
		roots: FLUID_SCOPE(["RI-1002"]),
	},
	// Left open after a custom property's name, the value is refused before any
	// root reads it, the scope root included.
	"a declaration left open": {
		spellings: ["[--x:(]"],
		codes: ["RI-1002"],
	},
	// The one unclosed spelling that is refused without a word.
	"a bracket opened inside the bracket": {
		spellings: ["[[1px]"],
		codes: [],
		roots: FLUID_SCOPE([]),
	},
	"a value written to break out of its declaration": {
		spellings: [
			...[";", "{", "}", "；", "｛", "｝", "﹔", "﹛", "﹜"].map(
				(character) => `[1px${character}2px]`,
			),
			"[20px}*{color:red]",
			// U+FE5D is a tortoise-shell bracket, which NFKC leaves alone; U+FE5B is a
			// small `{`, which it folds into the real one.
			"[20px﹝*﹛color:red]",
			"['a;b']",
			"[url(data:image/png;base64,abc)]",
			"[url('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==')]",
		],
		codes: ["RI-1002"],
		roots: FLUID_SCOPE(["RI-1002"]),
	},
	// Stripping the keyword wrote `background-color: url('evil.css')`.
	"a value that holds an at-rule": {
		spellings: [
			"[@import_url('evil.css')]",
			"[@charset_'utf-7']",
			"[@namespace_svg_url(x)]",
			"[@keyframes_evil]",
			"[@media_print]",
			"[1px_@import_url(a)]",
			"[1px@x]",
			"[＠import_url(a)]",
		],
		codes: ["RI-1002"],
		roots: FLUID_SCOPE(["RI-1002"]),
	},
};

describe("what no root reads", () => {
	rows(REFUSED, (_rule, { spellings, codes, roots = {} }) => {
		const faults = sweepRoots(
			spellings,
			(cls, root) => {
				const expected = (!cls.startsWith("-") && roots[root]) || codes;
				const { rules, codes: reported } = compileClasses([cls]);
				if (rules.length > 0) return rules.map((rule) => rule.css).join(" ");
				return reported.join() === expected.join() ? null : `reports [${reported}]`;
			},
			{ signed: true },
		);
		expect(faults).toEqual([]);
	});
});

describe("arbitrary properties", () => {
	test.each([
		["[color:red]", {}, { property: "color", value: "red" }],
		["[mask-type:luminance]", {}, { property: "mask-type", value: "luminance" }],
		[
			"[-webkit-box-decoration-break:clone]",
			{},
			{ property: "-webkit-box-decoration-break", value: "clone" },
		],
		["[--mask-size:15px]", {}, { property: "--mask-size", value: "15px" }],
		["[--brand:var(--accent)]", {}, { property: "--brand", value: "var(--accent)" }],
		["[color:red]!", { important: true }, { property: "color", value: "red" }],
		["hover:[color:red]", { variants: ["hover"] }, { property: "color", value: "red" }],
		[
			"hover:[--ring-color:red]!",
			{ variants: ["hover"], important: true },
			{ property: "--ring-color", value: "red" },
		],
		[
			"[background:url(foo)_no-repeat]",
			{},
			{ property: "background", value: "url(foo) no-repeat" },
		],
	])("parses %s", (cls, flags, arbitraryProperty) => {
		expect(parseUtility(cls)).toMatchObject({
			variants: [],
			important: false,
			...flags,
			arbitraryProperty,
		});
	});

	test.each([
		// `-` alone is no property: the vendor form needs a letter after its dash,
		// and a custom property exactly two.
		"[-:red]",
		"[123:red]",
	])("does not read %s as a property", (cls) => {
		expect(parseUtility(cls).arbitraryProperty).toBeNull();
	});

	test.each([
		["[color:red]", "color: red;"],
		["[mask-type:luminance]", "mask-type: luminance;"],
		["[-webkit-box-decoration-break:clone]", "-webkit-box-decoration-break: clone;"],
		["[--mask-size:15px]", "--mask-size: 15px;"],
		["[--brand:var(--accent)]", "--brand: var(--accent);"],
		["[color:red]!", "color: red !important;"],
		["[color:rgb(255,0,0)]", "color: rgb(255,0,0);"],
		["[color:var(--my-color)]", "color: var(--my-color);"],
	])("compiles %s to one rule writing %s", (cls, declaration) => {
		expect(ruleShape(cls).declarations).toEqual([declaration]);
	});

	it("compiles a variant around the declaration", () => {
		expect(ruleShape("hover:[color:red]")).toEqual({
			wrappers: [],
			selector: ".hover\\:\\[color\\:red\\]:hover",
			declarations: ["color: red;"],
		});
	});

	test.each([
		["[color:red;background:blue]", ["RI-1002"]],
		["[color:red}html{color:blue]", ["RI-1002"]],
		["[--x:@import_url(evil.css)]", ["RI-1002"]],
		// An empty value is no property, and is no structure break either.
		["[color:]", []],
	])("compiles %s, which a declaration cannot hold, to nothing", (cls, codes) => {
		expect(compileClasses([cls])).toMatchObject({ rules: [], codes });
	});
});

describe("arbitrary variants", () => {
	test.each([
		["[&_p]:mt-4", "[&_p]", "mt"],
		["[&>*]:flex", "[&>*]", "flex"],
		["[@media(width>=123px)]:flex", "[@media(width>=123px)]", "flex"],
	])("parses %s as the variant %s on %s", (cls, variant, utility) => {
		expect(parseUtility(cls)).toMatchObject({ variants: [variant], utility });
	});

	const MT_4 = "margin-block-start: calc(4 * var(--spacing));";
	test.each([
		// `&` stands for the class's own selector; `_` is the descendant space.
		["[&_p]:mt-4", [], ".\\[\\&_p\\]\\:mt-4 p", MT_4],
		["[&>*]:flex", [], ".\\[\\&\\>\\*\\]\\:flex>*", "display: flex;"],
		["[&:hover]:flex", [], ".\\[\\&\\:hover\\]\\:flex:hover", "display: flex;"],
		[
			"[@media(width>=123px)]:flex",
			["@media(width>=123px)"],
			".\\[\\@media\\(width\\>\\=123px\\)\\]\\:flex",
			"display: flex;",
		],
		[
			"[@supports(display:flex)]:grid",
			["@supports(display:flex)"],
			".\\[\\@supports\\(display\\:flex\\)\\]\\:grid",
			"display: grid;",
		],
		// With no `&`, the selector matches the element itself, not a descendant.
		["[p]:mt-4", [], ".\\[p\\]\\:mt-4:is(p)", MT_4],
		// A selector that opens with a combinator is relative to the element.
		["[>div]:flex", [], ".\\[\\>div\\]\\:flex >div", "display: flex;"],
	])("compiles %s", (cls, wrappers, selector, declaration) => {
		expect(ruleShape(cls)).toEqual({ wrappers, selector, declarations: [declaration] });
	});

	test.each(["[&{color:red}]:flex", "[@import_url(evil.css)]:flex"])(
		"refuses %s, which would write a rule of its own, with RI-1004",
		(cls) => {
			expect(compileClasses([cls])).toMatchObject({ rules: [], codes: ["RI-1004"] });
		},
	);
});

describe("the (--x) shorthand", () => {
	test.each([
		["bg-(--my-color)", { utility: "bg", value: "[var(--my-color)]", parts: { hint: null } }],
		[
			"bg-(color:--my-color)",
			{ utility: "bg", value: "[var(--my-color)]", parts: { hint: "color" } },
		],
		["p-(--my-spacing)", { utility: "p", value: "[var(--my-spacing)]", parts: { hint: null } }],
	])("parses %s as an arbitrary var()", (cls, parsed) => {
		expect(parseUtility(cls)).toMatchObject({ ...parsed });
	});

	test.each([
		["bg-(--my-color)", ".bg-\\(--my-color\\)", "background-color: var(--my-color);"],
		["p-(--my-spacing)", ".p-\\(--my-spacing\\)", "padding: var(--my-spacing);"],
		[
			"hover:bg-(--my-color)",
			".hover\\:bg-\\(--my-color\\):hover",
			"background-color: var(--my-color);",
		],
	])("compiles %s", (cls, selector, declaration) => {
		expect(ruleShape(cls)).toEqual({ wrappers: [], selector, declarations: [declaration] });
	});
});

/**
 * What a hint that does name a type is read as, and what only looks like a hint
 * (the refusal of one that names none is "what no root reads", above).
 */
describe("a hint that names a type", () => {
	test.each([
		// The gate is the hint list, not the presence of a hint: `any` is a type,
		// and so is every other name the list carries.
		["border-[length:1rem]", "border-width: 1rem;"],
		["border-[color:red]", "border-color: red;"],
		["border-[number:2]", "border-width: 2;"],
		["stroke-[any:2]", "stroke-width: 2;"],
		["text-[length:var(--x)]", "font-size: var(--x);"],
		["duration-[time:200ms]", "transition-duration: 200ms;"],
		["font-[family-name:var(--f)]", "font-family: var(--f);"],
	])("reads %s, whose hint names a type, as %s", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});

	test.each([
		// The hint is an identifier and a colon at the start of the value. A quoted
		// string, a URL scheme and a custom property all carry a colon somewhere
		// else, and none of them is a hint.
		["content-['a:b']", "content: 'a:b';"],
		["bg-[url(https://x/a.png)]", "background-image: url(https://x/a.png);"],
		["[--my-var:1px]", "--my-var: 1px;"],
		["[padding:1rem]", "padding: 1rem;"],
	])("reads %s, which only looks hinted, as %s", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});
});

describe("a `color` hint", () => {
	test.each(["bg", "border", "text", "ring", "shadow", "from", "mask-t-from", "scrollbar-thumb"])(
		"is read by %s, whose row reads a colour",
		(root) => {
			expect(compileClasses([`${root}-[color:var(--x)]`]).css).toContain("var(--x)");
		},
	);

	test.each([
		"p-[color:var(--x)]",
		"w-(color:--x)",
		"rounded-[color:var(--x)]",
		"outline-offset-[color:var(--x)]",
		"bg-linear-[color:var(--x)]",
		"font-[color:var(--x)]",
		"rotate-[color:3px]",
	])("emits nothing for %s, on a root that reads no colour", (cls) => {
		// The hint asks for a reading the root does not have. `p-[color:…]` used
		// to write `padding: var(--x)` while `rounded-[color:…]` wrote nothing; the
		// claim side is swept over every root in merge-parity-props.test.ts.
		expect(compileClasses([cls]).rules).toEqual([]);
	});

	test.each([
		["p-[angle:3deg]", "padding: 3deg"],
		["duration-[length:3px]", "transition-duration: 3px"],
		["z-[length:3px]", "z-index: 3px"],
	])("is taken off %s, any other hint, whose root reads the value as its own", (cls, rule) => {
		// As Tailwind does, by decision (vocabulary/roots.ts, `takesHint`): only a
		// `color` hint asks for a reading the root may not have.
		expect(compileClasses([cls]).css).toContain(rule);
	});
});

/**
 * Where a hint ends and what is not empty, beside a value that names nothing
 * (refused on every root in "what no root reads", above).
 */
describe("an arbitrary value that names nothing", () => {
	test.each(["color", "length", "FOO", "foo2", ""])(
		"takes the hint %j off the (hint:--x) spelling as the [hint:x] spelling does",
		(hint) => {
			expect(parseUtility(`border-(${hint}:--x)`).parts?.hint).toBe(hint);
		},
	);

	it("keeps what the hint grammar does not read, so the class names nothing", () => {
		// Not a hint, so not sliced away either: the class keeps it whole and
		// resolves to nothing, rather than quietly becoming the colour.
		expect(parseUtility("border-(a.b:--x)").parts?.hint).toBeNull();
		expect(compileClasses(["border-(a.b:--x)"]).rules).toEqual([]);
	});

	test.each([
		// `--` in the bracket spelling is a value the family passes through, and `_`
		// decodes to a space: neither is empty.
		["bg-[--]", "background-color: --;"],
		["bg-[_]", "background-color:  ;"],
		["bg-(--x)", "background-color: var(--x);"],
	])("reads %s, which is not empty, as %j", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});
});

describe("arbitrary modifiers", () => {
	const palette = withFixtures(["colors"]);

	test.each([
		["bg-error-500/[50%]", `background-color: ${colorMix("var(--color-error-500)", "50%")};`],
		["bg-error-500/[0.5]", `background-color: ${colorMix("var(--color-error-500)", "50%")};`],
		[
			"text-info-500/(--my-opacity)",
			`color: ${colorMix("var(--color-info-500)", "var(--my-opacity)")};`,
		],
	])("compiles %s", (cls, declaration) => {
		expect(ruleShape(cls, palette).declarations).toContain(declaration);
	});

	it("font-[#f00]/[.5], a family with a bracket modifier, emits nothing where font-[#f00] emits", () => {
		// Neither a family nor a weight takes a `/modifier`, so the modified
		// class is no class.
		expect(compileClasses(["font-[#f00]/[.5]"]).rules).toEqual([]);
		expect(ruleShape("font-[#f00]").declarations).toEqual(["font-family: #f00;"]);
	});
});

describe("the scanner takes every arbitrary spelling out of markup whole", () => {
	test.each([
		["[color:red] [mask-type:luminance]", ["[color:red]", "[mask-type:luminance]"]],
		["[&_p]:mt-4 [@media(width>=123px)]:flex", ["[&_p]:mt-4", "[@media(width>=123px)]:flex"]],
		["bg-(--my-color)", ["bg-(--my-color)"]],
		[
			"bg-error-500/[50%] text-info-500/(--opacity)",
			["bg-error-500/[50%]", "text-info-500/(--opacity)"],
		],
	])("%s", (source, classes) => {
		expect([...readFile({ content: source }).classes]).toEqual(expect.arrayContaining(classes));
	});
});

/**
 * `;`, `{` and `}` end a declaration or a rule, so no value written into one
 * may carry them: every reader that writes a class's text into CSS refuses
 * them ({@link refusalOf}) — the whole class, never the character alone — and a
 * class an author wrote says why (RI-1002).
 */
describe("what breaks a declaration", () => {
	const glow = themeOf("@utility glow-* { box-shadow: 0 0 var(--value); }");

	test.each([";", "{", "}"])("%j is refused by every reader", (character) => {
		expect(refusalOf(`a${character}b`)).toBe("structure");
		// The arbitrary property is no property at all.
		expect(parseUtility(`[color:red${character}x]`).arbitraryProperty).toBeNull();
		// A bracket value is refused whole, not stripped of it.
		expect(bracketText(`[1px${character}2px]`)).toBeNull();
		expect(compileClasses([`p-[1px${character}2px]`, `[color:red${character}x]`])).toMatchObject({
			rules: [],
			codes: ["RI-1002", "RI-1002"],
		});
		// A functional custom utility's bare suffix answers nothing.
		expect(resolveClass(`glow-4px${character}`, glow)).toMatchObject({ result: null, codes: [] });
	});

	test.each(["；", "｛", "｝", "﹔", "﹛", "﹜"])(
		"refuses %j, the form NFKC folds into one",
		(character) => {
			expect(refusalOfWritten(`a${character}b`)).toBe("structure");
			expect(bracketText(`[1px${character}2px]`)).toBeNull();
		},
	);

	it("leaves the same values whole without one", () => {
		expect(refusalOf("rgb(0 0 0)")).toBeNull();
		expect(parseUtility("[color:red]").arbitraryProperty).toEqual({
			property: "color",
			value: "red",
		});
		expect(bracketText("[1px_2px]")).toBe("1px 2px");
		expect(resolveClass("glow-4px", glow).decls).toEqual({ "box-shadow": "0 0 4px" });
	});
});

describe("every bracket value is read the same way", () => {
	it("an unbalanced class cannot swallow the rules after it", () => {
		const result = compileClasses(
			["bg-[rgb(0_0_0]", "p-4", "text-error-500"],
			withFixtures(["colors"]),
		);
		expect(result.rules.map((rule) => rule.selector)).toEqual([".p-4", ".text-error-500"]);
		expect(parseError(rulesOf(result))).toBeNull();
	});

	it("no root emits an unparseable rule for a malformed or modified bracket value", () => {
		const unparseable = sweepRoots(
			[
				"[rgb(0_0_0]",
				"[a(]",
				"[red)]",
				'["a]',
				"[a]/[b]",
				"[#f00]/[.5]",
				"[x]]",
				"[a]/[b]/[c]",
				"(--a,rgb(0_0_0))",
				"(--a)/(--b)",
				"[calc(1px)]/[2]",
				"[url('a_b')]",
			],
			(cls) =>
				compileClasses([cls])
					.rules.map((rule) => parseError(rule.css))
					.find((error) => error !== null) ?? null,
			{ signed: true },
		);
		expect(unparseable).toEqual([]);
	});

	it("keeps a value's own commas and url() as written", () => {
		expect(declsOf("cursor-[url(custom.cur),auto]")).toEqual({ cursor: "url(custom.cur),auto" });
	});

	it("refuses values that reach a generator without the parser's bracket check", () => {
		// The `(--x,fallback)` shorthand and a value past the parser's length cap
		// both arrive raw; neither may carry a `;` into the declaration.
		expect(compileClasses(["p-(--x,red;color:blue)"])).toMatchObject({
			rules: [],
			codes: ["RI-1002"],
		});
		expect(compileClasses([`p-[1px;color:red;${"x".repeat(520)}]`]).rules).toEqual([]);
	});

	test.each([
		["bg-linear-[calc(90deg+45deg)]", "--ri-gradient-position: calc(90deg + 45deg);"],
		["bg-conic-[from_calc(10deg+5deg)]", "--ri-gradient-position: from calc(10deg + 5deg);"],
		["bg-radial-[circle_at_calc(50%-1rem)_top]", "at calc(50% - 1rem) top;"],
		["bg-linear-45/[in_hsl_longer_hue]", "--ri-gradient-position: 45deg in hsl longer hue;"],
		["from-[calc(50%-1rem)]", "--ri-gradient-from-position: calc(50% - 1rem);"],
		// Two lengths are no single length, so this is the stop color, not the stop
		// position — the decoding is what the row is here for either way.
		["via-[1px_2px]", "--ri-gradient-via: 1px 2px;"],
		["decoration-[calc(1px+1px)]", "text-decoration-thickness: calc(1px + 1px);"],
		["bg-linear-[a\\_b]", "--ri-gradient-position: a_b;"],
		["font-[calc(400+100)]", "font-weight: calc(400 + 100);"],
	])("%s decodes underscores and spaces math operators", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});

	test.each([
		["p-(--my_pad)", "padding: var(--my_pad);"],
		["bg-(--brand_color)", "background-color: var(--brand_color);"],
		["text-(length:--fs_lg)", "font-size: var(--fs_lg);"],
		["w-[var(--my_width)]", "width: var(--my_width);"],
		["[width:var(--my_w)]", "width: var(--my_w);"],
		["p-[var(--a_b,1px_2px)]", "padding: var(--a_b,1px 2px);"],
		["p-(--x,1px_2px)", "padding: var(--x,1px 2px);"],
		["m-[calc(var(--gap_x)*2)]", "margin: calc(var(--gap_x) * 2);"],
	])("%s keeps the underscore in the custom property's name", (cls, declaration) => {
		expect(compileClasses([cls]).css).toContain(declaration);
	});
});
