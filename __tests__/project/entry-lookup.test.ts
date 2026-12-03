/**
 * The entry lookup as a host runs it: `lookUpEntry` with the host's own file
 * access and nothing else — no disk, no console.
 *
 * A host that reassembled the lookup from its pieces — the candidate paths,
 * which of them reach a theme, the choice between them, whether a stage settles
 * it, the walk, `rainbowindex.json` — made every copy of the rule between the
 * stages a place for it and the build to disagree. These run
 * the lookup over a map of files, the way a host with open documents does, and
 * hold it to what the build answers for the same tree (entry-model.test.ts
 * holds the shapes; this holds the driver).
 */

import { describe, expect, it } from "vitest";
import { rankEntries } from "../../src/project/choose-entry.js";
import { findingsAbout, passedOverDiagnostic } from "../../src/project/entry-findings.js";
import { reachesATheme } from "../../src/project/entry-kind.js";
import { stylesheetKind } from "../helpers/entry-kind.js";
import {
	type AnsweredLookup,
	answered,
	type EntryLookupOptions,
	type EntryLookupFiles,
	entrySheetOf,
	lookUpEntry,
	type StoppedLookup,
} from "../../src/project/entry-lookup.js";
import type { EntryRelation } from "../../src/project/stylesheet.js";
import { captureConsole } from "../helpers/console.js";
import { codesOf } from "../helpers/diagnostics.js";
import { ADMIN_COLOR, BRAND_THEME } from "../helpers/fixture-css.js";
import { memoryTree } from "../helpers/memory-tree.js";
import { ACTIVATE } from "../helpers/test-project.js";
import { relation } from "./relations.js";

const ROOT = "/p";
const THEME = BRAND_THEME;
/** A palette beside rules of its own: a stylesheet an app links. */
const ADMIN = `${ADMIN_COLOR}h1 {\n\tmargin: 0;\n}\n`;

/** The one candidate a test's host cannot read. */
const LOCKED = "/p/lib/locked.css";

/**
 * A host's files: a map, read and listed whole — `files`, as a host with open
 * documents hands them over — with every call counted; {@link LOCKED}
 * unreadable. `tree` is the same map read a folder at a time.
 */
