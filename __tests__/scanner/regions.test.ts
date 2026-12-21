/**
 * `Regions` (scanner/regions.ts) — what each part of a file is, as its
 * dialect reads it: code, a tag, a literal, a comment, or text.
 *
 * Each row is a file and the regions it reads into, written as the text of
 * each region in order, marked by its kind — two tags with nothing between
 * them are one tag region, and an empty literal (`''`) is none:
 *
 *   C«code»  <«tag»  L«literal»  #«comment»  T«text»
 *
 * The collectors ask these regions where a quote opens a literal and whether a
 * site is in a comment, so a row here is an answer every one of them shares.
 */

import { describe, expect, test } from "vitest";
import type { RegionKind } from "../../src/scanner/region-reader.js";
import type { Dialect } from "../../src/scanner/dialects.js";
import { closesFence, fenceAt } from "../../src/scanner/markdown-regions.js";
import { Regions } from "../../src/scanner/regions.js";
import { siteAt } from "../../src/scanner/sites.js";
import { expectLinear } from "../helpers/kit/linear.js";
import { rows } from "../helpers/kit/rows.js";

const MARK: Readonly<Record<RegionKind, string>> = {
	code: "C",
	tag: "<",
	literal: "L",
	comment: "#",
	text: "T",
};

/**
 * The regions of `content` read in `dialect` in
 * the notation above. Which extension reads in which dialect is
 * dialects.test.ts's.
 */
function regions(dialect: Dialect, content: string): string {
	const read = new Regions(content, dialect);
	const out: string[] = [];
	for (let i = 0; i < content.length; ) {
		const region = read.regionAt(i);
		const end = read.endOf(region);
		out.push(`${MARK[read.kindOf(region)]}«${content.slice(i, end)}»`);
		i = Math.max(end, i + 1);
	}
	return out.join(" ");
}

test("a file with no dialect is one code region", () => {
	expect(regions("untyped", `a "b`)).toBe(`C«a "b»`);
});

/**
 * Each row a file, the dialect it is read in, and the regions it reads into:
 * one rule, `regions(dialect, content)`, over every dialect.
 */
const REGIONS: ReadonlyArray<
	readonly [name: string, dialect: Dialect, content: string, regions: string]
