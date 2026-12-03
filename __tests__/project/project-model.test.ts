/**
 * The project model: a project's entry, and everything read to find it, read
 * once per change rather than once per question (src/project/project.ts).
 *
 * What is counted here is the one thing that proves the reads are shared: how
 * often the plugin reads each stylesheet off disk over a run of passes — the
 * entry, `rainbowindex.json`, every candidate path and each candidate's imports
 * are the project's, read once, not once per pass.
 */

import * as fs from "node:fs";
import { basename, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	heldReading,
	KEPT_FOR_LINTING,
	nodeReading,
	type ProjectOptions,
} from "../../src/project/project.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";
import { entryPathOf } from "../helpers/entry-lookup.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { runPostcss } from "../helpers/postcss.js";
import { testProject, write, ACTIVATE } from "../helpers/test-project.js";

vi.mock("node:fs", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:fs")>();
	return { ...actual, default: actual, readFileSync: vi.fn(actual.readFileSync) };
});

/** The disk as the test reads it, which the counts leave out. */
const disk = await vi.importActual<typeof import("node:fs")>("node:fs");

let dir: string;
beforeEach(() => {
	dir = testProject({}, { perTest: true });
});

/** Write `rel` again, and move its mtime on, so no clock can miss the change. */
function rewrite(rel: string, content: string): void {
	const path = write(dir, rel, content);
	const later = new Date(Date.now() + 10_000);
	disk.utimesSync(path, later, later);
}

/** How many times the plugin read each stylesheet off disk since the last call, by file name. */
function readsSinceLast(): Record<string, number> {
	const counts: Record<string, number> = {};
	for (const [path] of vi.mocked(fs.readFileSync).mock.calls) {
		const name = typeof path === "string" ? basename(path) : "";
		if (name.endsWith(".css")) counts[name] = (counts[name] ?? 0) + 1;
	}
	vi.mocked(fs.readFileSync).mockClear();
	return counts;
}

/** One PostCSS pass over `rel`, handed over as a bundler hands it: the file's text. */
async function pass(rel: string): Promise<string> {
	const from = join(dir, rel);
	return (await runPostcss(disk.readFileSync(from, "utf8"), { cwd: dir, from })).css;
}

describe("a PostCSS run reads each stylesheet once per change", () => {
	beforeEach(() => {
		write(dir, "src/index.css", `${ACTIVATE}@import "./tokens.css";\nh1 {\n\tmargin: 0;\n}\n`);
		write(dir, "src/tokens.css", BRAND_COLOR);
		write(dir, "src/shared.css", ".shared {\n\tcolor: red;\n}\n");
		for (const name of ["a", "b", "c"]) {
			write(
				dir,
				`src/${name}.module.css`,
				`@import "./shared.css";\n.${name} {\n\t@apply bg-brand-500;\n}\n`,
			);
		}
		readsSinceLast();
	});

	it("reads the entry and its partial for the project, not per pass, and a module's own import at most once per pass", async () => {
		await pass("src/index.css");
		const entryPass = readsSinceLast();
		expect(entryPass["index.css"] ?? 0, "the entry, for the project").toBeLessThanOrEqual(1);
		// For the project, and for the entry's own pass: its tree inliner opens
		// each local import to see whether it applies classes.
		expect(entryPass["tokens.css"] ?? 0, "the partial").toBeLessThanOrEqual(2);

		for (const name of ["a", "b", "c"]) {
			expect(await pass(`src/${name}.module.css`)).toContain("--color-brand-500");
		}
		const modulePasses = readsSinceLast();
		expect(modulePasses["index.css"] ?? 0, "the project is kept").toBe(0);
		expect(modulePasses["tokens.css"] ?? 0, "the project is kept").toBe(0);
		expect(modulePasses["shared.css"] ?? 0, "once per pass at most").toBeLessThanOrEqual(3);
	});

	it("reads the project again when a file it rests on changes, and only then", async () => {
		/** The brand token a module's own layer declares. */
		const brand = (css: string) => /--color-brand-500:[^;]*/.exec(css)?.[0];
		await pass("src/a.module.css");
		readsSinceLast();
		const before = brand(await pass("src/b.module.css"));
		expect(readsSinceLast()).toEqual({ "shared.css": 1 });

		rewrite("src/tokens.css", "@color {\n\tbrand: 0.2 20;\n}\n");
		const after = brand(await pass("src/c.module.css"));
		expect(after).toBeDefined();
		expect(after, "the edited token reaches the next pass").not.toBe(before);
		expect(readsSinceLast()).toEqual({ "index.css": 1, "tokens.css": 1, "shared.css": 1 });
	});
});

describe("the project a reading opens", () => {
	/** The project the Node reading of `dir` opens with `options`. */
	const opened = (options?: ProjectOptions) => nodeReading(dir, options).project();

	const THEME = BRAND_COLOR;
	const ADMIN = "@color {\n\tadmin: 0.18 120;\n}\n";

	it("is the same project while nothing it read changed", () => {
		write(dir, "src/index.css", THEME);
		expect(opened()).toBe(opened());
	});

	it("is read again each time for a caller with a resolver of its own, which keeps the project itself", () => {
		// The resolver is part of what was asked, and only its owner knows how
		// long its answers stay valid — so the model keeps nothing, each held
		// reading reads its own, and the Node path beside it is kept as before.
		write(dir, "src/index.css", THEME);
		const imports = createNodeImportResolver({ cwd: dir });
		const first = heldReading(dir, imports).project();
		expect(entryPathOf(first.lookup)).toBe(join(dir, "src/index.css"));
		expect(heldReading(dir, imports).project()).not.toBe(first);
		expect(opened()).toBe(opened());
	});

	it("sees an entry written on a candidate path it probed and found empty", () => {
		write(dir, "lib/styles/main.css", THEME);
		expect(entryPathOf(opened().lookup)).toBe(join(dir, "lib/styles/main.css"));
		write(dir, "src/index.css", ADMIN);
		expect(entryPathOf(opened().lookup)).toBe(join(dir, "src/index.css"));
	});

	it("sees a stylesheet written where the walk found none — unless it stamps no folder, as the lint rules do", () => {
		write(dir, "lib/styles/main.css", THEME);
		expect(entryPathOf(opened().lookup)).toBe(join(dir, "lib/styles/main.css"));
		expect(entryPathOf(opened({ stampFolders: false }).lookup)).toBe(
			join(dir, "lib/styles/main.css"),
		);

		// A folder the walk reads first, holding an entry of its own.
		write(dir, "app/theme.css", ADMIN);
		expect(entryPathOf(opened().lookup)).toBe(join(dir, "app/theme.css"));
		expect(entryPathOf(opened({ stampFolders: false }).lookup)).toBe(
			join(dir, "lib/styles/main.css"),
		);
	});

	it("keeps an answer resting on a package nothing provides only when told to", () => {
		write(dir, "src/index.css", `@import "not-installed/theme.css";\n${THEME}`);
		// Stamping no folder is not keeping a miss: the two are separate decisions.
		expect(opened({ stampFolders: false })).not.toBe(opened({ stampFolders: false }));
		const kept = opened({ keepPackageMisses: true });
		expect(opened({ keepPackageMisses: true })).toBe(kept);
		expect(opened(KEPT_FOR_LINTING)).toBe(opened(KEPT_FOR_LINTING));
	});

	it("is read again each time when a stylesheet names a package nothing provides", () => {
		write(dir, "src/index.css", `@import "not-installed/theme.css";\n${THEME}`);
		// Installing the package changes the answer, and no stamp would see it.
		expect(opened()).not.toBe(opened());
	});
});