function host(map: Readonly<Record<string, string>>, unreadable: readonly string[] = [LOCKED]) {
	const tree = memoryTree(map, { root: ROOT, unreadable });
	const files: EntryLookupFiles = { readText: tree.readText, list: tree.list };
	return { files, tree, resolve: tree.resolve, reads: tree.reads, listed: tree.listed };
}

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
	it("answers from the candidate paths when they settle it, and never lists the files", () => {
		const { files, resolve, listed } = host({
			"/p/src/index.css": '@import "./tokens.css";\nh1 {\n\tmargin: 0;\n}\n',
			"/p/src/tokens.css": THEME,
			"/p/lib/other.css": ADMIN,
		});
		const lookup = lookUpEntry({ root: ROOT, files, resolve });
		expect(answered(lookup).entry?.path).toBe("/p/src/index.css");
		expect(entrySheetOf(lookup)?.relation.imported).toEqual(["/p/src/tokens.css"]);
		expect(entrySheetOf(lookup)?.inlined.css).toContain("brand: 0.18 330");
		expect(listed()).toBe(0);
	});

	it("walks past a candidate that only guesses, and says which one it passed over", () => {
		const { files, resolve } = host({
			"/p/src/index.css": '@import "@/fonts.css";\nbody {\n\tmargin: 0;\n}\n',
			"/p/lib/styles/main.css": THEME,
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
		const { files, resolve, reads } = host({
			"/p/src/index.css": '@import "@/fonts.css";\n',
			"/p/lib/main.css": THEME,
		});
		lookUpEntry({ root: ROOT, files, resolve });
		expect(reads.filter((path) => path === "/p/src/index.css")).toHaveLength(1);
	});

	it("follows each `@import` from each importer once, however many stylesheets reach it", () => {
		// The walk reads base.css, then main.css, which reaches base.css's own
		// import again: the lookup asks the host's resolver for it once.
		const { files, resolve } = host({
			"/p/lib/a/main.css": '@import "./base.css";\n.m {\n\tcolor: red;\n}\n',
			"/p/lib/a/base.css": '@import "./tokens.css";\n',
			"/p/lib/a/tokens.css": THEME,
		});
		const asked: string[] = [];
		lookUpEntry({
			root: ROOT,
			files,
			resolve: (specifier, from) => {
				asked.push(`${from} ${specifier}`);
				return resolve(specifier, from);
			},
		});
		expect(asked).toEqual(["/p/lib/a/base.css ./tokens.css", "/p/lib/a/main.css ./base.css"]);
	});

	it("takes a named entry, and in development reads what it compares it with before answering", () => {
		// RI-1619 is said in development, and the answer is whole when it comes
		// back: a production build reads nothing beside the name
		// (lookup-production.test.ts).
		const { files, resolve, listed } = host({
			"/p/styles/app.css": THEME,
			"/p/app/theme.css": ADMIN,
		});
		const lookup = answer({ root: ROOT, files, resolve, named: "styles/app.css" });
		expect(lookup.entry?.path).toBe("/p/styles/app.css");
		expect(lookup.secondEntries).toEqual(["/p/app/theme.css"]);
		expect(listed(), "the walk, once").toBe(1);
	});

	it("takes `fallback` after `css` in rainbowindex.json, and before any candidate path", () => {
		const fallback = "styles/app.css";
		const configured = host({
			"/p/rainbowindex.json": '{ "css": "lib/tokens.css" }\n',
			"/p/lib/tokens.css": THEME,
			"/p/styles/app.css": THEME,
		});
		const { files, resolve } = configured;
		expect(answer({ root: ROOT, files, resolve, fallback }).entry?.path).toBe("/p/lib/tokens.css");
		const bare = host({ "/p/styles/app.css": THEME, "/p/src/index.css": ADMIN });
		expect(
			answer({ root: ROOT, files: bare.files, resolve: bare.resolve, fallback }).entry?.path,
		).toBe("/p/styles/app.css");
	});

	it("answers `css` in rainbowindex.json before any candidate path", () => {
		const { files, resolve } = host({
			"/p/rainbowindex.json": '{ "css": "lib/tokens.css" }\n',
			"/p/lib/tokens.css": THEME,
			"/p/src/index.css": ADMIN,
		});
		expect(answer({ root: ROOT, files, resolve }).entry?.path).toBe("/p/lib/tokens.css");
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
			const { files, resolve } = host(tree);
			const lookup = stopOf({ root: ROOT, files, resolve, ...named });
			expect(Object.keys(lookup)).toEqual(["kind", "problem"]);
			expect(codesOf([lookup.problem])).toEqual([code]);
			expect(lookup.problem.message).toMatch(problem);
			expect(entrySheetOf(lookup)).toBeNull();
			expect(() => answered(lookup)).toThrow(lookup.problem.message);
		},
	);

	it("lists a candidate that is there and could not be read, rather than taking it for missing", () => {
		const { files, resolve } = host({ [LOCKED]: THEME });
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry).toBeNull();
		expect(lookup.unreadable).toEqual([
			{ path: LOCKED, message: `EACCES: permission denied, open '${LOCKED}'` },
		]);
	});

	it("lists a candidate a host says is no file, as the disk says a folder", () => {
		const { files, resolve } = host({ "/p/lib/theme.css": THEME });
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
			{ path: "/p/src/index.css", message: "it's a folder, not a stylesheet" },
		]);
		expect(codesOf(findingsAbout(lookup))).toEqual(["RI-1404"]);
	});

	it("walks a host that reads a folder at a time, listing only the folders the walk enters", () => {
		// The disk is such a host: a large tree is not read past what the walk
		// tests, and the walk is the one a listing host's files go through.
		const tree: Record<string, string> = {
			"/p/lib/styles/main.css": THEME,
			"/p/node_modules/pkg/theme.css": ADMIN,
			"/p/public/theme.css": ADMIN,
		};
		const { files, tree: folders, resolve } = host(tree);
		const listed: string[] = [];
		const lookup = answer({
			resolve,
			root: ROOT,
			files: {
				readText: files.readText,
				listFolder: (folder) => {
					listed.push(folder);
					return folders.listFolder(folder);
				},
			},
		});
		expect(lookup.entry?.path).toBe("/p/lib/styles/main.css");
		expect(listed).toEqual(["/p", "/p/lib", "/p/lib/styles"]);
		expect(lookup.secondEntries).toEqual([]);
	});

	it("says nothing itself: a second entry is data, not a console line", () => {
		const { files, resolve } = host({ "/p/app/theme.css": THEME, "/p/lib/theme.css": ADMIN });
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry?.path).toBe("/p/app/theme.css");
		expect(lookup.secondEntries).toEqual(["/p/lib/theme.css"]);
		expect(printed.warns).toEqual([]);
	});
});