> = [
	// Script: strings, templates, regular expressions and comments.
	["a string, its quotes code", "script", `a("b")`, `C«a("» L«b» C«")»`],
	[
		"a quote that does not close ends on its line",
		"script",
		`a('it\nb("c")`,
		`C«a('» L«it» C«\nb("» L«c» C«")»`,
	],
	[
		"a template's text, and its interpolations code",
		"script",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
		"`a ${b} c`",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the regions of that same fixture
		"C«`» L«a » C«${b}» L« c» C«`»",
	],
	[
		"a template in an interpolation in a template",
		"script",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literals must carry real ${…} interpolations
		"`a ${`b ${c}`} d`",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the regions of that same fixture
		"C«`» L«a » C«${`» L«b » C«${c}`}» L« d» C«`»",
	],
	[
		"a regular expression, whose quote opens nothing",
		"script",
		`r = /'/; k = "x"`,
		`C«r = /» L«'» C«/; k = "» L«x» C«"»`,
	],
	["division, after an operand", "script", `a / b / "c"`, `C«a / b / "» L«c» C«"»`],
	[
		"a line and a block comment",
		"script",
		"a // b\nc /* d */ e",
		"C«a » #«// b\n» C«c » #«/* d */» C« e»",
	],
	[
		"a `<` in TypeScript, which has no JSX",
		"script",
		`const a = <T>b; "c"`,
		`C«const a = <T>b; "» L«c» C«"»`,
	],
	// JSX: elements, fragments, expression containers, and the `<`s that open none.
	[
		"an element's text, its attribute values markup",
		"jsx",
		`f = () => <p className="a\n b">Don't</p>;`,
		`C«f = () => » <«<p className="» L«a\n b» <«">» T«Don't» <«</p>» C«;»`,
	],
	[
		"a fragment, and nested elements",
		"jsx",
		`(<><b>it's</b><i /></>)`,
		"C«(» <«<><b>» T«it's» <«</b><i /></>» C«)»",
	],
	[
		"an expression container, with an element inside",
		"jsx",
		`x = <div>{a ? <b>y</b> : 'z'}</div>`,
		"C«x = » <«<div>» C«{a ? » <«<b>» T«y» <«</b>» C« : '» L«z» C«'}» <«</div>»",
	],
	[
		"a spread and an expression value",
		"jsx",
		`x = <a {...p} b={c} d='e' />`,
		"C«x = » <«<a » C«{...p}» <« b=» C«{c}» <« d='» L«e» <«' />»",
	],
	["a comparison is no element", "jsx", `if (a <b && "c") {}`, `C«if (a <b && "» L«c» C«") {}»`],
	[
		"type parameter lists are no elements",
		"jsx",
		`const f = <T,>(x: T) => x; type F = <T>(x: T) => T; g = <T extends U>(o: T) => "s";`,
		`C«const f = <T,>(x: T) => x; type F = <T>(x: T) => T; g = <T extends U>(o: T) => "» L«s» C«";»`,
	],
	[
		"an end tag closes the innermost element of its name",
		"jsx",
		`x = <a><b>c</a>; "d"`,
		`C«x = » <«<a><b>» T«c» <«</a>» C«; "» L«d» C«"»`,
	],
	[
		"an element that never closes is code, and the file reads on",
		"jsx",
		`x = <a>b; "c"`,
		`C«x = <a>b; "» L«c» C«"»`,
	],
	// Markup: HTML, and the dialects built on it.
	[
		"HTML: text, a comment, tags and their values",
		"html",
		`<!-- it's --><p class="a\n b" id=x>Don't</p>`,
		`#«<!-- it's -->» <«<p class="» L«a\n b» <«" id=» L«x» <«>» T«Don't» <«</p>»`,
	],
	[
		"HTML: a script block is script, a style block text",
		"html",
		`<script>a = "b"</script><style>p{content:"'"}</style>`,
		`<«<script>» C«a = "» L«b» C«"» <«</script><style>» T«p{content:"'"}» <«</style>»`,
	],
	[
		"HTML: a tag whose name only starts with `script` holds text",
		"html",
		`<script.x>a = "b"</script.x>`,
		`<«<script.x>» T«a = "b"» <«</script.x>»`,
	],
	[
		"a script block holds JSX where its `lang`, or its `type`'s subtype, names a language that does, and the browser's JavaScript none",
		"vue",
		`<script lang="tsx">a = <b />;</script><script type="text/babel">a = <b />;</script><script lang="js" src="tsx.js">a = <b />;</script>`,
		`<«<script lang="» L«tsx» <«">» C«a = » <«<b />» C«;» <«</script><script type="» L«text/babel» <«">» C«a = » <«<b />» C«;» <«</script><script lang="» L«js» <«" src="» L«tsx.js» <«">» C«a = <b />;» <«</script>»`,
	],
	[
		"Vue: an interpolation is code, a binding's value a literal",
		"vue",
		`<p :class="{ a: b }">{{ c + 'd' }} it's</p>`,
		`<«<p :class="» L«{ a: b }» <«">» C«{{ c + '» L«d» C«' }}» T« it's» <«</p>»`,
	],
	[
		"Svelte: expressions in text, values and quoted values; a block's end",
		"svelte",
		`<p class="a {b ? 'c' : ''}" class:d={e}>{#if f}it's{/if}</p>`,
		`<«<p class="» L«a » C«{b ? '» L«c» C«' : ''}» <«" class:d=» C«{e}» <«>» C«{#if f}» T«it's» C«{/if}» <«</p>»`,
	],
	[
		"Astro: the frontmatter is script, an expression holds JSX",
		"astro",
		`---\nconst a = "b";\n---\n<ul>{c.map((d) => <li class="e">{d}</li>)}</ul>`,
		`T«---» C«\nconst a = "» L«b» C«";\n» T«---\n» <«<ul>» C«{c.map((d) => » <«<li class="» L«e» <«">» C«{d}» <«</li>» C«)}» <«</ul>»`,
	],
	// Tags, each read by its dialect's grammar.
	[
		"JSX: a value may be an element",
		"jsx",
		`x = <A icon=<I /> b="c" />`,
		`C«x = » <«<A icon=<I /> b="» L«c» <«" />»`,
	],
	[
		"JSX: a `/` not before the `>`, or a bare value, makes the tag none",
		"jsx",
		`x = <a / b>; y = <a b=c>; "d"`,
		`C«x = <a / b>; y = <a b=c>; "» L«d» C«"»`,
	],
	[
		"HTML: a `{` is a name's or a bare value's, and a `/` is passed over",
		"html",
		`<p {a}="b" c={d} / e=f/>g</p >`,
		`<«<p {a}="» L«b» <«" c=» L«{d}» <« / e=» L«f/» <«>» T«g» <«</p >»`,
	],
	[
		"Svelte: a spread, a value and the braces in a quoted value are code",
		"svelte",
		`<p {...a} b={c} d="e{f}">g</p>`,
		`<«<p » C«{...a}» <« b=» C«{c}» <« d="» L«e» C«{f}» <«">» T«g» <«</p>»`,
	],
	[
		"Astro: a spread and a value are code, with elements in them; a quoted value's braces are literal",
		"astro",
		`<p {...a} b={<i />} d="e{f}">g</p>`,
		`<«<p » C«{...a}» <« b=» C«{» <«<i />» C«}» <« d="» L«e{f}» <«">» T«g» <«</p>»`,
	],
	// Markdown and MDX.
	[
		"prose, a fenced block in its language, a code span and raw HTML",
		"markdown",
		'```js\nconst a = \'b\';\n```\n\nDon\'t `x = "y"` <i class="z">w</i>',
		'T«```js\n» C«const a = \'» L«b» C«\';\n» T«```\n\nDon\'t `» C«x = "» L«y» C«"» T«` » <«<i class="» L«z» <«">» T«w» <«</i>»',
	],
	[
		"a fence in a language that writes JSX, by any of its names",
		"markdown",
		"```babel\na = <b />;\n```\n",
		"T«```babel\n» C«a = » <«<b />» C«;\n» T«```\n»",
	],
	[
		"a fence in a language that holds no class list is text",
		"markdown",
		"```sh\necho 'hi'\n```\n",
		"T«```sh\necho 'hi'\n```\n»",
	],
	[
		"a `<` that opens no tag, and a tag its paragraph does not close, are prose",
		"markdown",
		"a < b and <c d\n\ne",
		"T«a < b and <c d\n\ne»",
	],
	[
		"a tag whose quoted value never closes is prose, though its paragraph ends in `>`",
		"markdown",
		'a <i title="b>',
		'T«a <i title="b>»',
	],
	[
		"MDX: an ESM block is script, a JSX tag's values markup or code, an expression code",
		"mdx",
		'import { X } from "x";\n\nDon\'t {y} <X a="b" c={d}>it\'s</X>',
		'C«import { X } from "» L«x» C«";» T«\n\nDon\'t » C«{y}» T« » <«<X a="» L«b» <«" c=» C«{d}» <«>» T«it\'s» <«</X>»',
	],
];

