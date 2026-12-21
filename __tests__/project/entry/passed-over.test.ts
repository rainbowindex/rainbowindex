/**
 * A candidate path the walk passes over is reported (`RI-1620`), once, on every
 * surface that walks.
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createProjectShelf } from "../../../src/project/node/project.js";
import { codesOf, withCode } from "../../helpers/kit/diagnostics.js";
import { write } from "../../helpers/fs/test-project.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "./shapes.js";
import { expectPassedOver, projectSuite } from "./surfaces.js";

const { root, build, postcssPass, writeBarrelProject, lintSession } = projectSuite();

describe("a candidate the walk passes over is reported", () => {
	// An entry on a candidate path whose one `@import` goes through an alias only
	// the bundler knows. The lookup cannot open it, so the file is only a guess at
	// the entry, and the walk finds a stylesheet that shows a theme — which is
	// then the entry, and `build` compiles none of the barrel's own rules. That
	// answer stands, but it is said, once, on every channel the project has: the
	// command, the lint session, and the barrel's own PostCSS pass.
	//
	// Where the walk finds the token file the import meant, the entry model asks
	// every one of those channels. Here it finds an unrelated stylesheet first —
	// the token file is a second entry (RI-1619), and the barrel is still the
	// file passed over — and the session is built again once the barrel goes.
	it("when the walk finds an unrelated themed stylesheet", async () => {
		const entry = "docs/demo.css";
		writeBarrelProject();
		write(root(), entry, "@color {\n\tadmin: 0.2 30;\n}\n.demo {\n\tcolor: red;\n}\n");
		const barrel = join(root(), "src/index.css");
		const passed = {
			candidate: barrel,
			unread: "@/styles/tokens.css",
			entry: join(root(), entry),
			alias: true,
		};

		// `build`: the walk's entry is compiled, without the barrel's `h1`, and
		// what it says names the barrel — once.
		const built = await build({ globs: ["src/**/*.tsx"] });
		expect(built.value.cssFile).toBe(passed.entry);
		expect(built.value.css).not.toContain("font-size: 2rem");
		const reported = withCode(built, "RI-1620");
		expect(reported).toHaveLength(1);
		expectPassedOver(reported[0], passed);

		// The lint rules' session, read as a new process reads it: the same
		// entry, and the same finding in its diagnostics.
		const shelf = createProjectShelf();
		const diagnostics = withCode(lintSession(undefined, shelf).diagnostics, "RI-1620");
		expect(diagnostics).toHaveLength(1);
		expectPassedOver(diagnostics[0], passed);

		// One PostCSS pass per file: the barrel's own pass reports it, and the
		// entry's does not repeat it.
		const onBarrel = withCode(await postcssPass("src/index.css"), "RI-1620");
		expect(onBarrel).toHaveLength(1);
		expectPassedOver(onBarrel[0], passed);
		expect(codesOf(await postcssPass(entry))).not.toContain("RI-1620");

		// The barrel goes and the entry stays where it is. The lint session is built
		// again, not handed back with a finding that is no longer true.
		rmSync(barrel);
		expect(codesOf(lintSession(undefined, shelf).diagnostics)).not.toContain("RI-1620");
	});

	it("is not reported where nothing of the guess is lost", async () => {
		// The walk's entry imports the guess, so the guess's own rules are compiled
		// with it and its compile reports the import it could not read (RI-1041).
		write(root(), "src/index.css", '@import "./missing-reset.css";\nh1 {\n\tfont-size: 2rem;\n}\n');
		write(root(), "lib/app.css", `@import "../src/index.css";\n${ALIAS_TOKENS}`);
		const { value, codes } = await build();
		expect(value.cssFile).toBe(join(root(), "lib/app.css"));
		expect(value.css).toContain("font-size: 2rem");
		expect(codes).toContain("RI-1041");
		expect(codes).not.toContain("RI-1620");
	});

	it("is not reported where the guess stands, or where a candidate settles the entry", async () => {
		// Nothing the walk finds shows a theme, so the guess is the entry, and its
		// compile says RI-1041 about the import.
		write(root(), "src/index.css", ALIAS_BARREL);
		const guess = await build();
		expect(guess.value.cssFile).toBe(join(root(), "src/index.css"));
		expect(guess.codes).toContain("RI-1041");
		expect(guess.codes).not.toContain("RI-1620");

		// A candidate path that shows a theme settles it, and nothing is walked.
		write(root(), "src/styles/tokens.css", ALIAS_TOKENS);
		write(root(), "src/app.css", '@import "./styles/tokens.css";\n');
		const settled = await build();
		expect(settled.value.cssFile).toBe(join(root(), "src/app.css"));
		expect(settled.codes).not.toContain("RI-1620");
	});
});
