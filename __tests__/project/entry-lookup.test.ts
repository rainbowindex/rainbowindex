/**
 * The entry lookup as a host runs it: `lookUpEntry` with the host's own file
 * access and nothing else — no disk, no console.
 *
 * A host that reassembled the lookup from its pieces — the candidate paths,
 * which of them reach a theme, the choice between them, whether a stage settles
 * it, the walk, `rainbowindex.json` — made every copy of the rule between the
 * stages a place for it and the build to disagree. These run the lookup over a
 * map of files, the way a host with open documents does: the rule between its
 * stages, case by case on trees where only one stage's answer gives the entry
 * each case expects, the candidate paths in the order they are listed, and the
 * order before and between the stages — a name, `css`, the fallback, the stops
 * — as one table run through both lookups, the entry's and the one for a
 * stylesheet to rewrite (`lookUpAccepted`). The shapes a project's entry comes
 * in are the entry model's.
 */

import { describe, expect, it } from "vitest";
import { lookUpAccepted } from "../../src/project/accepted-entry.js";
import { rankEntries } from "../../src/project/choose-entry.js";
import { CSS_ENTRY_CANDIDATES } from "../../src/project/css-entry.js";
import { findingsAbout, passedOverDiagnostic } from "../../src/project/entry-findings.js";
import { reachesATheme } from "../../src/project/entry-kind.js";
import { lookUpEntry } from "../../src/project/compiler-entry.js";
import {
	type AnsweredLookup,
	answered,
	type EntryLookupOptions,
	entrySheetOf,
	type StoppedLookup,
} from "../../src/project/entry-lookup.js";
import type { EntryRelation } from "../../src/project/stylesheet.js";
import { captureConsole } from "../helpers/kit/console.js";
import { codesOf } from "../helpers/kit/diagnostics.js";
import { entryPathOf, stylesheetKind } from "../helpers/engine/entry.js";
import { ADMIN_COLOR, BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { type MemoryTree, memoryTree } from "../helpers/fs/memory-tree.js";
import { entry } from "../helpers/fs/test-project.js";
import { expectSecondEntry } from "./entry/surfaces.js";

const ROOT = "/p";
/** A palette beside rules of its own: a stylesheet an app links. */
const ADMIN = `${ADMIN_COLOR}h1 {\n\tmargin: 0;\n}\n`;

/** A stylesheet that only guesses at a theme, and one the lookup does not consider. */
const GUESS = '@import "@/tokens.css";\nbody {\n\tmargin: 0;\n}\n';
const PLAIN = "h1 {\n\tmargin: 0;\n}\n";

/** The one candidate a test's host cannot read. */
const LOCKED = "/p/lib/locked.css";

/**
 * A host's files: `map` held in memory, every call logged; {@link LOCKED}
 * unreadable. Its `hostFiles` are the map read and listed whole, as a host
 * with open documents hands them over.
 */
const host = (map: Readonly<Record<string, string>>, unreadable: readonly string[] = [LOCKED]) =>
	memoryTree(map, { root: ROOT, unreadable });

const printed = captureConsole();

/** The lookup's answer: it must not have stopped. */
const answer = (options: EntryLookupOptions): AnsweredLookup => answered(lookUpEntry(options));

/** The lookup's stop: it must have stopped. */
function stopOf(options: EntryLookupOptions): StoppedLookup {
	const lookup = lookUpEntry(options);
	if (lookup.kind !== "stopped") throw new Error("the lookup answered where it should stop");
	return lookup;
}

describe("lookUpEntry", () => {
	it("answers from the candidate paths with the sheet it read, its imports inlined", () => {
		const { hostFiles: files, resolve } = host({
			"/p/src/index.css": '@import "./tokens.css";\nh1 {\n\tmargin: 0;\n}\n',
			"/p/src/tokens.css": BRAND_THEME,
			"/p/lib/other.css": ADMIN,
		});
		const lookup = lookUpEntry({ root: ROOT, files, resolve });
		expect(answered(lookup).entry?.path).toBe("/p/src/index.css");
		expect(entrySheetOf(lookup)?.relation.imported).toEqual(["/p/src/tokens.css"]);
		expect(entrySheetOf(lookup)?.inlined.css).toContain("brand: 0.18 330");
	});

	it("says which candidate the walk passed over, and why, as RI-1620", () => {
		const { hostFiles: files, resolve } = host({
			"/p/src/index.css": '@import "@/fonts.css";\nbody {\n\tmargin: 0;\n}\n',
			"/p/lib/styles/main.css": BRAND_THEME,
		});
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry?.path).toBe("/p/lib/styles/main.css");
		expect(lookup.passedOver).toEqual({
			candidate: "/p/src/index.css",
			unreadImports: [{ specifier: "@/fonts.css", aliases: [] }],
			entry: "/p/lib/styles/main.css",
		});
		const said = passedOverDiagnostic(lookup.passedOver ?? expect.fail("passed over"));
		expect(said.code).toBe("RI-1620");
		expect(said.message).toContain('"/p/src/index.css" was passed over');
	});

	it("reads every stylesheet once, however many stages list it", () => {
		const {
			hostFiles: files,
			resolve,
			reads,
		} = host({
			"/p/src/index.css": '@import "@/fonts.css";\n',
			"/p/lib/main.css": BRAND_THEME,
		});
		lookUpEntry({ root: ROOT, files, resolve });
		expect(reads.filter((path) => path === "/p/src/index.css")).toHaveLength(1);
	});

	it("follows each `@import` from each importer once, however many stylesheets reach it", () => {
		// The walk reads base.css, then main.css, which reaches base.css's own
		// import again: the lookup asks the host's resolver for it once.
		const tree = host({
			"/p/lib/a/main.css": '@import "./base.css";\n.m {\n\tcolor: red;\n}\n',
			"/p/lib/a/base.css": '@import "./tokens.css";\n',
			"/p/lib/a/tokens.css": BRAND_THEME,
		});
		lookUpEntry({ root: ROOT, files: tree.hostFiles, resolve: tree.resolve });
		expect(tree.asked).toEqual([
			{ specifier: "./tokens.css", from: "/p/lib/a/base.css" },
			{ specifier: "./base.css", from: "/p/lib/a/main.css" },
		]);
	});

	it.each([
		[
			"a rainbowindex.json that is not JSON",
			{ "/p/rainbowindex.json": "{ nope" },
			{},
			"RI-1613",
			/rainbowindex\.json: isn't JSON/,
		],
		[
			"a `css` that names no file",
			{ "/p/rainbowindex.json": '{ "css": "gone.css" }' },
			{},
			"RI-1605",
			/gone\.css \(`css` in rainbowindex\.json\)/,
		],
		[
			"a named entry that is not there",
			{},
			{ named: "gone.css", namedBy: "the `css` option" },
			"RI-1605",
			/gone\.css \(the `css` option\)/,
		],
	])(
		"hands back %s as the stop a command makes, and nothing else",
		(_what, tree, named, code, problem) => {
			const { hostFiles: files, resolve } = host(tree);
			const lookup = stopOf({ root: ROOT, files, resolve, ...named });
			expect(Object.keys(lookup)).toEqual(["kind", "problem"]);
			expect(codesOf([lookup.problem])).toEqual([code]);
			expect(lookup.problem.message).toMatch(problem);
			expect(entrySheetOf(lookup)).toBeNull();
			expect(() => answered(lookup)).toThrow(lookup.problem.message);
		},
	);

	it("lists a candidate that is there and could not be read, rather than taking it for missing", () => {
		const { hostFiles: files, resolve } = host({ [LOCKED]: BRAND_THEME });
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry).toBeNull();
		expect(lookup.unreadable).toEqual([
			{
				path: LOCKED,
				message: `is there and couldn't be opened (EACCES: permission denied, open '${LOCKED}')`,
			},
		]);
	});

	it("lists a candidate a host says is no file, as the disk says a folder", () => {
		const { hostFiles: files, resolve } = host({ "/p/lib/theme.css": BRAND_THEME });
		const lookup = answer({
			root: ROOT,
			resolve,
			files: {
				...files,
				readText: (path) =>
					path === "/p/src/index.css" ? { reason: "not-a-file" } : files.readText(path),
				list: () => ["/p/src/index.css", "/p/lib/theme.css"],
			},
		});
		expect(lookup.entry?.path).toBe("/p/lib/theme.css");
		expect(lookup.unreadable).toEqual([
			{ path: "/p/src/index.css", message: "is a folder, not a file" },
		]);
		expect(codesOf(findingsAbout(lookup))).toEqual(["RI-1404"]);
	});

	it("walks a host that reads a folder at a time, listing only the folders the walk enters", () => {
		// The disk is such a host: a large tree is not read past what the walk
		// tests, and the walk is the one a listing host's files go through.
		const tree = host({
			"/p/lib/styles/main.css": BRAND_THEME,
			"/p/node_modules/pkg/theme.css": ADMIN,
			"/p/public/theme.css": ADMIN,
		});
		const { readText, listFolder } = tree;
		const lookup = answer({ resolve: tree.resolve, root: ROOT, files: { readText, listFolder } });
		expect(lookup.entry?.path).toBe("/p/lib/styles/main.css");
		expect(tree.folders).toEqual(["/p", "/p/lib", "/p/lib/styles"]);
		expect(lookup.secondEntries).toEqual([]);
	});

	it("says nothing itself: a second entry is data, not a console line", () => {
		const { hostFiles: files, resolve } = host({
			"/p/app/theme.css": BRAND_THEME,
			"/p/lib/theme.css": ADMIN,
		});
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry?.path).toBe("/p/app/theme.css");
		expect(lookup.secondEntries).toEqual(["/p/lib/theme.css"]);
		expect(printed.warns).toEqual([]);
	});
});

