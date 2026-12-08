/**
 * The class-token grammar and the scan that drives it (scanner/token-grammar.ts,
 * scanner/token-scan.ts):
 * what a class looks like, what the candidate filters drop, and that a class
 * which compiles when passed by name is read whole when scanned out of a file.
 *
 * Most failures here are one failure: a class cut short when scanned, where the
 * cut form is often a class of its own, so the build emits a rule nobody wrote.
 */

import { describe, expect, test } from "vitest";
import { listVariants } from "../../src/cascade/variants/listing.js";
import {
	byValue,
	candidatesOf,
	classesOf,
	DIALECTS,
	EACH_DIALECT,
	everyDialect,
	expectReading,
	keptAndDropped,
	pastLineLimit,
	type Reading,
	type ReadingRow,
	read,
	readFile,
} from "../helpers/candidates.js";
import { rows, type Table } from "../helpers/rows.js";
import { entry } from "../helpers/test-project.js";
import { readTheme } from "../helpers/theme.js";

type Values = Readonly<Record<string, Reading>>;

/** One test per row, each read through `expectReading`. */
const readingRows = (table: Table<ReadingRow>): void =>
	rows(table, (_name, row) => expectReading(row));

/**
 * Each reader a filter applies under, by the path it reads a file at: the
 * token scan alone, which names no file type, and a whole file's reading in
 * every dialect, whose collectors read the same class lists again.
 */
const READERS: ReadonlyArray<readonly [reader: string, path: string | undefined]> = [
	["the token scan", undefined],
	...EACH_DIALECT.map(([name, { path }]) => [`a .${name} file`, path] as const),
];

/** A row per reader of `content`, named for `name` and the reader, each holding `values`. */
const everyReader = (
	name: string,
	content: string,
	values: Values,
): Array<readonly [string, ReadingRow]> =>
	READERS.map(([reader, path]) => [`${name}, read by ${reader}`, { path, content, values }]);

/**
 * A row per dialect: each of `kept`, written as one class list, read whole,
 * and none of the `torn` forms a tear would leave.
 */
const whole = (kept: readonly string[], torn: readonly string[]) =>
	everyDialect(kept.join(" "), keptAndDropped(kept, torn));