describe("each dialect's regions", () => {
	rows(
		REGIONS.map(([name, ...row]) => [name, row] as const),
		(_name, [dialect, content, expected]) => {
			expect(regions(dialect, content)).toBe(expected);
		},
	);
});

describe("a fenced block's fences", () => {
	/** The fence `line` opens, its character written out. */
	const opens = (line: string) => {
		const fence = fenceAt(line, 0);
		return fence && { ...fence, char: String.fromCharCode(fence.char) };
	};

	describe("the fence a line opens", () => {
		const OPENS: ReadonlyArray<readonly [line: string, fence: ReturnType<typeof opens>]> = [
			["   ```js x", { char: "`", length: 3, info: "js x" }],
			["~~~~ a`b", { char: "~", length: 4, info: "a`b" }],
			["    ```", null],
			["``", null],
			["```a`b", null],
		];
		rows(
			OPENS.map(
				([line, fence]) =>
					[`${JSON.stringify(line)} opens ${JSON.stringify(fence)}`, [line, fence]] as const,
			),
			(_name, [line, fence]) => {
				expect(opens(line)).toEqual(fence);
			},
		);
	});

	describe("whether a line closes a ``` block", () => {
		const CLOSES: ReadonlyArray<readonly [line: string, closes: boolean]> = [
			["````", true],
			["   ```  ", true],
			["``", false],
			["~~~", false],
			["``` x", false],
			["    ```", false],
		];
		rows(
			CLOSES.map(
				([line, closes]) =>
					[`${JSON.stringify(line)} closes a \`\`\` block: ${closes}`, [line, closes]] as const,
			),
			(_name, [line, closes]) => {
				const open = fenceAt("```", 0);
				expect(open && closesFence(line, 0, open)).toBe(closes);
			},
		);
	});
});

describe("siteAt", () => {
	test("a site in code or a tag is written, by its region's quote rule; elsewhere it is read within its region", () => {
		const content = `// cn("a")\nconst b = cn("c"); x = <p className="d">e</p>`;
		const read = new Regions(content, "jsx");
		expect(siteAt(read, content.indexOf("cn("))).toEqual({
			written: false,
			rule: "markup",
			to: content.indexOf("\n") + 1,
		});
		expect(siteAt(read, content.lastIndexOf("cn("))).toEqual({
			written: true,
			rule: "script",
			to: content.length,
		});
		expect(siteAt(read, content.indexOf("className"))).toEqual({
			written: true,
			rule: "markup",
			to: content.length,
		});
		// A site in a string is written — markup in a string is markup — and read within it.
		const html = 'h = `<div class="f">`;';
		const inString = siteAt(new Regions(html, "script"), html.indexOf("class"));
		expect(inString).toEqual({ written: true, rule: "markup", to: html.lastIndexOf("`") });
	});
});

describe("a file that turns out not to be what a `<` began", () => {
	test("reads in linear time however many type parameter lists it holds", () => {
		// A `<` read as an element reads ahead until it is known not to be one;
		// what those reads may cost is bounded by the file's length.
		expectLinear(
			"the regions of a file of type parameter lists",
			(n) => "type F = <T>(x: T) => T;\n".repeat(n),
			(content) => regions("jsx", content),
			1_250,
		);
	});
});

describe("a template nested in its interpolations", () => {
	test("is read however deep, as the expression walk reads it", () => {
		// The walk keeps templates on a stack of its own (js/cursor.ts), so a
		// region reading follows them as far as an expression's walk does, and
		// the innermost interpolation is code with its string a literal.
		const depth = 200;
		const content = `${"`a${".repeat(depth)}on ? "p-2" : x${"}`".repeat(depth)}`;
		const read = new Regions(content, "script");
		expect(read.kindAt(content.indexOf("on ?"))).toBe("code");
		expect(read.kindAt(content.indexOf("p-2"))).toBe("literal");
		expect(read.kindAt(content.indexOf("a"))).toBe("literal");
	});
});
