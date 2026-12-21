/**
 * The class parser (utilities/parser.ts): what it cuts off a class — its
 * variants, a trailing `!`, a leading `-`, the `-physical-` infix — and where
 * it splits the rest into a root and a value. Whole names are kept whole
 * (utilities/roots.test.ts sweeps every one); every other class splits at the
 * longest root a value follows, so the roots the vocabulary lists are the cuts
 * the dispatch and `ri()` see.
 */

import { describe, expect, test } from "vitest";
import { parseUtility } from "../../src/utilities/parser.js";
import { WHOLE_NAMES } from "../../src/vocabulary/whole-names.js";
import { sweepRoots } from "../helpers/engine/roots.js";

describe("what the parser cuts off a class", () => {
	test.each([
		// Variants, in order, and the utility after them.
		["hover:bg-red-500", { variants: ["hover"], utility: "bg", value: "red-500" }],
		["sm:hover:bg-red-500", { variants: ["sm", "hover"], utility: "bg", value: "red-500" }],
		["dark:shadow-lg", { variants: ["dark"], utility: "shadow", value: "lg" }],
		["@md:flex", { variants: ["@md"], utility: "flex", value: null }],
		[
			"data-[state=open]:opacity-100",
			{ variants: ["data-[state=open]"], utility: "opacity", value: "100" },
		],
		["aria-disabled:opacity-50", { variants: ["aria-disabled"], utility: "opacity", value: "50" }],
		[
			"has-[input:focus]:outline-2",
			{ variants: ["has-[input:focus]"], utility: "outline", value: "2" },
		],
		[
			"not-disabled:hover:bg-blue-600",
			{ variants: ["not-disabled", "hover"], utility: "bg", value: "blue-600" },
		],
		["starting:opacity-0", { variants: ["starting"], utility: "opacity", value: "0" }],
		[
			"placeholder:text-gray-400",
			{ variants: ["placeholder"], utility: "text", value: "gray-400" },
		],
		["@sidebar/sm:flex-col", { variants: ["@sidebar/sm"], utility: "flex-col", value: null }],
		// An arbitrary variant is one variant, whatever its brackets hold.
		["[&_p]:mt-4", { variants: ["[&_p]"], utility: "mt", value: "4" }],
		["[&>*]:flex", { variants: ["[&>*]"], utility: "flex", value: null }],
		[
			"[@media(width>=123px)]:flex",
			{ variants: ["[@media(width>=123px)]"], utility: "flex", value: null },
		],
		// A trailing `!`, with or without variants; `raw` is the class as written.
		["p-4!", { important: true, utility: "p", value: "4" }],
		["hover:bg-red-500!", { important: true, variants: ["hover"], utility: "bg" }],
		["hover:!bg-red-500", { raw: "hover:!bg-red-500" }],
		["flex", { variants: [], important: false, negative: false, physical: false, raw: "flex" }],
		// A leading `-`.
		["-translate-x-4", { negative: true, utility: "translate-x", value: "4" }],
		["-m-4", { negative: true, utility: "m", value: "4" }],
		// The `-physical-` infix is read ahead of every split, so a keyword is the
		// whole name it is without the infix — and never out of a bracket.
		["pl-physical-4", { physical: true, utility: "pl", value: "4" }],
		["ml-physical-auto", { physical: true, utility: "ml-auto", value: null }],
		["ml-physical-4", { physical: true, utility: "ml", value: "4" }],
		["p-physical-[2rem]", { physical: true, utility: "p", value: "[2rem]" }],
		[
			"bg-[url(https://cdn.example.com/x-physical-y.png)]",
			{ physical: false, value: "[url(https://cdn.example.com/x-physical-y.png)]" },
		],
	] as const)("%s", (cls, expected) => {
		expect(parseUtility(cls)).toMatchObject(expected);
	});
});

describe("the class as written, cut where the parser cuts it", () => {
	test.each([
		["p-4", "", "p-4"],
		["hover:p-4", "hover:", "p-4"],
		["sm:hover:p-4!", "sm:hover:", "p-4"],
		["md:-mt-4!", "md:", "-mt-4"],
		// A colon inside an arbitrary variant is part of the prefix, not its end.
		["[&:hover]:flex", "[&:hover]:", "flex"],
		["has-[input:focus]:outline-2", "has-[input:focus]:", "outline-2"],
		// The base is as written, where `name` is normalized.
		["bg-(--brand)/50", "", "bg-(--brand)/50"],
		["pl-physical-4", "", "pl-physical-4"],
		["[color:red]", "", "[color:red]"],
		["group-hover/item:underline", "group-hover/item:", "underline"],
	])("%s", (cls, variantPrefix, base) => {
		const parsed = parseUtility(cls);
		expect({ variantPrefix: parsed.variantPrefix, base: parsed.base }).toEqual({
			variantPrefix,
			base,
		});
		// The two are the class, its `!` aside.
		expect(`${parsed.variantPrefix}${parsed.base}${parsed.important ? "!" : ""}`).toBe(cls);
	});
});

describe("where the parser splits", () => {
	test.each([
		// A value of several segments stays one value.
		["bg-red-500", { utility: "bg", value: "red-500" }],
		// A direction is a keyword of its root, so the class is kept whole; a
		// value that is no keyword splits at the longest root, not `bg` or `bg-linear`.
		["bg-linear-to-r", { utility: "bg-linear-to-r", value: null }],
		["bg-linear-to-zz", { utility: "bg-linear-to", value: "zz" }],
		// A fraction is one value: the slash is no modifier where the root reads one.
		["w-1/2", { utility: "w", value: "1/2" }],
		// A bracket is the value as written, whatever it holds.
		["p-[13px]", { utility: "p", value: "[13px]" }],
		["w-[calc(100%-2rem)]", { utility: "w", value: "[calc(100%-2rem)]" }],
		["m-[-1px]", { utility: "m", value: "[-1px]", negative: false }],
		["aspect-[4/3]", { utility: "aspect", value: "[4/3]" }],
		["content-['hello']", { utility: "content", value: "['hello']" }],
	] as const)("%s", (cls, expected) => {
		expect(parseUtility(cls)).toMatchObject(expected);
	});

	test("cuts every root at its own boundary", () => {
		// Three value shapes: a name no theme defines, a number, and an arbitrary
		// value. A longer root or a whole name shadowing a root shows up as a
		// different `utility` on at least one of them. A whole name is not a root
		// and a value, by design (`min-w-0`, `size-full`), so it is not this
		// sweep's business.
		const wrong = sweepRoots(["zzz", "4", "[3px]"], (name, root, value) => {
			if (WHOLE_NAMES.has(name)) return null;
			const parsed = parseUtility(name);
			return parsed.utility === root && parsed.value === value
				? null
				: `utility=${parsed.utility} value=${parsed.value}`;
		});
		expect(wrong).toEqual([]);
	});
});
