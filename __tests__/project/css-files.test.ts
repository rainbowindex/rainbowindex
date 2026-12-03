/**
 * The stylesheets a project keeps on disk (src/project/css-files.ts): the walk
 * over a real tree — `add`'s last-resort scan, and the Vite and unplugin
 * integrations reading the theme before a transform has run — and the entry
 * lookup every command and lint rule runs over it. Each case builds a real
 * tree, because what is under test is how the disk is read; the walk's order
 * over any lister is entry-walk.test.ts's.
 */

import { symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stylesheetsOnDisk } from "../../src/project/css-files.js";
import { entryOnDisk } from "../helpers/entry-lookup.js";
import { forgetProjects } from "../../src/project/project.js";
import { findCSSEntry } from "../helpers/entry-kind.js";
import { codesOf, withCode } from "../helpers/diagnostics.js";
import { ADMIN_COLOR, BRAND_COLOR, BRAND_THEME, RADII } from "../helpers/fixture-css.js";
import { posixRelative } from "../helpers/paths.js";
import { type ProjectFiles, rewrite, testProject, write } from "../helpers/test-project.js";
import { collect, DISCARD } from "../../src/report.js";

/** A project of its own for the running test, holding `files`. */
const project = (files: ProjectFiles = {}): string => testProject(files, { perTest: true });

/** A project of empty files at `paths`. */
const emptyFiles = (paths: readonly string[]): string =>
	project(Object.fromEntries(paths.map((path) => [path, ""])));

/** `path` as a `root`-relative POSIX path, or null for none. */
const rel = (root: string, path: string | null): string | null =>
	path === null ? null : posixRelative(root, path);

describe("stylesheetsOnDisk", () => {
	/** What the walk yields under `under` of `root`, in the order it yields it, and what it reported. */
	function walk(root: string, under = root): { files: string[]; codes: string[] } {
		const said = collect();
		const files = [...stylesheetsOnDisk(under, said)].map((file) => posixRelative(root, file));
		return { files, codes: codesOf(said) };
	}

	it("yields stylesheets and nothing else, `.module.css` included", () => {
		const root = emptyFiles(["index.css", "src/app.module.css", "src/main.tsx", "notes.txt"]);
		expect(walk(root)).toEqual({ files: ["index.css", "src/app.module.css"], codes: [] });
	});

	it("never enters a folder on the skip list, or a hidden one", () => {
		const root = emptyFiles([
			"src/index.css",
			...["node_modules", "dist", "build", "out", "public", "static", "coverage", "vendor"].map(
				(folder) => `${folder}/skipped.css`,
			),
			"storage/skipped.css",
			".git/skipped.css",
			".next/skipped.css",
			"packages/app/node_modules/pkg/skipped.css",
		]);
		expect(walk(root).files).toEqual(["src/index.css"]);
	});

	it("reads a hidden file in a folder it does enter", () => {
		expect(walk(emptyFiles([".hidden.css"])).files).toEqual([".hidden.css"]);
	});

	it("goes nearest first: a folder's files in name order, then the next level down", () => {
		const root = emptyFiles(["b/deep/z.css", "b/y.css", "a/x.css", "root.css", "B.css", "a.css"]);
		expect(walk(root).files).toEqual([
			"B.css",
			"a.css",
			"root.css",
			"a/x.css",
			"b/y.css",
			"b/deep/z.css",
		]);
	});

	it("never follows a symlinked folder, so a link cycle cannot loop the walk", () => {
		const root = emptyFiles(["real/index.css"]);
		symlinkSync(join(root, "real"), join(root, "linked"), "dir");
		symlinkSync(root, join(root, "real", "back"), "dir");
		expect(walk(root).files).toEqual(["real/index.css"]);
	});

	it("reads nothing, silently, under a root that does not exist", () => {
		const root = project();
		expect(walk(root, join(root, "gone"))).toEqual({ files: [], codes: [] });
	});

	it("reports a folder it cannot read for an unexpected reason with RI-1601", () => {
		// A self-referential symlink makes readdir fail with ELOOP: not a folder
		// that went away or is not ours, so the reason is worth reporting.
		const root = project();
		const loop = join(root, "loop");
		symlinkSync(loop, loop);
		expect(walk(root, loop)).toEqual({ files: [], codes: ["RI-1601"] });
	});
});