/**
 * One row of the rule between the stages: a tree only one stage's answer gives
 * the entry of, that entry, whether the walk was listed, and the candidate the
 * walk passed over.
 */
const STAGES: readonly (readonly [
	string,
	Readonly<Record<string, string>>,
	{ readonly entry: string; readonly walked: number; readonly passedOver: string | null },
])[] = [
	[
		// The walk would have answered `/p/lib/theme.css`, which it reaches first.
		"the candidate paths, when they settle the entry, and the walk is never listed",
		{ "/p/src/index.css": BRAND_THEME, "/p/lib/theme.css": BRAND_THEME },
		{ entry: "/p/src/index.css", walked: 0, passedOver: null },
	],
	[
		"the walk, when it settles the entry over a candidate that only guesses",
		{ "/p/src/index.css": GUESS, "/p/lib/theme.css": BRAND_THEME },
		{ entry: "/p/lib/theme.css", walked: 1, passedOver: "/p/src/index.css" },
	],
	[
		// Read whole, the walk's own answer would be `/p/lib/x.css`, the guess it
		// reaches first.
		"the candidate's guess, when the walk settles nothing either",
		{ "/p/src/index.css": GUESS, "/p/lib/x.css": GUESS },
		{ entry: "/p/src/index.css", walked: 1, passedOver: null },
	],
	[
		// A candidate path with no theme to show and no import to guess at is
		// nothing the lookup considers.
		"the walk, whatever it holds, when the candidate paths found nothing",
		{ "/p/src/index.css": PLAIN, "/p/lib/x.css": GUESS },
		{ entry: "/p/lib/x.css", walked: 1, passedOver: null },
	],
];

