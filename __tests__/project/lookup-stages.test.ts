/**
 * The rule between `lookUpEntry`'s stages — the candidate paths first, then the
 * walk — held case by case on trees where only that stage's answer could give
 * the entry each case expects, and RI-1620 as the diagnostic the lookup makes
 * of the candidate the walk passed over. entry-lookup.test.ts runs the lookup
 * as a host does.
 */

import { describe, expect, it } from "vitest";
import { passedOverDiagnostic } from "../../src/project/entry-findings.js";
import { answered, lookUpEntry } from "../../src/project/entry-lookup.js";
import { entryPathOf } from "../helpers/entry-lookup.js";
import { BRAND_THEME } from "../helpers/fixture-css.js";
import { memoryTree } from "../helpers/memory-tree.js";

const ROOT = "/p";

/** A stylesheet that shows a theme, one that only guesses at one, and one the lookup does not consider. */
const FACT = BRAND_THEME;
const GUESS = '@import "@/tokens.css";\nbody {\n\tmargin: 0;\n}\n';
const PLAIN = "h1 {\n\tmargin: 0;\n}\n";

/**
 * The lookup over `files`, and how often it listed them: a list is the walk,
 * the stage after the candidate paths (`/p/src/index.css` among them).
 */
function lookUp(files: Readonly<Record<string, string>>) {
	const tree = memoryTree(files, { root: ROOT });
	const lookup = lookUpEntry({
		root: ROOT,
		files: { readText: tree.readText, list: tree.list },
		resolve: tree.resolve,
	});
	return { lookup, walked: tree.listed() };
}

describe("the stage that answers", () => {
	it("is the candidate paths when they settle the entry, and the walk is never read", () => {
		// The walk would have answered `/p/lib/theme.css`, which it reaches first.
		const { lookup, walked } = lookUp({ "/p/src/index.css": FACT, "/p/lib/theme.css": FACT });
		expect(entryPathOf(lookup)).toBe("/p/src/index.css");
		expect(walked).toBe(0);
	});

	it("is the walk when it settles the entry over a guess", () => {
		const { lookup } = lookUp({ "/p/src/index.css": GUESS, "/p/lib/theme.css": FACT });
		expect(entryPathOf(lookup)).toBe("/p/lib/theme.css");
		expect(answered(lookup).passedOver?.candidate).toBe("/p/src/index.css");
	});

	it("keeps the guess when the walk settles nothing either", () => {
		// Read whole, the walk's own answer would be `/p/lib/x.css`, the guess it
		// reaches first.
		const { lookup, walked } = lookUp({ "/p/src/index.css": GUESS, "/p/lib/x.css": GUESS });
		expect(walked).toBe(1);
		expect(entryPathOf(lookup)).toBe("/p/src/index.css");
		expect(answered(lookup).passedOver).toBeNull();
	});

	it("is the walk, whatever it holds, when the candidate paths found nothing", () => {
		// A candidate path with no theme to show and no import to guess at is
		// nothing the lookup considers.
		const { lookup } = lookUp({ "/p/src/index.css": PLAIN, "/p/lib/x.css": GUESS });
		expect(entryPathOf(lookup)).toBe("/p/lib/x.css");
	});
});

describe("passedOverDiagnostic", () => {
	it("builds RI-1620 as a diagnostic", () => {
		const passedOver = {
			candidate: "/p/src/index.css",
			unreadImports: [{ specifier: "@/tokens.css", aliases: [] }],
			entry: "/p/lib/theme.css",
		};
		const made = passedOverDiagnostic(passedOver);
		expect(made.code).toBe("RI-1620");
		expect(made.message).toMatch(/^\[RI-1620\] "\/p\/src\/index\.css" was passed over/);
	});
});