describe("entryOnDisk — the last-resort walk", () => {
	const THEME = BRAND_THEME;

	/** A project of `files`, its entry looked up: its root-relative path, and what the lookup reported. */
	function lookUp(files: ProjectFiles): {
		entry: string | null;
		codes: string[];
	} {
		const root = project(files);
		const said = collect();
		const entry = rel(root, entryOnDisk(root, said));
		return { entry, codes: codesOf(said) };
	}

	it("finds a monorepo entry five folders below the root", () => {
		// No candidate path matches, so the walk has to reach it.
		expect(lookUp({ "apps/web/src/app/styles/theme.css": THEME })).toEqual({
			entry: "apps/web/src/app/styles/theme.css",
			codes: [],
		});
	});

	it("does not spend the file budget on CSS modules, which are never the entry", () => {
		// 250 modules in one folder at depth 2, the entry one level below them:
		// counted, they would spend the 200-file budget before the walk reached it.
		const files: Record<string, string> = { "src/styles/tokens/theme.css": THEME };
		for (let i = 0; i < 250; i++) {
			files[`src/components/c${i}.module.css`] = ".btn {\n\t@apply px-4;\n}\n";
		}
		expect(lookUp(files)).toEqual({ entry: "src/styles/tokens/theme.css", codes: [] });
	});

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

	// The mirror image — a component that `@import`s the entry, off the candidate
	// paths, whatever the entry says about itself — and the same tree with the
	// arrow reversed, where what is imported is a bag of tokens, are rows of the
	// entry-model table, which asks both lookups and every other surface.

	it("gives up after 200 candidate files", () => {
		const files: Record<string, string> = { "src/z/theme.css": THEME };
		for (let i = 0; i < 250; i++) files[`src/a/f${String(i).padStart(3, "0")}.css`] = ".x {}\n";
		expect(lookUp(files)).toEqual({ entry: null, codes: [] });
	});

	// Shapes where an editor host walking by rules of its own would answer
	// another entry than this lookup. None has an entry on a candidate path.
	it.each([
		["a theme under `public/`", { "public/theme.css": THEME }],
		["a theme in a hidden folder", { ".storybook/preview.css": THEME }],
	])("never reads %s, which the walk does not enter", (_why, extra) => {
		expect(lookUp({ "lib/styles/main.css": THEME, ...extra })).toEqual({
			entry: "lib/styles/main.css",
			codes: [],
		});
	});

	it("does not reach an entry seven folders down", () => {
		expect(lookUp({ "a/b/c/d/e/f/g/theme.css": THEME })).toEqual({ entry: null, codes: [] });
	});

	it("reads folders by name one at a time, so `app/` comes before `app-shell/`, and names the second entry", () => {
		const said = collect();
		const root = project({ "app/x.css": THEME, "app-shell/x.css": ADMIN_COLOR });
		expect(rel(root, entryOnDisk(root, said))).toBe("app/x.css");
		// Two entries, which the project is told about, naming the one it did not get.
		expect(codesOf(said)).toEqual(["RI-1619"]);
		expect(withCode(said, "RI-1619")[0]).toContain(join(root, "app-shell/x.css"));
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
	// rule silent.
	const THEME = BRAND_COLOR;
	const GUESS = '@import "@/fonts.css";\nbody {\n\tmargin: 0;\n}\n';

	/** The entry `findCSSEntry` answers for `root`, root-relative. */
	const found = (root: string): string | null => rel(root, findCSSEntry(root));

	/** The entry `entryOnDisk` answers, which keeps nothing between calls. */
	const resolved = (root: string): string | null => rel(root, entryOnDisk(root, DISCARD));

	afterEach(() => {
		forgetProjects();
	});

	// Walking past the guess to the entry off the candidate paths, and walking
	// with nothing on them at all, are rows of the entry-model table ("a plain
	// stylesheet on a candidate path whose import goes through a bundler alias",
	// "a component that imports a directive entry, both off the candidate
	// paths"), which asks both lookups and `build`.

	it("keeps the guess when the walk finds none", () => {
		const root = project({ "src/index.css": GUESS });
		expect(found(root)).toBe("src/index.css");
		expect(resolved(root)).toBe("src/index.css");
	});

	it("keeps that walk too, and still probes the candidate paths on every call", () => {
		const root = project({ "lib/styles/main.css": THEME });
		expect(found(root)).toBe("lib/styles/main.css");

		// A theme written where the walk reads first is not seen by the kept walk…
		write(root, "app/theme.css", ADMIN_COLOR);
		expect(found(root)).toBe("lib/styles/main.css");
		// …while an entry written on a candidate path is, at once.
		write(root, "src/index.css", THEME);
		expect(found(root)).toBe("src/index.css");
	});

	it("keeps a walk that found nothing until the kept walks are dropped", () => {
		const root = project();
		expect(findCSSEntry(root)).toBeNull();
		write(root, "lib/styles/main.css", THEME);
		expect(findCSSEntry(root), "the kept walk rests on no file").toBeNull();
		// What a new process would read: the walk kept for the root is gone.
		forgetProjects();
		expect(found(root)).toBe("lib/styles/main.css");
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
		const root = project({ "src/index.css": GUESS, "lib/styles/main.css": THEME });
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
		const answered: unknown = entryOnDisk(root, DISCARD);
		expect(answered).not.toBeInstanceOf(Promise);
		expect(answered).toBe(join(root, "src/index.css"));
	});

	it("is the file a named entry opens, through a symlinked folder", () => {
		const root = emptyFiles(["real/index.css"]);
		symlinkSync(join(root, "real"), join(root, "alias"), "dir");
		expect(entryOnDisk(root, DISCARD, { named: "alias/index.css" })).toBe(
			join(root, "real/index.css"),
		);
	});
});
