/**
 * The stylesheets a project keeps on disk (src/project/node/css-files.ts): the walk
 * over a real tree — `add`'s last-resort scan, and the Vite and unplugin
 * integrations reading the theme before a transform has run — and the entry
 * lookup every command and lint rule runs over it. Each case builds a real
 * tree, because what is under test is how the disk is read: the walk's own
 * policy — its order, what it skips, its depth and budget — is the one walk's,
 * held over a tree in memory, and here the disk is held to give that walk
 * what memory gives it.
 */

import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { entryWalkThrough } from "../../src/project/css-entry.js";
import { entryFilesOnDisk, stylesheetsOnDisk } from "../../src/project/node/css-files.js";
import { walkStylesheets } from "../../src/project/folders.js";
import { createProjectShelf, type ProjectShelf } from "../../src/project/node/project.js";
import { type Hearing, hearing } from "../helpers/kit/diagnostics.js";
import { entryOnDisk, findCSSEntry } from "../helpers/engine/entry.js";
import { ADMIN_COLOR, BRAND_COLOR, BRAND_THEME, RADII } from "../helpers/fixtures/fixture-css.js";
import { memoryTree } from "../helpers/fs/memory-tree.js";
import { posixRelative } from "../helpers/checkout/paths.js";
import { type ProjectFiles, rewrite, testProject, write } from "../helpers/fs/test-project.js";

/** A project of its own for the running test, holding `files`. */
const project = (files: ProjectFiles = {}): string => testProject(files, { perTest: true });

/** A project of empty files at `paths`. */
const emptyFiles = (paths: readonly string[]): string =>
	project(Object.fromEntries(paths.map((path) => [path, ""])));

/** `path` as a `root`-relative POSIX path, or null for none. */
const rel = (root: string, path: string | null): string | null =>
	path === null ? null : posixRelative(root, path);

/**
 * One tree with something for every rule of the walk: files beside folders,
 * names that sort by code unit (`B` before `a`, `app/` before `app-shell/`), a
 * hidden file and a hidden folder, the skip list, a CSS module, a file seven
 * folders down, and more stylesheets in one folder than the entry walk's
 * budget.
 */
const RICH_TREE: readonly string[] = [
	"root.css",
	"B.css",
	"a.css",
	".hidden.css",
	"notes.txt",
	"a/x.css",
	"b/y.css",
	"b/deep/z.css",
	"app/x.css",
	"app-shell/x.css",
	"app/nested/y.css",
	"src/main.tsx",
	"src/app.module.css",
	...["node_modules", "dist", "build", "out", "public", "static", "coverage", "vendor"].map(
		(folder) => `${folder}/skipped.css`,
	),
	"storage/skipped.css",
	".git/skipped.css",
	".next/skipped.css",
	"packages/app/node_modules/pkg/skipped.css",
	"d1/d2/d3/d4/d5/d6/six.css",
	"d1/d2/d3/d4/d5/d6/d7/seven.css",
	...Array.from({ length: 250 }, (_, i) => `z/f${String(i).padStart(3, "0")}.css`),
];

describe("stylesheetsOnDisk", () => {
	/** What the walk yields under `under` of `root`, in the order it yields it, and what it reported. */
	function walk(root: string, under = root): Hearing<string[]> {
		return hearing((report) =>
			[...stylesheetsOnDisk(under, report)].map((file) => posixRelative(root, file)),
		);
	}

	it("yields what the one walk yields over the same tree in memory", () => {
		const root = emptyFiles(RICH_TREE);
		const inMemory = memoryTree(Object.fromEntries(RICH_TREE.map((path) => [`/r/${path}`, ""])));
		const { value, codes } = walk(root);
		expect(value).toEqual(
			[...walkStylesheets("/r", inMemory.listFolder)].map((path) => path.slice(3)),
		);
		expect(codes).toEqual([]);
	});

	it("never follows a symlinked folder, so a link cycle cannot loop the walk", () => {
		const root = emptyFiles(["real/index.css"]);
		symlinkSync(join(root, "real"), join(root, "linked"), "dir");
		symlinkSync(root, join(root, "real", "back"), "dir");
		expect(walk(root).value).toEqual(["real/index.css"]);
	});

	it("reads nothing, silently, under a root that does not exist", () => {
		const root = project();
		const { value, codes } = walk(root, join(root, "gone"));
		expect({ value, codes }).toEqual({ value: [], codes: [] });
	});

	it("reports a folder it cannot read for an unexpected reason with RI-1601", () => {
		// A self-referential symlink makes readdir fail with ELOOP: not a folder
		// that went away or is not ours, so the reason is worth reporting.
		const root = project();
		const loop = join(root, "loop");
		symlinkSync(loop, loop);
		const { value, codes } = walk(root, loop);
		expect({ value, codes }).toEqual({ value: [], codes: ["RI-1601"] });
	});
});