describe("the classes the scan reads", () => {
	/** A row of the token scan, which names no file type: each of `classes` read from `content`. */
	const scan = (content: string, classes: readonly string[]): ReadingRow => ({
		content,
		values: read(...classes),
	});

	readingRows({
		"an HTML class attribute": scan('<div class="flex items-center p-4">', [
			"flex",
			"items-center",
			"p-4",
		]),
		"a JSX className": scan('<div className="bg-blue-500 text-white">', [
			"bg-blue-500",
			"text-white",
		]),
		"a template literal and its interpolation": scan(
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
			'const cls = `flex ${isActive ? "bg-blue-500" : "bg-gray-200"}`',
			["flex", "bg-blue-500", "bg-gray-200"],
		),
		"variant prefixes": scan('<div class="hover:bg-blue-500 sm:flex dark:text-white">', [
			"hover:bg-blue-500",
			"sm:flex",
			"dark:text-white",
		]),
		"negative values": scan('<div class="-translate-x-4 -mt-2">', ["-translate-x-4", "-mt-2"]),
		"arbitrary values": scan('<div class="p-[20px] bg-[#ff0000] w-[calc(100%-2rem)]">', [
			"p-[20px]",
			"bg-[#ff0000]",
			"w-[calc(100%-2rem)]",
		]),
		"an important suffix": scan('<div class="font-bold! p-4!">', ["font-bold!", "p-4!"]),
		fractions: scan('<div class="w-1/2 w-2/3">', ["w-1/2", "w-2/3"]),
		"single quotes": scan("<div class='flex p-4'>", ["flex", "p-4"]),
		"container classes": scan('<div class="@container @md:flex">', ["@container", "@md:flex"]),
		"a Vue template": scan(
			`<template>\n  <div :class="['flex', isActive && 'bg-blue-500']">\n    <span class="text-sm text-gray-600">Hello</span>\n  </div>\n</template>`,
			["flex", "bg-blue-500", "text-sm", "text-gray-600"],
		),
		"a Svelte template": scan(`<div class="flex {isActive ? 'bg-blue-500' : 'bg-gray-200'}">`, [
			"flex",
			"bg-blue-500",
			"bg-gray-200",
		]),
		"arbitrary values with a dash in them": scan(
			'<div class="bg-[var(--x)] text-[length:1rem] p-[1px_2px]">',
			["bg-[var(--x)]", "text-[length:1rem]", "p-[1px_2px]"],
		),
		"an arbitrary property with a dash in its name": scan(
			'<div class="[color:red] [mask-type:luminance]">',
			["[color:red]", "[mask-type:luminance]"],
		),
		"arbitrary variants": scan('<div class="[&_p]:mt-4 [@media(width>=123px)]:flex">', [
			"[&_p]:mt-4",
			"[@media(width>=123px)]:flex",
		]),
		"a custom property shorthand": scan('<div class="bg-(--my-color)">', ["bg-(--my-color)"]),
		"a bracket and a custom property modifier": scan(
			'<div class="bg-error-500/[50%] text-info-500/(--opacity)">',
			["bg-error-500/[50%]", "text-info-500/(--opacity)"],
		),
		// The index-access filter rejected anything ending in `[digits]`, which
		// is JS subscripting and a whole family of real utilities: `z-[60]`
		// compiled when handed to the compiler and vanished when scanned.
		"arbitrary values that are a bare integer": scan(
			'<div class="z-[60] order-[3] flex-[2] col-span-[7] line-clamp-[8]">',
			["z-[60]", "order-[3]", "flex-[2]", "col-span-[7]", "line-clamp-[8]"],
		),
		// The bracket is a line-height or alpha modifier, not a subscript: the
		// character before `[` is `/`.
		"a numeric modifier": scan('<div class="text-lg/[6] bg-red-500/[50] border-red-500/[10]">', [
			"text-lg/[6]",
			"bg-red-500/[50]",
			"border-red-500/[10]",
		]),
		// `data-[12]` is not valid JavaScript, so nothing in a source file makes
		// it by accident: it reaches the compiler, which rejects it as an
		// unknown utility, where unknown utilities belong.
		"a dashed bracket holding a bare number": scan('<div class="data-[12] z-[60] p-[20px]">', [
			"data-[12]",
			"z-[60]",
			"p-[20px]",
		]),
	});

	test("reads a class written twice as one", () => {
		expect(classesOf({ content: "flex p-4 flex p-4" })).toEqual(["flex", "p-4"]);
	});

	test("reads nothing from nothing", () => {
		expect(classesOf({ content: "" })).toEqual([]);
	});
});

