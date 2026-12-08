/**
 * `readObjectLiteral` — a config object's entries, by path.
 *
 * The variant-helper collector routes every value of a `cva()`/`tv()` config
 * by where it stands, so the reader has to report each entry once with its
 * path and exact spans, descend only where asked, and skip what is not a
 * `key: value` entry. An entry is told when its value ends, so the entries
 * inside a value come before it.
 */

import { describe, expect, test } from "vitest";
import { type ObjectEntry, readObjectLiteral } from "../../src/js/object-literal.js";

/** Every entry as `path = value`, descending everywhere. */
function entries(source: string, descend = true): string[] {
	const out: string[] = [];
	readObjectLiteral({ source, jsx: undefined }, 0, source.length, {
		descend: () => descend,
		entry: (entry) => {
			out.push(`${entry.path.join(".")} = ${source.slice(entry.valueStart, entry.valueEnd)}`);
		},
	});
	return out;
}

describe("readObjectLiteral", () => {
	test("yields each entry with its path, descending into objects and arrays", () => {
		const source = `{
			base: "inline-flex",
			variants: { size: { sm: "h-8", lg: ["px-6", "text-lg"] } },
			compoundVariants: [{ size: "sm", class: "rounded-full" }, "not an object"],
			defaultVariants: { size: "sm" },
		}`;
		expect(entries(source)).toEqual([
			'base = "inline-flex"',
			'variants.size.sm = "h-8"',
			'variants.size.lg = ["px-6", "text-lg"]',
			'variants.size = { sm: "h-8", lg: ["px-6", "text-lg"] }',
			'variants = { size: { sm: "h-8", lg: ["px-6", "text-lg"] } }',
			'compoundVariants.[].size = "sm"',
			'compoundVariants.[].class = "rounded-full"',
			'compoundVariants = [{ size: "sm", class: "rounded-full" }, "not an object"]',
			'defaultVariants.size = "sm"',
			'defaultVariants = { size: "sm" }',
		]);
	});

	test("descends only where the visitor says so", () => {
		const source = `{ variants: { size: { sm: "h-8" } }, slots: { root: "flex" } }`;
		expect(entries(source, false)).toEqual([
			'variants = { size: { sm: "h-8" } }',
			'slots = { root: "flex" }',
		]);
	});

	test("reports a quoted key without its quotes, and where it is", () => {
		// The literal stands inside a file, whose offsets every span is in.
		const source = `f({ "icon-sm": "size-8", 'icon-lg': \`size-10\` }, 1)`;
		const seen: ObjectEntry[] = [];
		readObjectLiteral({ source, jsx: undefined }, 2, source.lastIndexOf(","), {
			descend: () => false,
			entry: (entry) => seen.push(entry),
		});
		expect(seen.map((e) => e.key)).toEqual(["icon-sm", "icon-lg"]);
		expect(source.slice(seen[0].keyStart, seen[0].keyEnd)).toBe("icon-sm");
		expect(source.slice(seen[1].valueStart, seen[1].valueEnd)).toBe("`size-10`");
	});

	test("a comma inside a literal, a comment or a nested bracket splits no entry", () => {
		const source = `{
			a: "p-2, p-4", // the base, roughly
			b: cn("x", { y: 1 }), /* c: "not, an entry" */
			d: \`gap-\${n}, m-1\`,
		}`;
		expect(entries(source)).toEqual([
			'a = "p-2, p-4"',
			'b = cn("x", { y: 1 })',
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture is source text whose template literal must carry a real ${…} interpolation
			"d = `gap-${n}, m-1`",
		]);
	});

	test("skips what is not a key-value entry", () => {
		const source = `{ ...rest, shorthand, [computed]: "x", method() { return 1 }, real: "p-1" }`;
		expect(entries(source)).toEqual(['real = "p-1"']);
	});

	test("reads an element a comment leads", () => {
		expect(entries(`{ compoundVariants: [/* first */ { class: "a" }] }`)).toEqual([
			'compoundVariants.[].class = "a"',
			'compoundVariants = [/* first */ { class: "a" }]',
		]);
	});

	test("reads an object that never closes to the end of the input", () => {
		expect(entries(`{ base: "p-2", variants: { size: { sm: "h-8"`)).toEqual([
			'base = "p-2"',
			'variants.size.sm = "h-8"',
			'variants.size = { sm: "h-8"',
			'variants = { size: { sm: "h-8"',
		]);
	});

	test("ends a bare key at JavaScript whitespace, a no-break space among it", () => {
		// `size\u00A0:` is the key `size`, as JavaScript reads it, so its entry is
		// routed under the path the variant name `size` matches.
		const source = `{ variants: { size\u00A0: { sm: "h-8" } }, defaultVariants: { size\u3000: "sm" } }`;
		expect(entries(source)).toEqual([
			'variants.size.sm = "h-8"',
			'variants.size = { sm: "h-8" }',
			'variants = { size\u00A0: { sm: "h-8" } }',
			'defaultVariants.size = "sm"',
			'defaultVariants = { size\u3000: "sm" }',
		]);
	});

	test("reads nothing from text that opens no object", () => {
		expect(entries(`"p-2"`)).toEqual([]);
		expect(entries(`cva("p-2")`)).toEqual([]);
	});
});