describe("the stage that answers", () => {
	it.each(STAGES)("is %s", (_what, files, expected) => {
		const tree = host(files);
		const lookup = lookUpEntry({ root: ROOT, files: tree.hostFiles, resolve: tree.resolve });
		expect({
			entry: entryPathOf(lookup),
			walked: tree.listed(),
			passedOver: answered(lookup).passedOver?.candidate ?? null,
		}).toEqual(expected);
	});
});

/** A stylesheet that is an entry by holding a directive, and names no other file. */
const DIRECTIVE_ONLY = '@source inline("flex");\n';

describe("the candidate paths", () => {
	/**
	 * The entry of a tree holding `paths`, each an entry, whether the walk was
	 * listed, and what the lookup found on the way.
	 */
	function lookUpAmong(...paths: readonly string[]) {
		const tree = host(Object.fromEntries(paths.map((path) => [`${ROOT}/${path}`, DIRECTIVE_ONLY])));
		const lookup = answer({ root: ROOT, files: tree.hostFiles, resolve: tree.resolve });
		return {
			entry: entryPathOf(lookup),
			walked: tree.listed(),
			codes: lookup.found.map(({ diagnostic }) => diagnostic.code),
		};
	}

	it.each(CSS_ENTRY_CANDIDATES)("find %s when it is the project's only stylesheet", (path) => {
		expect(lookUpAmong(path)).toEqual({ entry: `${ROOT}/${path}`, walked: 0, codes: [] });
	});

	it.each(
		CSS_ENTRY_CANDIDATES.slice(1).map((later, i) => [CSS_ENTRY_CANDIDATES[i], later] as const),
	)("prefer %s to %s, as listed, and say the other was passed over (RI-1619)", (earlier, later) => {
		expect(lookUpAmong(later, earlier)).toEqual({
			entry: `${ROOT}/${earlier}`,
			walked: 0,
			codes: ["RI-1619"],
		});
	});
});