describe("the entry as the lookup answered it", () => {
	const NAMED = { "/p/rainbowindex.json": '{ "css": "app.css" }' };

	it("is the sheet it read, the one every compile is handed", () => {
		const { files, resolve } = host({ "/p/src/index.css": THEME });
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.entry).toEqual({
			kind: "read",
			path: "/p/src/index.css",
			sheet: entrySheetOf(lookup),
		});
		expect(lookup.entry?.kind === "read" && lookup.entry.sheet.text).toBe(THEME);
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
		const { files, resolve } = host(NAMED);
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
		const { files, resolve } = host({ ...NAMED, "/p/app.css": THEME });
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
		const { files, resolve } = host({});
		expect(answer({ root: ROOT, files, resolve }).entry).toBeNull();
	});
});

describe("what the lookup found besides the entry", () => {
	const PASSED_OVER = {
		"/p/src/index.css": '@import "./gone.css";\n',
		[LOCKED]: THEME,
		"/p/lib/theme.css": THEME,
	};

	it("is one list, each finding tagged with what it is about, in the order surfaces say them", () => {
		const { files, resolve } = host(PASSED_OVER);
		const lookup = answer({ root: ROOT, files, resolve });
		expect(lookup.found.map(({ about, diagnostic }) => [about, diagnostic.code])).toEqual([
			["candidate", "RI-1620"],
			["project", "RI-1404"],
		]);
		expect(findingsAbout(lookup)).toEqual(lookup.found.map(({ diagnostic }) => diagnostic));
	});

	it("is data, frozen whole when the lookup returns, and filtered file by file", () => {
		const { files, resolve } = host(PASSED_OVER);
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
	const declares: EntryRelation = relation({ declares: true, standsAlone: true });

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
		"/p/src/index.css": THEME,
		"/p/app.css": ADMIN_COLOR,
	};
	const lookUp = (named?: string) => {
		const { files, resolve, reads } = host(TREE, [UNREADABLE]);
		return { lookup: answer({ root: ROOT, named, resolve, files }), read: reads };
	};
	const LOCKED_OUT = `EACCES: permission denied, open '${UNREADABLE}'`;

	it("finds an unreadable candidate as RI-1404 and a second entry as RI-1619", () => {
		const found = findingsAbout(lookUp().lookup);
		expect(codesOf(found)).toEqual(["RI-1404", "RI-1619"]);
		expect(found[0].message).toBe(
			`[RI-1404] Couldn't read candidate CSS file "${UNREADABLE}": ${LOCKED_OUT}`,
		);
		expect(found[1].message).toContain('"/p/src/index.css" is the one');
		expect(found[1].message).toContain('"/p/app.css" is not');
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
		const { files, resolve } = host({
			"/p/src/index.css": '@import "@/tokens.css";\n',
			"/p/lib/theme.css": THEME,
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
					return path === "/p/app.css" ? ACTIVATE : undefined;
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
		const { files, resolve } = host({ "/p/rainbowindex.json": "{ nope" });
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
		expect(problem.code).toBe("RI-1613");
		expect(problem.message).toContain("EACCES");
	});
});