describe("the candidate filters", () => {
	// Every filter only skips, so their order cannot move a value. Each row is
	// read by every reader: what the token scan rejects, no file type's
	// collectors bring back.
	describe("drop", () => {
		readingRows(
			Object.entries({
				"a JS subscript expression": {
					content: "const x = lessons[activeIndex - 1];",
					values: keptAndDropped([], ["lessons[activeIndex - 1]"]),
				},
				// What rejects these is the tokenizer, not a candidate filter: the
				// grammar's arbitrary-property branch demands a letter or `-` after the
				// bracket and a `:` inside. The index-access filter leans on that, and
				// would need a `^` branch back if it stopped holding.
				"a bracket holding nothing but a number": {
					content: '<div class="[0] [12] [] [color:red]">',
					values: keptAndDropped(["[color:red]"], ["[0]", "[12]", "[]"]),
				},
				"subscripts and TypeScript array types": {
					content:
						"const a = items[0];\nconst b = rows[12];\nlet c: string[] = [];\nlet d: Props[] = [];",
					values: keptAndDropped([], ["items[0]", "rows[12]", "string[]", "Props[]"]),
				},
				// A typo that would reach the compiler and emit `padding: ;`.
				"an empty bracket": {
					content: '<div class="p-[] gap-[] m-[] p-4">',
					values: keptAndDropped(["p-4"], ["p-[]", "gap-[]", "m-[]"]),
				},
				// A utility's arbitrary value needs a dash right before the bracket; JS
				// property access never has one, whatever dashes its key holds.
				"property access with a dashed string key": {
					content:
						'const x = rest["aria-invalid"];\nconst y = rest["aria-labelledby"];\nconst z = obj.foo["data-state"];',
					values: keptAndDropped(
						[],
						['rest["aria-invalid"]', 'rest["aria-labelledby"]', 'obj.foo["data-state"]'],
					),
				},
				// `ui.state:` reads as no variant to the compiler's grammar (a dot is no
				// variant-name character), so the name the filter tests is still the
				// property access.
				"property access behind a dotted prefix": {
					content: 'const v = ui.state:rest["aria-invalid"];',
					values: keptAndDropped([], ['ui.state:rest["aria-invalid"]']),
				},
				"an uppercase base name": {
					content: '<div class="text-red-500 FooBar sm:MixedCase">',
					values: keptAndDropped(["text-red-500"], ["FooBar", "sm:MixedCase"]),
				},
				"whitespace inside an arbitrary value": {
					content: '<div class="content-[hello world] p-[20px]">',
					values: keptAndDropped(["p-[20px]"], ["content-[hello world]"]),
				},
				"every rejected shape beside every kept one": {
					content: `<div className="p-[20px] FooBar content-[hello world] data-[12] z-[60] obj[key] items[0] list[] rest['aria invalid'] -mt-4 w-1/2 [color:red]" />`,
					values: keptAndDropped(
						["p-[20px]", "-mt-4", "w-1/2", "[color:red]", "data-[12]", "z-[60]"],
						["FooBar", "content-[hello world]", "obj[key]", "items[0]", "list[]"],
					),
				},
			}).flatMap(([name, { content, values }]) => everyReader(name, content, values)),
		);
	});

	describe("drop a line too long to read", () => {
		const longLine = `class="${pastLineLimit()} p-4"`;

		test("as the one line of a file", () => {
			expect(classesOf({ content: longLine })).toEqual([]);
		});

		test("among others", () => {
			expectReading({
				content: `${longLine}\n<div class="m-2">`,
				values: { "m-2": "read", "p-4": "absent" },
			});
		});
	});
});

/**
 * The named-group variant landed in the parser but not here, so it worked in
 * `validate()` and `@apply` and not from a source file. The torn tail was a
 * valid utility, so `.underline` got a rule nobody wrote.
 */
describe("a named group", () => {
	describe("is one token", () => {
		readingRows(whole(["group/item", "group-hover/item:underline"], ["underline"]));
	});

	describe("is one token for a named peer and a named container", () => {
		readingRows(whole(["peer-checked/sidebar:block", "@sidebar/sm:flex"], ["block"]));
	});

	describe("leaves a utility's own value modifier alone", () => {
		// `text-lg/7` and `bg-red-500/50` carry a slash in the value rather than
		// the variant, and were never affected.
		readingRows(whole(["text-lg/7", "bg-red-500/50"], []));
	});
});

/**
 * A token with a nested bracket tore in half, as the parser's flat-bracket bug
 * did one level up. The tail was often a valid utility, so the compiler
 * emitted a real rule for a class nobody wrote — the CSS looks fine and simply
 * is not yours.
 */