/** What one lookup answered, as the order table reads it. */
interface Answer {
	readonly entry: string | null;
	readonly walked: number;
	readonly secondEntries: readonly string[];
	readonly codes: readonly string[];
}

type Options = Partial<Pick<EntryLookupOptions, "named" | "fallback">>;

/** What a lookup answered over `tree`, or the code it stopped with. */
function summary(
	lookup: StoppedLookup | AnsweredLookup | ReturnType<typeof lookUpAccepted>,
	entry: () => string | null,
	tree: MemoryTree,
): Answer | string {
	if (lookup.kind === "stopped") return lookup.problem.code;
	return {
		entry: entry(),
		walked: tree.listed(),
		secondEntries: lookup.secondEntries,
		codes: lookup.found.map(({ diagnostic }) => diagnostic.code),
	};
}

/** Both lookups, each over `files` held by a host of its own, the second accepting what declares a colour. */
const LOOKUPS = {
	entry(files: Readonly<Record<string, string>>, options: Options, unreadable: readonly string[]) {
		const tree = host(files, unreadable);
		const lookup = lookUpEntry({
			root: ROOT,
			files: tree.hostFiles,
			resolve: tree.resolve,
			...options,
		});
		return summary(lookup, () => entryPathOf(lookup), tree);
	},
	accepted(
		files: Readonly<Record<string, string>>,
		options: Options,
		unreadable: readonly string[],
	) {
		const tree = host(files, unreadable);
		const lookup = lookUpAccepted({
			root: ROOT,
			files: tree.hostFiles,
			accepts: (css) => css.includes("@color"),
			...options,
		});
		return summary(lookup, () => answered(lookup).entry, tree);
	},
} as const;

