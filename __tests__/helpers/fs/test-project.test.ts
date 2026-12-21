import { existsSync, mkdirSync, realpathSync, statSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
	files,
	opensEitherCase,
	QUIET_PAGE,
	quietProject,
	read,
	rewrite,
	testProject,
	write,
} from "./test-project.js";

let blockShared: string | undefined;

describe("testProject — made while a block is collected", () => {
	const shared = testProject({ "src/index.css": "a {}" });
	blockShared = shared;
	let seen: string | undefined;

	it("is one directory for the block's tests, holding the files it was given", () => {
		expect(files(shared)).toEqual({ "src/index.css": "a {}" });
		seen = shared;
	});

	it("is still there for the next test", () => {
		expect(seen).toBe(shared);
		expect(existsSync(shared)).toBe(true);
	});

	it("is its own one spelling, so a path built on it is the path the compiler answers", () => {
		expect(realpathSync.native(shared)).toBe(shared);
	});
});

describe("testProject — after the block that made it", () => {
	it("is gone", () => {
		expect(blockShared).toBeDefined();
		expect(existsSync(blockShared as string)).toBe(false);
	});
});

describe("testProject — made while a test runs", () => {
	let made: string | undefined;

	it("is the test's own", () => {
		made = testProject({ "a.txt": "x" });
		expect(existsSync(made)).toBe(true);
	});

	it("is gone once that test has finished, though nothing asked for it", () => {
		// A collection-time `afterAll` registered from inside a running test never
		// runs, which is how a directory made in a test body outlived the run.
		expect(made).toBeDefined();
		expect(existsSync(made as string)).toBe(false);
	});
});

describe("testProject — perTest", () => {
	let fromBeforeEach: string | undefined;
	const all: string[] = [];

	beforeEach(() => {
		fromBeforeEach = testProject({}, { perTest: true });
		all.push(fromBeforeEach);
	});

	it("gives each test a fresh directory from a beforeEach", () => {
		expect(existsSync(fromBeforeEach as string)).toBe(true);
	});

	it("and removes the last one before the next is made", () => {
		expect(all).toHaveLength(2);
		expect(all[0]).not.toBe(all[1]);
		expect(existsSync(all[0])).toBe(false);
		expect(existsSync(all[1])).toBe(true);
	});
});

describe("testProject — perTest outside a test", () => {
	let thrown: unknown;
	try {
		testProject({}, { perTest: true });
	} catch (error) {
		thrown = error;
	}

	it("throws while a block is collected rather than sharing one directory", () => {
		expect(String(thrown)).toContain("needs a running test");
	});
});

describe("testProject — from a beforeAll", () => {
	let thrown: unknown;
	beforeAll(() => {
		try {
			testProject();
		} catch (error) {
			thrown = error;
		}
	});

	it("throws, since no hook it could register there would run", () => {
		expect(String(thrown)).toContain("cannot be called in a beforeAll or afterAll");
	});
});

describe("write", () => {
	it("makes the folders on the way and answers the absolute path", () => {
		const root = testProject();
		const path = write(root, "deep/er/file.css", "b {}");
		expect(path).toBe(join(root, "deep/er/file.css"));
		expect(files(root)).toEqual({ "deep/er/file.css": "b {}" });
	});

	it.each(["../escape.txt", "/etc/escape.txt", "", "."])(
		"refuses %j, which is not a file under the root",
		(rel) => {
			const root = testProject();
			expect(() => write(root, rel, "x")).toThrow(/keeps to its root/);
		},
	);
});

describe("opensEitherCase", () => {
	it("says whether the volume opens a file under another case, and answers the same again", () => {
		const root = testProject({ "lower.css": "" });
		expect(opensEitherCase()).toBe(existsSync(join(root, "LOWER.css")));
		expect(opensEitherCase()).toBe(opensEitherCase());
	});
});

describe("read", () => {
	it("reads a file under the root, and refuses one outside it", () => {
		const root = testProject({ "a/b.txt": "b" });
		expect(read(root, "a/b.txt")).toBe("b");
		expect(() => read(root, "../a/b.txt")).toThrow(/keeps to its root/);
	});
});

describe("files", () => {
	it("lists every file by its `/` path, sorted, and leaves symbolic links out", () => {
		const root = testProject({ "b.txt": "2", "a/z.txt": "1", "a/b.txt": "0" });
		mkdirSync(join(root, "node_modules"));
		symlinkSync(join(root, "a"), join(root, "node_modules", "linked"), "dir");
		symlinkSync(join(root, "b.txt"), join(root, "c.txt"));
		expect(Object.entries(files(root))).toEqual([
			["a/b.txt", "0"],
			["a/z.txt", "1"],
			["b.txt", "2"],
		]);
	});
});

describe("rewrite and quietProject", () => {
	it("writes a file and moves its modification time past the read before it", () => {
		const root = testProject({ "a.css": "a {}" });
		const before = statSync(join(root, "a.css")).mtimeMs;
		const path = rewrite(root, "a.css", "b {}");
		expect(files(root)).toEqual({ "a.css": "b {}" });
		expect(statSync(path).mtimeMs).toBeGreaterThan(before + 30_000);
	});

	it("is a project holding the quiet page alone", () => {
		expect(files(quietProject())).toEqual(QUIET_PAGE);
	});
});