describe("a nested bracket", () => {
	describe("keeps its variant one token, and invents no class from the torn tail", () => {
		readingRows(whole(["group-[&[href]]:underline", "has-[[data-x]]:flex"], ["underline", "flex"]));
	});

	describe("keeps one token", () => {
		readingRows(
			[
				// Grid line names are the ordinary reason a bracket sits inside a value.
				["a utility's value", "grid-cols-[[full-start]_1fr_[full-end]]", "grid-cols-[[full-start]"],
				["an arbitrary property", "[grid-template-columns:[a]_1fr]", "[grid-template-columns:[a]"],
				["a modifier", "bg-red-500/[[x]]", "bg-red-500/[[x]"],
			].flatMap(([name, cls, torn]) =>
				everyReader(name, `<div class="${cls}" className="${cls}">`, keptAndDropped([cls], [torn])),
			),
		);
	});

	describe("reads a value's lone `[` flat, as a quoted character", () => {
		readingRows(whole(["before:content-['[']"], []));
	});

	// Read nested over whitespace, a JavaScript array became one rejected
	// token that took every word in it along; read over a line break, a
	// comment's `[start, end)` reached a `]` lines later.
	describe("nests no further than a line, and nowhere over whitespace in a value", () => {
		readingRows({
			"an array of literals": {
				content: `for (const junk of [null, "nope", [], { a: "no" }]) {}`,
				values: { nope: "read", no: "read" },
			},
			"a comment's brackets": {
				content: "// the [start, end) span\n// of [a: b] and more\nconst x = 1;",
				values: { span: "read", more: "read", const: "read" },
			},
			// A variant bracket alone starts no token at an array's `[`.
			"an array holding a class with a variant bracket": {
				content: `["peer-[:open]:flex", "x"]`,
				values: { "peer-[:open]:flex": "read" },
			},
		});
	});

	test("with whitespace in a variant's own bracket is RI-1412", () => {
		// Stripping the variant before the whitespace test hid this: the base
		// became `flex`, carried no bracket, and skipped every filter.
		const { codes, classes } = readFile({
			path: DIALECTS.html.path,
			content: DIALECTS.html.classList("group-[&[a b]]:flex"),
		});
		expect(codes).toEqual(["RI-1412"]);
		expect(classes.has("flex")).toBe(false);
	});
});

/**
 * The same tear at the characters the grammar did not know: `*` in a variant,
 * `%` at the end of a value, and a second `/` segment. Each cut form was often
 * a class of its own — `*:py-2` emitted `.py-2`, `mask-t-from-50%` a spacing
 * multiple, `text-fluid-sm/3xl/7` a rule with another line height.
 */
describe("class shapes the grammar did not know", () => {
	describe("keeps the child variants `*` and `**` on their class", () => {
		readingRows(
			whole(
				["*:py-2", "**:rounded", "hover:*:underline", "*:hover:p-2", "*:[&_p]:flex"],
				["py-2", "rounded", "underline", "hover:p-2", "flex"],
			),
		);
	});

	describe("keeps a star inside a compound variant name on its class", () => {
		// `not-*` is not a variant the engine accepts, but tearing it left `p-1`,
		// a real utility, as a class nobody wrote.
		readingRows(whole(["not-*:p-1"], ["not-", "p-1"]));
	});

	describe("keeps a percentage value and a percentage modifier", () => {
		readingRows(
			whole(
				[
					"from-10%",
					"via-50%",
					"to-90%",
					"mask-t-from-50%",
					"mask-linear-from-20%",
					"font-stretch-50%",
					"bg-red-500/50%",
				],
				["from-10", "via-50", "to-90", "mask-t-from-50", "mask-linear-from-20", "bg-red-500/50"],
			),
		);
	});

	describe("keeps a second slash segment", () => {
		readingRows(
			whole(
				["text-fluid-sm/3xl/7", "text-fluid-sm/3xl/tight", "text-fluid-sm/3xl/[1.3]"],
				["text-fluid-sm/3xl"],
			),
		);
	});

	describe("keeps every variant the engine lists in front of a utility", () => {
		const { theme, codes } = readTheme(
			entry("@breakpoint { md: 48rem; }\n@custom hocus { &:is(:hover, :focus) { @slot; } }"),
		);
		// Prefix entries (`data-`, `group-`, `[…]`) are families, not names.
		const variants = listVariants(theme)
			.map((variant) => variant.name)
			.filter((name) => !name.endsWith("-") && !name.startsWith("["));

		test("which are the engine's, the child, container and custom ones among them", () => {
			expect(codes).toEqual([]);
			expect(variants).toEqual(expect.arrayContaining(["*", "**", "md", "@md", "hocus"]));
		});

		readingRows(
			whole(
				variants.map((variant) => `${variant}:flex`),
				["flex"],
			),
		);
	});
});

