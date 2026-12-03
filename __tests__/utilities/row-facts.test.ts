/**
 * What a root takes is its registration row's to say (utilities/roots/), and
 * every reader of a class asks the row.
 *
 * Its sign, a `/modifier` with no value, a `/modifier` of its own past a value,
 * whether a `color` hint asks for a reading it has, and the open space it is
 * offered as a template: each used to be a list kept beside the rows — in the
 * vocabulary, in the dispatch, in the enumeration — and the copies gave
 * different answers (`p-[color:…]` wrote padding where `rounded-[color:…]`
 * wrote nothing; `divide-x` was offered `divide-x-${number}` and `col-span`,
 * every integer just the same, was not). The vocabulary ships to the browser
 * and cannot read the rows, so it reads a list generated from them
 * (vocabulary/root-names.generated.ts, which `__tests__/generated.test.ts` holds to the
 * rows); this holds what it answers to what each row says.
 */

import { describe, expect, it } from "vitest";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import { ROOT_GROUPS } from "../../src/utilities/roots/index.js";
import {
	acceptsBareModifier,
	acceptsValueModifier,
	negates,
	takesHint,
} from "../../src/vocabulary/roots.js";
import { type Allowed, holdRule } from "../helpers/policy.js";
import { codeLines, sourceFiles } from "../helpers/repo.js";
import { resolveClass } from "../helpers/resolve.js";
import { defaultTheme } from "../helpers/theme.js";

describe("the vocabulary answers what each row says", () => {
	const rows = ROOT_GROUPS.flatMap((row) => row.roots.map((root) => [root, row] as const));

	it.each([
		["its sign", negates, "negates"],
		["a modifier with no value", acceptsBareModifier, "bareModifier"],
		["a modifier of its own past a value", acceptsValueModifier, "valueModifier"],
		["a `color` hint", (root: string) => takesHint(root, "color"), "readsColor"],
	] as const)("%s", (_, asks, fact) => {
		const disagree = rows.filter(([root, row]) => asks(root) !== row[fact]).map(([root]) => root);
		expect(disagree).toEqual([]);
		// Neither answer is vacuous.
		expect(rows.some(([, row]) => row[fact])).toBe(true);
		expect(rows.some(([, row]) => !row[fact])).toBe(true);
	});

	it("takes every other hint on every root", () => {
		expect(rows.filter(([root]) => !takesHint(root, "length")).map(([root]) => root)).toEqual([]);
	});
});

describe("a template", () => {
	const theme = defaultTheme();
	const { classes, templates } = enumerateClassNames(theme);
	/** Numbers within every bounded space (a weight is 1 to 1000, an opacity 0 to
	 *  100) that no sample list holds, so a hit is the space's and not a sample's. */
	const NUMBERS = ["1", "7", "37", "99"];
	const takesEveryNumber = (root: string) =>
		NUMBERS.every((n) => resolveClass(`${root}-${n}`, theme).result !== null);

	it("is offered on a root that takes the numbers of its space", () => {
		const broken = templates
			.filter(({ kind }) => kind !== "custom")
			.filter(({ root }) => !takesEveryNumber(root))
			.map(({ root }) => root);
		expect(broken).toEqual([]);
	});

	it("is offered on every root that is offered a number and takes them all", () => {
		// A root offered as a sample list of an open space — every grid line, every
		// angle — states its template on its row like any other.
		const templated = new Set(templates.map(({ root }) => root));
		const offeredANumber = new Set(
			classes
				.filter(({ root, name }) => root !== null && /^\d+$/.test(name.slice(root.length + 1)))
				.map(({ root }) => root as string),
		);
		const missing = [...offeredANumber]
			.filter((root) => !templated.has(root) && takesEveryNumber(root))
			.sort();
		expect(missing).toEqual([]);
	});
});

describe("a class value's number", () => {
	/** Where a number in a class value is read: the grammar's two homes, and nothing else. */
	const HOMES = new Set(["src/css/numbers.ts", "src/vocabulary/value-types.ts"]);
	/** What spells a digit and reads no class value's number. */
	const ALLOWED: readonly Allowed[] = [
		{
			where: "src/vocabulary/colors.ts",
			text: "COLOR_STOP_SRC =",
			why: "a palette stop: a name a colour writes a variable for, never read for its value",
		},
	];

	it("is read through css/numbers.ts or vocabulary/value-types.ts", () => {
		// The readers of a class — the vocabulary, the utility families, `ri()` —
		// read its numbers with the shared grammars, so `outline-offset--2` is a
		// signed integer on both sides and `aspect-16/9` a ratio. A private
		// `/^-?\d+$/` beside them is a ladder step written a second time.
		const readers = sourceFiles().filter(
			(file) =>
				!HOMES.has(file) &&
				["src/utilities/", "src/vocabulary/", "src/merge/"].some((dir) => file.startsWith(dir)),
		);
		const found = readers.flatMap((file) =>
			codeLines(file)
				.filter(([, text]) => /\\d/.test(text))
				.map(([line, text]) => ({ where: file, text, line })),
		);
		holdRule(
			found,
			{ allowed: ALLOWED },
			"read the number through a ladder step or css/numbers.ts",
		);
	});
});
