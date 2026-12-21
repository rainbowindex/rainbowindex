/**
 * The lookup for a stylesheet to rewrite rather than compile (`init`'s preset,
 * `migrate`'s Tailwind entry): the entry lookup's order, with the caller's own
 * test of a text, read over a host's files as the entry lookup is.
 */

import { describe, expect, it } from "vitest";
import { type AcceptedLookupOptions, lookUpAccepted } from "../../src/project/accepted-entry.js";
import { answered } from "../../src/project/entry-lookup.js";
import { codesOf } from "../helpers/kit/diagnostics.js";
import { BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { memoryTree } from "../helpers/fs/memory-tree.js";

const ROOT = "/p";
const TAILWIND = '@import "tailwindcss";\n';
const isTailwind = (css: string): boolean => css.includes("tailwindcss");

/** The lookup over `map`, read and listed as a host with open documents hands it over. */
function lookUp(
	map: Readonly<Record<string, string>>,
	options: Partial<AcceptedLookupOptions> = {},
	unreadable: readonly string[] = [],
) {
	const tree = memoryTree(map, { root: ROOT, unreadable });
	const lookup = lookUpAccepted({
		root: ROOT,
		files: tree.hostFiles,
		accepts: isTailwind,
		...options,
	});
	return { lookup, reads: tree.reads, listed: tree.listed };
}

describe("lookUpAccepted", () => {
	it("answers the first candidate path whose text it accepts, and never lists the files", () => {
		const { lookup, listed } = lookUp({
			"/p/src/index.css": BRAND_THEME,
			"/p/app/globals.css": TAILWIND,
			"/p/lib/tailwind.css": TAILWIND,
		});
		expect(answered(lookup).entry).toBe("/p/app/globals.css");
		expect(listed()).toBe(0);
	});

	it("walks when no candidate path holds one, and answers the first the walk accepts", () => {
		const { lookup, listed } = lookUp({
			"/p/src/index.css": BRAND_THEME,
			"/p/lib/a/tailwind.css": TAILWIND,
		});
		expect(answered(lookup).entry).toBe("/p/lib/a/tailwind.css");
		expect(listed()).toBe(1);
	});

	it("reads nothing but the text: an `@import` it holds is never followed", () => {
		const { lookup, reads } = lookUp({
			"/p/app/globals.css": `${TAILWIND}@import "./theme.css";\n`,
			"/p/app/theme.css": BRAND_THEME,
		});
		expect(answered(lookup).entry).toBe("/p/app/globals.css");
		expect(reads).not.toContain("/p/app/theme.css");
	});

	it("is null when nothing is accepted", () => {
		expect(answered(lookUp({ "/p/src/index.css": BRAND_THEME }).lookup).entry).toBeNull();
	});

	it("takes a named stylesheet whatever its text, and in development says the others accepted as RI-1619", () => {
		const { lookup } = lookUp(
			{ "/p/styles/app.css": BRAND_THEME, "/p/app/globals.css": TAILWIND },
			{ named: "styles/app.css" },
		);
		const answer = answered(lookup);
		expect(answer.entry).toBe("/p/styles/app.css");
		expect(answer.secondEntries).toEqual(["/p/app/globals.css"]);
		expect(codesOf(answer.found.map(({ diagnostic }) => diagnostic))).toEqual(["RI-1619"]);
	});

	it("says a candidate it could not read as RI-1404, and the others accepted in the stage that decided as RI-1619", () => {
		const { lookup } = lookUp(
			{ "/p/src/index.css": TAILWIND, "/p/app/globals.css": TAILWIND, "/p/app/app.css": "" },
			{},
			["/p/app/app.css"],
		);
		const answer = answered(lookup);
		expect(answer.entry).toBe("/p/src/index.css");
		expect(answer.passedOver, "no walk overturns a stage here").toBeNull();
		expect(answer.unreadable).toEqual([
			{
				path: "/p/app/app.css",
				message:
					"is there and couldn't be opened (EACCES: permission denied, open '/p/app/app.css')",
			},
		]);
		expect(answer.found.map(({ about, diagnostic }) => [about, diagnostic.code])).toEqual([
			["project", "RI-1404"],
			["project", "RI-1619"],
		]);
		expect(Object.isFrozen(answer)).toBe(true);
	});

	it.each([
		["a rainbowindex.json that is not JSON", { "/p/rainbowindex.json": "{ nope" }, {}, "RI-1613"],
		["a named stylesheet that is not there", {}, { named: "gone.css" }, "RI-1605"],
	])("stops at %s, as the entry lookup does", (_what, map, options, code) => {
		const { lookup } = lookUp(map, options);
		expect(lookup).toMatchObject({ kind: "stopped", problem: { code } });
	});
});