describe("the entry walk on disk", () => {
	it("tests what the entry walk over the same tree in memory tests", () => {
		const root = emptyFiles(RICH_TREE);
		const inMemory = memoryTree(Object.fromEntries(RICH_TREE.map((path) => [`/r/${path}`, ""])));
		expect(
			[...entryWalkThrough(root, entryFilesOnDisk().listFolder)].map((path) =>
				posixRelative(root, path),
			),
		).toEqual([...entryWalkThrough("/r", inMemory.listFolder)].map((path) => path.slice(3)));
	});
});

describe("entryOnDisk — what the walk answers", () => {
	/** A project of `files`, its entry looked up: its root-relative path, and what the lookup reported. */
	function lookUp(files: ProjectFiles): { entry: string | null; codes: readonly string[] } {
		const root = project(files);
		const { value, codes } = entryOnDisk(root);
		return { entry: rel(root, value), codes };
	}

	it("never takes a `@reference` partial for the entry", () => {
		// Tailwind's component pattern carries entry activation — the `@utility` —
		// and the compiler still compiles it against the theme its `@reference`
		// names. Taken as the project's entry it would hand every command a theme
		// made of that one component's declarations and the built-in defaults.
		expect(
			lookUp({
				"src/index.css":
					'@reference "../design/theme.css";\n@utility local-pad {\n\tpadding: 3rem;\n}\n.x {\n\t@apply local-pad;\n}\n',
			}),
		).toEqual({ entry: null, codes: [] });
	});

	it("answers the file that assembles the partials, whichever of them sorts first", () => {
		// A folder's files arrive in name order, and a partial declares part of a
		// theme, so on its own text it is an entry exactly as its assembler is.
		// Answering the one that sorts first would hand `build` and every lint
		// rule a theme made of half the project.
		expect(
			lookUp({
				"apps/web/src/styles/a-colors.css": BRAND_COLOR,
				"apps/web/src/styles/b-radii.css": RADII,
				"apps/web/src/styles/theme.css":
					'@import "./a-colors.css";\n@import "./b-radii.css";\n.card {\n\t@apply p-4;\n}\n',
			}),
		).toEqual({ entry: "apps/web/src/styles/theme.css", codes: [] });
	});
});

describe("findCSSEntry — the plain answers", () => {
	it("finds a stylesheet that activates Rainbow Index", () => {
		const root = project({ "index.css": BRAND_THEME });
		expect(findCSSEntry(root)).toBe(join(root, "index.css"));
	});

	it("ignores a stylesheet that activates nothing", () => {
		expect(findCSSEntry(project({ "index.css": ".button { color: red; }\n" }))).toBeNull();
	});

	it("returns null when there is no candidate at all", () => {
		expect(findCSSEntry(project())).toBeNull();
	});
});

