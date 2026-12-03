/**
 * A candidate path the walk passes over is reported (`RI-1620`), once, on every
 * surface that walks. The setup and the history of the lookup are
 * surfaces.ts's.
 */

import { rmSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { captureTerminal } from "../../helpers/console.js";
import { codesOf, withCode } from "../../helpers/diagnostics.js";
import { read, testProject, write } from "../../helpers/test-project.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "../entry-model.shapes.js";
import { asANewProcess, expectAliasFix, surfacesOf } from "./surfaces.js";

const out = captureTerminal();

let root: string;

beforeEach(() => {
	root = testProject({}, { perTest: true });
});

const { printed, runBuild, postcssPass, writeBarrelProject } = surfacesOf(() => root, out);

describe("a candidate the walk passes over is reported", () => {
	// An entry on a candidate path whose one `@import` goes through an alias only
	// the bundler knows. The lookup cannot open it, so the file is only a guess at
	// the entry, and the walk finds the token file the import meant — which is
	// then the entry: `build` compiles the tokens and none of the barrel's own
	// rules. That answer stands, but it is said out loud, once, on every channel
	// the project has: the command's output, the lint session, and the barrel's
	// own PostCSS pass.

	// When the walk finds the token file the import meant, the project is the
	// entry-model table's row "a barrel whose token import goes through an alias
	// nothing declares", which asks every one of those channels; here the walk
	// finds another stylesheet first, and the session is built again once the
	// barrel goes.
	// The walk takes the first stylesheet that declares a theme, and here that is
	// an unrelated one in `docs/` — the token file is a second entry (RI-1619), and
	// the barrel is still the file passed over.
	it("when the walk finds an unrelated themed stylesheet", async () => {
		const entry = "docs/demo.css";
		writeBarrelProject();
		write(root, entry, "@color {\n\tadmin: 0.2 30;\n}\n.demo {\n\tcolor: red;\n}\n");
		const barrel = join(root, "src/index.css");
		const chosen = join(root, entry);
		const says = (message: string | undefined) => {
			expect(message).toContain("[RI-1620]");
			expect(message).toContain(`"${barrel}"`);
			expect(message).toContain('"@/styles/tokens.css"');
			expect(message).toContain(`"${chosen}"`);
			// The import is written as an alias, so it names where to declare one.
			expectAliasFix(message);
		};

		// `build`: the walk's entry is compiled, without the barrel's `h1`, and the
		// output says why, with the page to read — once.
		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.cssFile).toBe(chosen);
		expect(build.css).not.toContain("font-size: 2rem");
		const reported = withCode(printed(), "RI-1620");
		expect(reported).toHaveLength(1);
		says(reported[0]);
		expect(out.errors).toContain("  https://rainbowindex.dev/d/RI-1620");

		// The lint rules' session: the same entry, and the same finding in its
		// diagnostics.
		asANewProcess();
		const session = getProjectTheme({ cwd: root });
		const diagnostics = withCode(session?.diagnostics ?? [], "RI-1620");
		expect(diagnostics).toHaveLength(1);
		says(diagnostics[0]);

		// One PostCSS pass per file: the barrel's own pass reports it, and the
		// entry's does not repeat it.
		const onBarrel = withCode(await postcssPass(ALIAS_BARREL, barrel), "RI-1620");
		expect(onBarrel).toHaveLength(1);
		says(onBarrel[0]);
		expect(codesOf(await postcssPass(read(root, entry), chosen))).not.toContain("RI-1620");

		// The barrel goes and the entry stays where it is. The lint session is built
		// again, not handed back with a finding that is no longer true.
		rmSync(barrel);
		const after = getProjectTheme({ cwd: root });
		expect(codesOf(after?.diagnostics ?? [])).not.toContain("RI-1620");
	});

	it("is not reported where nothing of the guess is lost", async () => {
		// The walk's entry imports the guess, so the guess's own rules are compiled
		// with it and its compile reports the import it could not read (RI-1041).
		write(root, "src/index.css", '@import "./missing-reset.css";\nh1 {\n\tfont-size: 2rem;\n}\n');
		write(root, "lib/app.css", `@import "../src/index.css";\n${ALIAS_TOKENS}`);
		const build = await runBuild();
		expect(build.cssFile).toBe(join(root, "lib/app.css"));
		expect(build.css).toContain("font-size: 2rem");
		expect(codesOf(printed())).toContain("RI-1041");
		expect(codesOf(printed())).not.toContain("RI-1620");
	});

	it("is not reported where the guess stands, or where a candidate settles the entry", async () => {
		// Nothing the walk finds shows a theme, so the guess is the entry, and its
		// compile says RI-1041 about the import.
		write(root, "src/index.css", ALIAS_BARREL);
		expect((await runBuild()).cssFile).toBe(join(root, "src/index.css"));
		expect(codesOf(printed())).toContain("RI-1041");
		expect(codesOf(printed())).not.toContain("RI-1620");

		// A candidate path that shows a theme settles it, and nothing is walked.
		write(root, "src/styles/tokens.css", ALIAS_TOKENS);
		write(root, "src/app.css", '@import "./styles/tokens.css";\n');
		expect((await runBuild()).cssFile).toBe(join(root, "src/app.css"));
		expect(codesOf(printed())).not.toContain("RI-1620");
	});
});