/** One row: a tree, what the caller passes, and what every lookup answers — or the code it stops with. */
const ORDER: readonly (readonly [
	string,
	Readonly<Record<string, string>>,
	Options & { readonly unreadable?: readonly string[] },
	Answer | string,
])[] = [
	[
		"a candidate path decides, and the walk is never listed",
		{ "/p/src/index.css": BRAND_THEME, "/p/lib/theme.css": BRAND_THEME },
		{},
		{ entry: "/p/src/index.css", walked: 0, secondEntries: [], codes: [] },
	],
	[
		"the walk decides when no candidate path holds one",
		{ "/p/src/index.css": PLAIN, "/p/lib/theme.css": BRAND_THEME },
		{},
		{ entry: "/p/lib/theme.css", walked: 1, secondEntries: [], codes: [] },
	],
	[
		"nothing anywhere is no entry, once the walk is read",
		{ "/p/src/index.css": PLAIN },
		{},
		{ entry: null, walked: 1, secondEntries: [], codes: [] },
	],
	[
		"a second entry in the stage that decided is RI-1619",
		{ "/p/src/index.css": BRAND_THEME, "/p/app.css": ADMIN },
		{},
		{ entry: "/p/src/index.css", walked: 0, secondEntries: ["/p/app.css"], codes: ["RI-1619"] },
	],
	[
		"a candidate path that cannot be read is RI-1404, and hides nothing else",
		{ "/p/src/index.css": BRAND_THEME, "/p/app.css": PLAIN },
		{ unreadable: ["/p/src/index.css"] },
		{ entry: null, walked: 1, secondEntries: [], codes: ["RI-1404"] },
	],
	[
		"a name decides, and the candidate paths are read for RI-1619",
		{ "/p/styles/app.css": BRAND_THEME, "/p/src/index.css": ADMIN },
		{ named: "styles/app.css" },
		{
			entry: "/p/styles/app.css",
			walked: 0,
			secondEntries: ["/p/src/index.css"],
			codes: ["RI-1619"],
		},
	],
	[
		// In development RI-1619 is said, and the answer is whole when it comes
		// back: a production build reads nothing beside the name
		// (lookup-production.test.ts).
		"a name decides, and the walk is read for RI-1619 when the candidate paths hold nothing",
		{ "/p/styles/app.css": BRAND_THEME, "/p/lib/theme.css": ADMIN },
		{ named: "styles/app.css" },
		{
			entry: "/p/styles/app.css",
			walked: 1,
			secondEntries: ["/p/lib/theme.css"],
			codes: ["RI-1619"],
		},
	],
	[
		"`css` in rainbowindex.json decides when nothing is named, before any candidate path",
		{
			"/p/rainbowindex.json": '{ "css": "styles/app.css" }',
			"/p/styles/app.css": BRAND_THEME,
			"/p/src/index.css": ADMIN,
		},
		{},
		{
			entry: "/p/styles/app.css",
			walked: 0,
			secondEntries: ["/p/src/index.css"],
			codes: ["RI-1619"],
		},
	],
	[
		"the fallback decides when neither a name nor `css` does, before any candidate path",
		{ "/p/styles/app.css": BRAND_THEME, "/p/src/index.css": ADMIN },
		{ fallback: "styles/app.css" },
		{
			entry: "/p/styles/app.css",
			walked: 0,
			secondEntries: ["/p/src/index.css"],
			codes: ["RI-1619"],
		},
	],
	[
		"a name comes before `css`, and `css` before the fallback",
		{
			"/p/rainbowindex.json": '{ "css": "b.css" }',
			"/p/a.css": PLAIN,
			"/p/b.css": PLAIN,
			"/p/c.css": PLAIN,
		},
		{ named: "a.css", fallback: "c.css" },
		{ entry: "/p/a.css", walked: 1, secondEntries: [], codes: [] },
	],
	[
		"`css` comes before the fallback",
		{ "/p/rainbowindex.json": '{ "css": "b.css" }', "/p/b.css": PLAIN, "/p/c.css": PLAIN },
		{ fallback: "c.css" },
		{ entry: "/p/b.css", walked: 1, secondEntries: [], codes: [] },
	],
	[
		"a name where no file is stops with RI-1605",
		{ "/p/src/index.css": BRAND_THEME },
		{ named: "gone.css" },
		"RI-1605",
	],
	[
		"`css` where no file is stops with RI-1605",
		{ "/p/rainbowindex.json": '{ "css": "gone.css" }', "/p/src/index.css": BRAND_THEME },
		{},
		"RI-1605",
	],
	[
		"an unusable rainbowindex.json stops with RI-1613, even beside a name",
		{ "/p/rainbowindex.json": "{ nope", "/p/styles/app.css": BRAND_THEME },
		{ named: "styles/app.css" },
		"RI-1613",
	],
];

describe("the lookup order, the same for both lookups", () => {
	describe.each(Object.entries(LOOKUPS))("%s", (_name, lookUp) => {
		it.each(ORDER)("%s", (_what, files, { unreadable = [], ...options }, expected) => {
			expect(lookUp(files, options, unreadable)).toEqual(expected);
		});
	});
});

describe("the entry as the lookup answered it", () => {
	const NAMED = { "/p/rainbowindex.json": '{ "css": "app.css" }' };

	it("is the sheet it read, the one every compile is handed", () => {
		const { hostFiles: files, resolve } = host({ "/p/src/index.css": BRAND_THEME });
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry).toEqual({
			kind: "read",
			path: "/p/src/index.css",
			sheet: entrySheetOf(lookup),
		});
		expect(lookup.entry?.kind === "read" && lookup.entry.sheet.text).toBe(BRAND_THEME);
	});

	it.each([
		["too large", { reason: "too-large", bytes: 9 }, { reason: "too-large", bytes: 9 }],
		[
			"unreadable",
			{ reason: "unreadable", message: "nope" },
			{ reason: "unreadable", message: "nope" },
		],
		["gone", undefined, { reason: "missing" }],
	] as const)("keeps why a named entry it could not read was %s", (_why, read, why) => {
		const { hostFiles: files, resolve } = host(NAMED);
		const lookup = lookUpEntry({
			root: ROOT,
			resolve,
			files: {
				...files,
				isFile: () => true,
				readText: (path) => (path === "/p/app.css" ? read : files.readText(path)),
			},
		});
		expect(answered(lookup).entry).toEqual({ kind: "unread", path: "/p/app.css", why });
		expect(entrySheetOf(lookup)).toBeNull();
	});

	it("keeps a reader's throw as why, in its own words", () => {
		const { hostFiles: files, resolve } = host({ ...NAMED, "/p/app.css": BRAND_THEME });
		const lookup = answer({
			root: ROOT,
			resolve,
			files: {
				...files,
				isFile: () => true,
				readText: (path) => {
					if (path === "/p/app.css") throw new Error("EIO");
					return files.readText(path);
				},
			},
		});
		expect(lookup.entry).toEqual({
			kind: "unread",
			path: "/p/app.css",
			why: { reason: "unreadable", message: "EIO" },
		});
	});

	it("is `null` with no entry", () => {
		const { hostFiles: files, resolve } = host({});
		expect(answer({ root: ROOT, files, resolve }).entry).toBeNull();
	});
});

