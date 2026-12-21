/**
 * The entry lookup's last-resort walk, once, over whatever lists a folder: an
 * in-memory tree here, the disk, and the stylesheets a host's own file search
 * found (`entryWalk`). One walk, so the disk and a host's list are read in one
 * order — its policy is held here, and the disk is held to the same walk.
 */

import { describe, expect, it } from "vitest";
import { CSS_ENTRY_WALK, entryWalkThrough, listedFolders } from "../../src/project/css-entry.js";
import { type FolderLister, walkStylesheets } from "../../src/project/folders.js";
import { memoryTree } from "../helpers/fs/memory-tree.js";

/**
 * A tree of files under `/r`, listed a folder at a time, in reverse name order
 * so the walk has to order it; `listed` is every folder it was asked for.
 */
function tree(paths: readonly string[]): { list: FolderLister; listed: readonly string[] } {
	const files = memoryTree(Object.fromEntries(paths.map((path) => [`/r/${path}`, ""])));
	return { list: (folder) => files.listFolder(folder).reverse(), listed: files.folders };
}

/** What the walk yields over `paths`, as paths below `/r`. */
function walk(paths: readonly string[], maxDepth?: number): string[] {
	return [...walkStylesheets("/r", tree(paths).list, maxDepth)].map((path) => path.slice(3));
}

/** The entry walk over a list of files, as a host's own file search hands it over. */
function entryWalk(root: string, files: Iterable<string>): string[] {
	return [
		...entryWalkThrough(
			root,
			listedFolders(root, () => files),
		),
	];
}

describe("walkStylesheets", () => {
	it("goes nearest first, each folder's stylesheets in name order, then its folders", () => {
		expect(
			walk(["b/deep/z.css", "b/y.css", "a/x.css", "root.css", "B.css", "a.css", "notes.txt"]),
		).toEqual(["B.css", "a.css", "root.css", "a/x.css", "b/y.css", "b/deep/z.css"]);
	});

	it("orders folders a name at a time, so `app/` comes before `app-shell/`", () => {
		expect(walk(["app-shell/x.css", "app/x.css", "app/nested/y.css"])).toEqual([
			"app/x.css",
			"app-shell/x.css",
			"app/nested/y.css",
		]);
	});

	it("enters no folder on the skip list and no hidden one, and reads a hidden file", () => {
		expect(
			walk([
				"src/index.css",
				".hidden.css",
				...["node_modules", "dist", "build", "out", "public", "static", "coverage", "vendor"].map(
					(folder) => `${folder}/skipped.css`,
				),
				"storage/skipped.css",
				".git/skipped.css",
				".next/skipped.css",
				".storybook/preview.css",
				"src/dist/out.css",
				"packages/app/node_modules/pkg/skipped.css",
			]),
		).toEqual([".hidden.css", "src/index.css"]);
	});

	it("yields stylesheets and nothing else, `.module.css` included", () => {
		expect(walk(["index.css", "src/app.module.css", "src/main.tsx", "notes.txt"])).toEqual([
			"index.css",
			"src/app.module.css",
		]);
	});

	it("descends no further than `maxDepth` folders below the root", () => {
		const paths = ["0.css", "one/1.css", "one/two/2.css", "one/two/three/3.css"];
		expect(walk(paths, 0)).toEqual(["0.css"]);
		expect(walk(paths, 2)).toEqual(["0.css", "one/1.css", "one/two/2.css"]);
	});

	it("lists a folder only when it reaches it", () => {
		const { list, listed } = tree(["a.css", "one/b.css", "one/two/c.css", "x/d.css"]);
		const walked = walkStylesheets("/r", list);
		expect(walked.next().value).toBe("/r/a.css");
		expect(listed).toEqual(["/r"]);
		expect(walked.next().value).toBe("/r/one/b.css");
		expect(listed).toEqual(["/r", "/r/one"]);
	});
});

describe("the entry walk", () => {
	it("tests stylesheets within its bounds, CSS modules left out", () => {
		const paths = ["a.module.css", "a/b/c/d/e/f/six.css", "a/b/c/d/e/f/g/seven.css", "z.css"];
		expect([...entryWalkThrough("/r", tree(paths).list)]).toEqual([
			"/r/z.css",
			"/r/a/b/c/d/e/f/six.css",
		]);
		expect(CSS_ENTRY_WALK).toEqual({ maxDepth: 6, limit: 200 });
	});

	it("lists no folder past its budget", () => {
		const paths = ["one/two/deep.css"];
		for (let i = 0; i < CSS_ENTRY_WALK.limit; i++) paths.push(`f${String(i).padStart(3, "0")}.css`);
		const { list, listed } = tree(paths);
		expect([...entryWalkThrough("/r", list)]).toHaveLength(CSS_ENTRY_WALK.limit);
		expect(listed).toEqual(["/r"]);
	});

	it("spends its budget on files that could be the entry", () => {
		const paths = ["src/z/theme.css"];
		for (let i = 0; i < 250; i++) paths.push(`src/a/f${String(i).padStart(3, "0")}.css`);
		for (let i = 0; i < 50; i++) paths.push(`src/m${i}.module.css`);
		const tested = [...entryWalkThrough("/r", tree(paths).list)];
		expect(tested).toHaveLength(200);
		expect(tested.some((path) => path.endsWith(".module.css"))).toBe(false);
		expect(tested.at(-1)).toBe("/r/src/a/f199.css");
	});
});

describe("entryWalk — the walk over a host's list", () => {
	it("tests what the walk over the same folders tests, in the same order", () => {
		const paths = [
			"B.css",
			"a.css",
			".hidden.css",
			"app/x.css",
			"app-shell/x.css",
			"app/nested/y.css",
			"lib/styles/main.css",
			"lib/Button.module.css",
			"public/theme.css",
			".storybook/preview.css",
			"node_modules/pkg/theme.css",
			"a/b/c/d/e/f/six.css",
			"a/b/c/d/e/f/g/seven.css",
		];
		const listed = entryWalk(
			"/r",
			[...paths].reverse().map((path) => `/r/${path}`),
		);
		expect(listed).toEqual([...entryWalkThrough("/r", tree(paths).list)]);
		expect(listed.map((path) => path.slice(3))).toEqual([
			".hidden.css",
			"B.css",
			"a.css",
			"app/x.css",
			"app-shell/x.css",
			"app/nested/y.css",
			"lib/styles/main.css",
			"a/b/c/d/e/f/six.css",
		]);
	});

	it("reads a Windows path and a root with a trailing separator, and answers paths as given", () => {
		expect(
			entryWalk("C:\\proj\\", [
				"C:\\proj\\app-shell\\x.css",
				"C:\\proj\\app\\x.css",
				"C:\\proj\\public\\theme.css",
				"C:\\other\\x.css",
				"C:\\projector\\x.css",
			]),
		).toEqual(["C:\\proj\\app\\x.css", "C:\\proj\\app-shell\\x.css"]);
	});
});
