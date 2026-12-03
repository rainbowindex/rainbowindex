/**
 * Which stylesheet is the entry: not one that only applies classes, and the
 * file importing a theme kept in `@import`-ed partials. The setup and the
 * history of the lookup are surfaces.ts's.
 */

import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { findCSSEntry } from "../../helpers/entry-kind.js";
import { entryOnDisk } from "../../helpers/entry-lookup.js";
import { DISCARD } from "../../../src/report.js";
import { captureTerminal } from "../../helpers/console.js";
import { ACTIVATE, testProject, write } from "../../helpers/test-project.js";
import { surfacesOf, THEME } from "./surfaces.js";

const out = captureTerminal();

let root: string;

beforeEach(() => {
	root = testProject({}, { perTest: true });
});

const { runBuild } = surfacesOf(() => root, out);

describe("a stylesheet that only applies classes is not the entry", () => {
	// The compiler stopped treating one as an entry (compile/reference.ts), so
	// the lookup every command and every lint rule shares had to stop too:
	// `src/index.css` holding one `@apply` beat the real entry, and each of
	// them then built the project's theme out of a file that declares none.
	const MODULE = ".card {\n\t@apply flex;\n}\n";

	it("loses the candidate probe to the stylesheet that declares the theme", () => {
		write(root, "src/index.css", MODULE);
		write(root, "src/styles.css", THEME);
		expect(findCSSEntry(root)).toBe(join(root, "src/styles.css"));
		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "src/styles.css"));
	});

	it("loses the tree walk too, and leaves a project of only modules with no entry", () => {
		write(root, "src/ui/Button.module.css", MODULE);
		expect(findCSSEntry(root)).toBeNull();
		expect(entryOnDisk(root, DISCARD)).toBeNull();
	});

	it("is still the entry when a command names it, which is the caller's call", () => {
		write(root, "src/index.css", MODULE);
		expect(entryOnDisk(root, DISCARD, { named: "src/index.css" })).toBe(
			join(root, "src/index.css"),
		);
	});

	it("is what `build` compiles against, so the two agree", async () => {
		write(root, "src/index.css", MODULE);
		write(root, "src/styles.css", THEME);
		write(root, "src/App.tsx", '<div className="bg-zebra-500" />');
		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.cssFile).toBe(join(root, "src/styles.css"));
		expect(build.css).toContain(".bg-zebra-500");
	});
});

describe("a theme kept in @import-ed partials belongs to the file importing them", () => {
	// The lookup judged a candidate's text AS AUTHORED, while the compiler judges
	// it with its imports inlined (project/entry-kind.ts). So for the shape where
	// the entry holds nothing but `@import`s and a rule, the lookup answered with
	// one of the partials: `build`, the `generate-*` commands and every lint rule
	// compiled a theme assembled out of half the project, while the PostCSS
	// compile of the real entry saw the whole one.
	// A partial: part of a theme, and nothing about where the stylesheet is built.
	// The package import is what says that, and it belongs to the entry — a
	// partial carrying one is an entry itself, which is the case below.
	const TOKENS = "@color { zebra: 0.18 330; }\n";
	const ROLES = "@color {\n\taccent: zebra-500;\n}\n";

	it("wins the candidate probe against the partial it imports", () => {
		write(root, "src/index.css", '@import "./css/tokens.css";\n.btn {\n\t@apply px-4;\n}\n');
		write(root, "src/css/tokens.css", TOKENS);

		expect(findCSSEntry(root)).toBe(join(root, "src/index.css"));
		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "src/index.css"));
	});

	it("wins the tree walk against the partials it imports", () => {
		// `app.css` sorts before both partials here, but the walk used to reject it
		// outright and answer with `roles.css` — the first file whose own text
		// declares something.
		write(
			root,
			"src/css/app.css",
			'@import "./tokens.css";\n@import "./roles.css";\n.btn { @apply px-4; }\n',
		);
		write(root, "src/css/tokens.css", TOKENS);
		write(root, "src/css/roles.css", ROLES);

		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "src/css/app.css"));
	});

	it("is what `build` compiles, so the whole theme reaches the output", async () => {
		// The shape the PostCSS compile of this same file already handled: the
		// entry applies a class of its own, so it activates on its own text, and
		// only the KIND question needed the imports inlined.
		write(
			root,
			"src/index.css",
			'@import "./css/tokens.css";\n@import "./css/roles.css";\n.btn {\n\t@apply px-4;\n}\n',
		);
		write(root, "src/css/tokens.css", TOKENS);
		write(root, "src/css/roles.css", ROLES);
		write(root, "src/App.tsx", '<div className="bg-accent" />');

		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.cssFile).toBe(join(root, "src/index.css"));
		// `accent` is declared in the second partial and reads the first one's
		// scale: an entry resolved to either partial alone cannot compile it.
		expect(build.css).toContain(".bg-accent");
		expect(build.css).toContain("--color-accent");
	});

	it("is the importing file even when it holds nothing but the imports", async () => {
		// No Rainbow Index content of its own at all, which is how a project that
		// keeps `src/index.css` as a list of imports is written.
		write(root, "src/index.css", '@import "./css/tokens.css";\n@import "./css/roles.css";\n');
		write(root, "src/css/tokens.css", TOKENS);
		write(root, "src/css/roles.css", ROLES);
		write(root, "src/App.tsx", '<div className="bg-accent" />');

		expect(findCSSEntry(root)).toBe(join(root, "src/index.css"));
		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.cssFile).toBe(join(root, "src/index.css"));
		expect(build.css).toContain("--color-accent");
	});

	it("is what the lint rules read the theme from", () => {
		write(root, "src/index.css", '@import "./css/tokens.css";\n');
		write(root, "src/css/tokens.css", TOKENS);

		const theme = getProjectTheme({ cwd: root });
		expect(theme).not.toBeNull();
		expect(theme?.inspector.validate("bg-zebra-500")).toEqual({ ok: true });
	});

	// The partial carrying the package import is the entry-model table's row "a
	// package import inside a token file the conventional entry imports": the
	// import does not move the entry off the candidate path, and every surface,
	// `build` among them, is asked so.

	it("is the importing file when it assembles a partial no entry builds", async () => {
		// One import of an entry and one of a plain partial: refusing it would lose
		// the roles only this file assembles, so it stays the entry.
		write(
			root,
			"src/index.css",
			'@import "./css/tokens.css";\n@import "./css/roles.css";\n.btn {\n\t@apply px-4;\n}\n',
		);
		write(root, "src/css/tokens.css", `${ACTIVATE}${TOKENS}`);
		write(root, "src/css/roles.css", ROLES);
		write(root, "src/App.tsx", '<div className="bg-accent" />');

		expect(findCSSEntry(root)).toBe(join(root, "src/index.css"));
		const build = await runBuild({ globs: ["src/**/*.tsx"] });
		expect(build.css).toContain("--color-accent");
	});

	it("still loses to a `@reference` partial's refusal, which names its own theme", () => {
		// The one shape that carries entry activation and is still not an entry:
		// inlining must not talk the lookup into taking it.
		write(
			root,
			"src/index.css",
			'@reference "./css/tokens.css";\n@utility pad { padding: 1rem; }\n.btn { @apply pad; }\n',
		);
		write(root, "src/css/tokens.css", TOKENS);

		expect(entryOnDisk(root, DISCARD)).toBe(join(root, "src/css/tokens.css"));
	});
});