describe("what the lookup found besides the entry", () => {
	const PASSED_OVER = {
		"/p/src/index.css": '@import "./gone.css";\n',
		[LOCKED]: BRAND_THEME,
		"/p/lib/theme.css": BRAND_THEME,
	};

	it("is one list, each finding tagged with what it is about, in the order surfaces say them", () => {
		const { hostFiles: files, resolve } = host(PASSED_OVER);
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.found.map(({ about, diagnostic }) => [about, diagnostic.code])).toEqual([
			["candidate", "RI-1620"],
			["project", "RI-1404"],
		]);
		expect(findingsAbout(lookup)).toEqual(lookup.found.map(({ diagnostic }) => diagnostic));
	});

	it("is data, frozen whole when the lookup returns, and filtered file by file", () => {
		const { hostFiles: files, resolve } = host(PASSED_OVER);
		const lookup = answer({ root: ROOT, files, resolve });
		for (const part of [lookup, lookup.found, lookup.unreadable, lookup.secondEntries]) {
			expect(Object.isFrozen(part)).toBe(true);
		}
		expect(structuredClone(lookup.found)).toEqual(lookup.found);
		expect(codesOf(findingsAbout(lookup, "/p/src/index.css"))).toEqual(["RI-1620"]);
		expect(codesOf(findingsAbout(lookup, "/p/lib/theme.css"))).toEqual(["RI-1404"]);
		expect(findingsAbout(lookup, "/p/elsewhere.css")).toEqual([]);
	});
});

describe("the model's pieces, pure", () => {
	const declares: EntryRelation = {
		declares: true,
		imported: [],
		themeSources: [],
		unreadImports: [],
		standsAlone: true,
	};

	it("rankEntries answers two entries and prints nothing, naming the other", () => {
		const found = new Map([
			["/p/a.css", declares],
			["/p/b.css", declares],
		]);
		expect(rankEntries(found)).toEqual({ entry: "/p/a.css", others: ["/p/b.css"] });
		expect(printed.warns).toEqual([]);
	});

	it("reachesATheme reads the relation alone", () => {
		const unread = {
			...declares,
			declares: false,
			unreadImports: [{ specifier: "./gone.css", aliases: [] }],
		};
		expect(reachesATheme(unread)).toBe(true);
		expect(reachesATheme({ ...unread, unreadImports: [] })).toBe(false);
	});
});

describe("ProjectEntryScope", () => {
	// The mirror-image shape one file's text cannot settle: an entry that
	// activates through its own directives, and a component that imports it.
	// Without the set the guess calls the component an entry; with it the
	// component is what it is.
	const tree = {
		"/p/src/index.css": ADMIN,
		"/p/src/card.css": '@import "./index.css";\n.card {\n\t@apply p-4;\n}\n',
	};

	it("judges a component by the entry the scope's `path` names, and by the guess without one", () => {
		const { resolve } = host(tree);
		const card = { css: tree["/p/src/card.css"], resolve, from: "/p/src/card.css" };
		expect(stylesheetKind(card).entry).toBe(true);
		expect(
			stylesheetKind({ ...card, project: { path: "/p/src/index.css", imported: [] } }).entry,
		).toBe(false);
	});
});

