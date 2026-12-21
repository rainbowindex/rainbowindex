import {
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, beforeAll, beforeEach, expect, onTestFinished } from "vitest";
import { pathUnder, posixRelative } from "../checkout/paths.js";
import { lazy } from "../../../src/memo.js";

/**
 * The line that makes a stylesheet an entry the compiler reads: every suite
 * that writes one starts it with this, or with {@link entry}, rather than a
 * copy of its own — whole or as the head of a longer literal. The harness
 * holds every written string that contains the line to that rule
 * (core/harness.test.ts).
 */
export const ACTIVATE = '@import "rainbowindex";\n';

/**
 * An entry stylesheet: the activation line, then `css`.
 *
 *     entry("@color { brand: 0.18 330; }\n") // '@import "rainbowindex";\n@color { … }\n'
 */
export const entry = (css = ""): string => ACTIVATE + css;

/** A project's files: paths relative to its root, `/`-separated, and their text. */
export type ProjectFiles = Readonly<Record<string, string>>;

export interface TestProjectOptions {
	/**
	 * Say that the directory is the running test's own. Without it the scope is
	 * read from where the call is made (see {@link testProject}); with it, a call
	 * made while no test runs throws instead of quietly sharing one directory
	 * between every test of a block.
	 */
	readonly perTest?: boolean;
}

function remove(root: string): void {
	rmSync(root, { recursive: true, force: true });
}

/**
 * The test file whose hooks have started to run. This `beforeAll` is
 * registered while the importing file is collected, at its top level and ahead
 * of its own hooks, so it runs before every other hook of that file: once it
 * has, a call that finds no running test is in a `beforeAll` or `afterAll`.
 */
let runningFile: string | undefined;
beforeAll(() => {
	runningFile = expect.getState().testPath;
});

/**
 * A project directory for a test to write into and root a surface at: the
 * PostCSS plugin's `cwd`, `compileScannedProject`'s, a CLI command's.
 *
 * Rooted at the repository instead, a compile scans every class-like string in
 * `src/` along with the test's own input, so the CSS and the warnings a test
 * asserts on change whenever unrelated source does. Here the scan finds the
 * files the test wrote, and nothing when it wrote none.
 *
 * The directory lives as long as the scope that made it:
 *
 * - made while tests are collected — a file's top level, a `describe` body — it
 *   is shared by that block's tests and removed after the last of them;
 * - made while a test runs — its body, or a `beforeEach` — it is that test's
 *   own and removed when the test finishes (`onTestFinished`), pass or fail.
 *
 * A `beforeAll` or `afterAll` is neither — vitest runs no hook registered from
 * one, so a directory made there would never be removed — and a call from one
 * throws. So does `perTest: true` outside a running test. Either way the
 * directory made for the call is removed before it throws.
 *
 * The root is the one spelling of itself: `tmpdir()` is a symlink on macOS
 * (`/var` → `/private/var`), and the compiler answers with the file identity a
 * path resolves to (src/project/node/file-identity.ts), so a test that compared
 * `join(root, …)` against an answer would be comparing two spellings of one
 * file. Every temporary directory a test makes should come from here, so that
 * rule is kept in one place.
 */
export function testProject(files: ProjectFiles = {}, options: TestProjectOptions = {}): string {
	const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ri-test-project-")));
	try {
		onTestFinished(() => remove(root));
	} catch (error) {
		// No test is running (vitest throws for exactly that).
		let why: string | null = null;
		if (runningFile === expect.getState().testPath) {
			why =
				"testProject() cannot be called in a beforeAll or afterAll, where vitest runs no hook it registers";
		} else if (options.perTest === true) {
			why = "testProject({ perTest: true }) needs a running test";
		}
		if (why !== null) {
			remove(root);
			throw new Error(
				`${why}: call it in the describe body for a directory the block shares, or in the test or a beforeEach for one of its own.`,
				{ cause: error },
			);
		}
		// The call is part of collecting a block, whose `afterAll` runs.
		afterAll(() => remove(root));
	}
	for (const [path, content] of Object.entries(files)) write(root, path, content);
	return root;
}

/**
 * Whether the volume under `tmpdir()` opens one file under two cases, as macOS
 * APFS and Windows NTFS do and Linux ext4 does not: a property of the volume,
 * not of `process.platform`. Probed once per process, on a project of its own,
 * so it may be asked where a block is collected:
 *
 *     describe.runIf(opensEitherCase())("a case-blind disk", () => { … });
 */
export const opensEitherCase: () => boolean = lazy(() => {
	const probe = write(testProject(), "probe.css", "");
	try {
		return realpathSync.native(join(dirname(probe), "Probe.css")) === probe;
	} catch {
		return false;
	}
});

/**
 * Write `content` to `rel` under `root`, making the folders on the way, and
 * answer the file's absolute path. `rel` stays under `root`: an absolute path
 * or one that climbs out throws, so a test can never write into the checkout.
 */
export function write(root: string, rel: string, content: string): string {
	const path = pathUnder(root, rel);
	if (path === null) {
		throw new Error(`write() keeps to its root: "${rel}" is not a file under ${root}.`);
	}
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, content);
	return path;
}

/**
 * {@link write}, then move the file's modification time a minute on: a cache
 * that stamps a file by its mtime (the project model, the CSS-file walk, the
 * lint session) sees the change even when the write lands within the clock
 * resolution of the read before it.
 */
export function rewrite(root: string, rel: string, content: string): string {
	const path = write(root, rel, content);
	const later = new Date(Date.now() + 60_000);
	utimesSync(path, later, later);
	return path;
}

/** The one page {@link quietProject} holds: markup with no class in it. */
export const QUIET_PAGE: ProjectFiles = { "index.html": "<main></main>\n" };

/**
 * A project whose scan finds nothing: the root to compile an entry in when
 * the classes a test asserts on come from the entry itself (`@apply`, a
 * registered property), so no scanned class can add a rule or a warning. It
 * lives as long as the scope that made it, as {@link testProject}'s does.
 */
export const quietProject = (options: TestProjectOptions = {}): string =>
	testProject(QUIET_PAGE, options);

/**
 * The text of `rel` under `root`, as {@link write} left it or a command wrote
 * it. `rel` stays under `root`, as it does for `write`.
 */
export function read(root: string, rel: string): string {
	const path = pathUnder(root, rel);
	if (path === null) {
		throw new Error(`read() keeps to its root: "${rel}" is not a file under ${root}.`);
	}
	return readFileSync(path, "utf8");
}

/**
 * Every file under `root` and its text, keyed by its path relative to `root`
 * with `/` separators, sorted by that path. Symbolic links are
 * neither followed nor listed: a project that links `node_modules/rainbowindex`
 * to the checkout reads as its own files alone.
 */
export function files(root: string): Record<string, string> {
	const found: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.isFile()) found.push(path);
		}
	};
	walk(root);
	const out: Record<string, string> = {};
	for (const rel of found.map((path) => posixRelative(root, path)).sort()) {
		out[rel] = readFileSync(join(root, rel), "utf8");
	}
	return out;
}

/**
 * A project of its own for every test of the file it is called in, holding
 * `files`: called once, at the file's top level, it answers the running test's
 * root. Asked outside a test, it throws rather than hand back the last one's.
 *
 *     const dir = perTestProject();
 *     it("…", () => write(dir(), "src/index.css", entry()));
 */
export function perTestProject(files: ProjectFiles = {}): () => string {
	let current: string | undefined;
	beforeEach(() => {
		current = testProject(files, { perTest: true });
	});
	return () => {
		if (current === undefined) throw new Error("perTestProject(): no test is running.");
		return current;
	};
}