/**
 * The mixed-case filter drops JS identifiers (`FooBar`, `useState`) by testing
 * the name for a capital. It looked past a bracket but not past the paren
 * shorthand, so a custom property named in camelCase — case-sensitive and
 * valid — took its class out of the build.
 */
describe("a mixed-case custom property name", () => {
	describe("keeps its paren shorthand through the case filter", () => {
		readingRows(
			whole(
				[
					"w-(--sidebarWidth)",
					"bg-(--Brand)",
					"bg-red-500/(--myAlpha)",
					"bg-(color:--Brand)",
					"h-[var(--headerHeight)]",
				],
				[],
			),
		);
	});

	describe("is no excuse for a mixed-case name outside the property span", () => {
		readingRows(
			everyDialect(
				"FooBar sm:MixedCase Bg-(--brand) w-(Foo) p-4",
				keptAndDropped(["p-4"], ["FooBar", "sm:MixedCase", "Bg-(--brand)", "w-(Foo)"]),
			),
		);
	});
});

/**
 * A CSS identifier may be non-ASCII, and the directive layer reads one:
 * `@animate { ふわっ { … } }` emits `--animate-ふわっ`, `@keyframes ふわっ` and
 * `.animate-ふわっ`. The token grammar stopped at ASCII, so the class was found
 * when a build handed it to the compiler by name and not when it was scanned
 * out of markup, where it came out as `animate-`, a class the compiler then
 * reported as unknown.
 */
describe("a non-ASCII name", () => {
	describe("is one class in every dialect, a helper call's arguments included", () => {
		// The truncated form is what the ASCII grammar produced: it reaches the
		// compiler as an unknown class while the real one is missing.
		readingRows([
			...whole(["animate-ふわっ", "p-4"], ["animate-"]),
			[
				"in a helper call's two arguments",
				{
					path: DIALECTS.ts.path,
					content: `cn("animate-ふわっ", "p-4")`,
					values: { "animate-ふわっ": "read", "p-4": "read" },
				},
			],
		]);
	});

	describe("is one class in every part of a token", () => {
		// Variant, important marker, value modifier and named group: one grammar,
		// so a name character is one everywhere.
		readingRows(
			whole(
				[
					"hover:animate-ふわっ!",
					"bg-red-500/ふわっ",
					"group-hover/ふわっ:underline",
					"sm:animate-ふわっ",
					"underline",
				],
				["animate-"],
			),
		);
	});

	test.each(EACH_DIALECT)("is reported at the span the author can see in %s", (_name, dialect) => {
		// The `u` flag changes what matches, not how an index counts, and the
		// editor surface is the one that would notice if it did: candidatesOf
		// holds the span to the text it covers.
		byValue(
			candidatesOf({ path: dialect.path, content: dialect.classList("animate-ふわっ") }),
			"animate-ふわっ",
		);
	});

	test("takes letters, marks and digits, and no punctuation", () => {
		// CSS's own ident set runs from U+3001, which makes `、` and `。` name
		// characters and a page of Japanese prose one enormous token. The grammar
		// takes the categories instead, so a sentence still splits into words.
		const classes = classesOf({
			path: DIALECTS.md.path,
			content: "これは文章です。クラスは p-4 です。",
		});
		expect(classes).toContain("これは文章です");
		expect(classes).toContain("p-4");
		for (const cls of classes) expect(cls).not.toMatch(/[。、]/);
	});

	test("is no excuse for a JS property access", () => {
		// The pruning reads the same name characters, so `対象[0]` is rejected as a
		// subscript exactly as `items[0]` is — a utility's bracket always follows `-`.
		expectReading({
			path: DIALECTS.tsx.path,
			content: `const v = 対象[0] + データ["キー"];`,
			values: { "対象[0]": "absent", 'データ["キー"]': "absent" },
		});
	});
});