describe("the findings, in development", () => {
	// The entry on the first candidate path, a candidate after it that cannot be
	// read, and one further on with a theme of its own that nothing imports.
	const UNREADABLE = "/p/src/app.css";
	const TREE: Readonly<Record<string, string>> = {
		"/p/src/index.css": BRAND_THEME,
		"/p/app.css": ADMIN_COLOR,
	};
	const lookUp = (named?: string) => {
		const { hostFiles: files, resolve, reads } = host(TREE, [UNREADABLE]);
		return { lookup: answer({ root: ROOT, named, resolve, files }), read: reads };
	};
	const LOCKED_OUT = `is there and couldn't be opened (EACCES: permission denied, open '${UNREADABLE}')`;

	it("finds an unreadable candidate as RI-1404 and a second entry as RI-1619", () => {
		const found = findingsAbout(lookUp().lookup);
		expect(codesOf(found)).toEqual(["RI-1404", "RI-1619"]);
		expect(found[0].message).toBe(`[RI-1404] Candidate CSS file "${UNREADABLE}" ${LOCKED_OUT}.`);
		expectSecondEntry(found, "/p/src/index.css", ["/p/app.css"]);
	});

	it("are whole beside a named entry: the candidates are read before the lookup returns", () => {
		const { lookup, read } = lookUp("src/index.css");
		expect(read).toContain("/p/app.css");
		expect(lookup.unreadable).toEqual([{ path: UNREADABLE, message: LOCKED_OUT }]);
		expect(lookup.secondEntries).toEqual(["/p/app.css"]);
		expect(codesOf(findingsAbout(lookup))).toEqual(["RI-1404", "RI-1619"]);
	});

	it("put the candidate the walk passed over first, and say each finding on the file it is about", () => {
		// The barrel's import cannot be opened, and the walk finds the theme.
		const { hostFiles: files, resolve } = host({
			"/p/src/index.css": '@import "@/tokens.css";\n',
			"/p/lib/theme.css": BRAND_THEME,
			"/p/lib/other.css": ADMIN_COLOR,
		});
		const lookup = answer({ root: ROOT, resolve, files });
		expect(lookup.entry?.path).toBe("/p/lib/other.css");
		expect(codesOf(findingsAbout(lookup))).toEqual(["RI-1620", "RI-1619"]);
		expect(findingsAbout(lookup)[0].message).toMatch(
			/^\[RI-1620\] "\/p\/src\/index\.css" was passed over/,
		);
		expect(codesOf(findingsAbout(lookup, "/p/src/index.css"))).toEqual(["RI-1620"]);
		expect(codesOf(findingsAbout(lookup, "/p/lib/other.css"))).toEqual(["RI-1619"]);
		expect(findingsAbout(lookup, "/p/lib/theme.css")).toEqual([]);
	});
});

describe("rainbowindex.json read the way the host reads it", () => {
	it("asks `readConfig` for the file when the host gives one, and `readText` for stylesheets", () => {
		const asked: string[] = [];
		const lookup = lookUpEntry({
			root: ROOT,
			resolve: () => null,
			files: {
				readText: (path) => {
					asked.push(`text ${path}`);
					return path === "/p/app.css" ? entry() : undefined;
				},
				readConfig: (path) => {
					asked.push(`config ${path}`);
					return '{ "css": "app.css" }';
				},
				list: () => [],
			},
		});
		expect(answered(lookup).entry?.path).toBe("/p/app.css");
		expect(asked[0]).toBe("config /p/rainbowindex.json");
		expect(asked).not.toContain("text /p/rainbowindex.json");
	});

	it("says RI-1613 for a file that cannot be used, with the reason, rather than throwing", () => {
		const { hostFiles: files, resolve } = host({ "/p/rainbowindex.json": "{ nope" });
		const { problem } = stopOf({ root: ROOT, resolve, files });
		expect(problem.code).toBe("RI-1613");
		expect(problem.message).toBe("[RI-1613] /p/rainbowindex.json: isn't JSON.");
	});

	it("says RI-1613 for one a host's reader says it cannot read, with why", () => {
		const { problem } = stopOf({
			root: ROOT,
			resolve: () => null,
			files: { readText: () => ({ reason: "unreadable", message: "EACCES" }), list: () => [] },
		});
		expect(problem.message).toBe(
			"[RI-1613] /p/rainbowindex.json: is there and couldn't be opened (EACCES).",
		);
	});

	it("says RI-1613 for one a host's reader throws on, as it says any file it cannot read", () => {
		const { problem } = stopOf({
			root: ROOT,
			resolve: () => null,
			files: {
				readText: () => {
					throw new Error("EACCES");
				},
				list: () => [],
			},
		});
		expect(problem.message).toBe(
			"[RI-1613] /p/rainbowindex.json: is there and couldn't be opened (EACCES).",
		);
	});
});
