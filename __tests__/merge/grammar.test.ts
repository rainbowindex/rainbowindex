/**
 * The class-name grammar as `ri()` reads it: each rule of vocabulary/grammar.ts
 * and vocabulary/class-parts.ts that the merge and the compiler used to read
 * apart, checked through `ri()` beside the parser. The grammar itself is
 * vocabulary/grammar.test.ts's, class-parts.test.ts's and class-walk.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { canonicalVariants } from "../../src/merge/variants.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { classParts } from "../../src/vocabulary/class-parts.js";
import { riFor } from "../helpers/engine/merge.js";

/** `ri()` bound to the shipped defaults, so no merge here reads what another suite published. */
const ri = riFor();

describe("the physical infix", () => {
	it("gives a physical class the claim of its logical spelling", () => {
		expect(parseUtility("border-s-physical-2")).toMatchObject({
			utility: "border-s",
			value: "2",
			physical: true,
		});
		// `physical-2` used to be read as the value, which is a colour's shape.
		expect(ri("border-s-4 border-s-physical-2")).toBe("border-s-physical-2");
		expect(ri("border-s-red-500 border-s-physical-2")).toBe("border-s-red-500 border-s-physical-2");
	});
});

describe("the variant split", () => {
	// `ri()` used to find the variant colon scanning backwards with no quotes, so
	// the `]:` inside the quoted value read as the end of a variant and the class
	// was one unknown name, kept beside the one that replaces it.
	it("is the parser's in ri(), so a quoted colon is part of the value", () => {
		const cls = "hover:content-['a]:b']";
		expect(parseUtility(cls).variants).toEqual(["hover"]);
		expect(ri(`${cls} hover:content-['x']`)).toBe("hover:content-['x']");
	});
});

describe("the class-list split", () => {
	// A class attribute is split at whitespace, and so is `ri()`'s input: a
	// bracket does not hold a space, because the browser never sees one class
	// there. `p-[calc(1px` is a padding class to the compiler, so `p-4` replaces
	// it, and the two fragments after it are names nothing claims.
	it("splits at whitespace, brackets or not", () => {
		expect(ri("p-2 p-[calc(1px + 2px)] p-4")).toBe("+ 2px)] p-4");
		expect(ri("p-[calc(1px_+_2px)] p-4")).toBe("p-4");
	});
});

describe("the parts of a class", () => {
	it("give the merge the namespace of the variants as cut", () => {
		const namespace = (cls: string) => canonicalVariants(classParts(cls).variants, new Set());
		expect(namespace("sm:hover:p-4")).toBe("hover:sm:");
		expect(namespace("[&:hover]:p-4")).toBe("[&:hover]:");
		expect(namespace("*:hover:sm:p-4")).toBe("*:hover:sm:");
	});

	// The merge read an arbitrary property as everything before the first `:`,
	// so a bracket the compiler compiles to nothing still claimed a property and
	// the class before it was dropped.
	it("claim in ri() what the compiler compiles", () => {
		expect(parseUtility("[foo_bar:1]").arbitraryProperty).toBeNull();
		expect(ri("[foo_bar:1] [foo_bar:2]")).toBe("[foo_bar:1] [foo_bar:2]");
		expect(ri("[color:red] [color:blue]")).toBe("[color:blue]");
		expect(ri("hover:[color:red] hover:[color:blue]!")).toBe(
			"hover:[color:red] hover:[color:blue]!",
		);
	});
});