describe("findCSSEntry — when the candidate paths do not settle the entry", () => {
	// A plain `src/index.css` whose one `@import` the resolver cannot open is a
	// guess at the entry, and the project's entry is off the candidate paths.
	// The lint lookup walks to it — per project, once — rather than answer with
	// the guess; and with nothing on the candidate paths at all it walks the
	// same way, as `build` does, rather than answer null and leave every lint
	// rule silent. Both lookups' answers to those shapes are the entry model's;
	// what is here is what the lint lookup keeps, and when it reads again.
	const GUESS = '@import "@/fonts.css";\nbody {\n\tmargin: 0;\n}\n';

	/**
	 * The entry `findCSSEntry` answers for `root`, root-relative, kept on the
	 * process's shelf or on `shelf`. Each test's root is its own, so nothing
	 * kept for one test answers another.
	 */
	const found = (root: string, shelf?: ProjectShelf): string | null =>
		rel(root, findCSSEntry(root, shelf));

	/** The entry `entryOnDisk` answers, which keeps nothing between calls. */
	const resolved = (root: string): string | null => rel(root, entryOnDisk(root).value);

	it("keeps the guess when the walk finds none", () => {
		const root = project({ "src/index.css": GUESS });
		expect(found(root)).toBe("src/index.css");
		expect(resolved(root)).toBe("src/index.css");
	});

	it("keeps that walk too, and still probes the candidate paths on every call", () => {
		const root = project({ "lib/styles/main.css": BRAND_COLOR });
		expect(found(root)).toBe("lib/styles/main.css");

		// A theme written where the walk reads first is not seen by the kept walk…
		write(root, "app/theme.css", ADMIN_COLOR);
		expect(found(root)).toBe("lib/styles/main.css");
		// …while an entry written on a candidate path is, at once.
		write(root, "src/index.css", BRAND_COLOR);
		expect(found(root)).toBe("src/index.css");
	});

	it("keeps a walk that found nothing until the kept walks are dropped", () => {
		const root = project();
		expect(findCSSEntry(root)).toBeNull();
		write(root, "lib/styles/main.css", BRAND_COLOR);
		expect(findCSSEntry(root), "the kept walk rests on no file").toBeNull();
		// What a new process would read: a shelf with no walk kept for the root.
		expect(found(root, createProjectShelf())).toBe("lib/styles/main.css");
	});

	// When both stages only guess, the candidate path's guess is the answer: a
	// guess on a path the project names outranks a guess the walk happens to read
	// first. The walk reads `lib/` before `src/`, so a lookup that let the walk's
	// guesses answer would name `lib/aa.css` here.
	it("keeps the candidate's guess over the guesses the walk finds", () => {
		const root = project({
			"src/index.css": GUESS,
			"lib/aa.css": '@import "~missing/theme.css";\nbody {\n\tcolor: red;\n}\n',
		});
		expect(found(root)).toBe("src/index.css");
		expect(resolved(root)).toBe("src/index.css");
	});

	it("keeps the walk until a file its answer rests on changes; entryOnDisk keeps nothing", () => {
		const root = project({ "src/index.css": GUESS, "lib/styles/main.css": BRAND_COLOR });
		expect(found(root)).toBe("lib/styles/main.css");

		// A theme written where the walk reads first. The lint lookup keeps the walk
		// it read — the question comes once per linted file — while every build
		// walks again and finds it.
		write(root, "app/theme.css", ADMIN_COLOR);
		expect(found(root)).toBe("lib/styles/main.css");
		expect(resolved(root)).toBe("app/theme.css");

		// The file the answer rests on changes, and the walk is read again.
		rewrite(root, "lib/styles/main.css", ".plain {\n\tcolor: red;\n}\n");
		expect(found(root)).toBe("app/theme.css");
	});
});

describe("entryOnDisk — the answer", () => {
	it("is the entry itself, not a promise", () => {
		const root = project({ "src/index.css": BRAND_COLOR });
		const answered: unknown = entryOnDisk(root).value;
		expect(answered).not.toBeInstanceOf(Promise);
		expect(answered).toBe(join(root, "src/index.css"));
	});

	it("is the file a named entry opens, through a symlinked folder", () => {
		const root = emptyFiles(["real/index.css"]);
		symlinkSync(join(root, "real"), join(root, "alias"), "dir");
		expect(entryOnDisk(root, { named: "alias/index.css" }).value).toBe(
			join(root, "real/index.css"),
		);
	});
});
