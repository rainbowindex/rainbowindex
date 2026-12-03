/**
 * One project, one CSS entry, whichever command asks: the shared setup of the
 * suites in this directory.
 *
 * The lookup used to be written five ways over three lists: `add` probed the
 * framework's paths and then scanned the tree, `build` and the `generate-*`
 * commands probed a shorter shared list, the lint rules the same list again,
 * and `migrate` a private one of its own. A TanStack Start app therefore had a
 * theme for `add` and none for `build`, and `migrate` could not find the entry
 * `create-next-app` makes in a src folder. The suites here put the entry where
 * each framework's template does, or nowhere a list names, and ask every
 * command — build, the `generate-*` commands, the lint rules, the PostCSS
 * plugin and migrate.
 */

import { expect } from "vitest";
import { type BuildOptions, buildCSS } from "../../../src/cli/build.js";
import { cliContext } from "../../../src/cli/context.js";
import { forgetProjects } from "../../../src/project/project.js";
import { unreadImportFix } from "../../../src/project/unread-import.js";
import { optionsFor } from "../../helpers/cli.js";
import type { CapturedTerminal } from "../../helpers/console.js";
import { withCode } from "../../helpers/diagnostics.js";
import { runPostcss } from "../../helpers/postcss.js";
import { write, entry } from "../../helpers/test-project.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "../entry-model.shapes.js";

export const THEME = entry("@color { zebra: 0.18 330; }\n");
export const TAILWIND = '@import "tailwindcss";\n@theme { --color-zebra: #f0f; }\n';

/**
 * What RI-1041 and RI-1620 say to do about an `@import` written as an alias
 * nothing declares: the producer's own words (`unreadImportFix`), so a
 * rewording is one edit there.
 */
export const DECLARE_ALIAS: string = unreadImportFix("@/tokens.css", []);

/**
 * That `message` says where to declare the alias — or, for an import written as
 * a path (`alias` false), does not — and never says to name the entry instead,
 * which would leave the import unread.
 */
export function expectAliasFix(message: string | undefined, alias = true): void {
	if (alias) expect(message, "names where to declare the alias").toContain(DECLARE_ALIAS);
	else expect(message, "says nothing of an alias for a path").not.toContain(DECLARE_ALIAS);
	expect(message, "says nothing of naming the entry").not.toContain("`css`");
}

/**
 * The one RI-1619 among `reported`: `chosen` is the entry every surface uses,
 * and each of `others` a second stylesheet that is an entry too.
 */
export function expectSecondEntry(
	reported: readonly string[],
	chosen: string,
	others: string[],
): void {
	const second = withCode(reported, "RI-1619");
	expect(second).toHaveLength(1);
	expect(second[0]).toContain(`"${chosen}" is the one`);
	const named = others.map((path) => `"${path}"`).join(", ");
	expect(second[0]).toContain(`${named} ${others.length === 1 ? "is" : "are"} not`);
}

/**
 * Forget the projects every surface kept, as a new process starts with none:
 * for a test that asks a second surface what it reads of the disk itself,
 * rather than the answer the first one kept for the same files.
 */
export function asANewProcess(): void {
	forgetProjects();
}

/**
 * What a suite asks of the project it holds: `root()` is the test's directory,
 * and `out` what a command prints into.
 */
export function surfacesOf(root: () => string, out: CapturedTerminal) {
	return {
		/** Every diagnostic a command printed to stderr, as its message. */
		printed: () => out.printed(),
		/** Build the project with `extra` over the parser's defaults. */
		runBuild: (extra: Partial<BuildOptions> = {}, cwd = root()) =>
			buildCSS(optionsFor("build", extra), cliContext(cwd, { stdio: out })),
		/** The barrel through the PostCSS plugin, as the bundler hands it over. */
		postcssPass: (css: string, from: string) => runPostcss(css, { cwd: root(), from }),
		/** The barrel at `src/index.css`, the token file it means, and markup that reads both. */
		writeBarrelProject: (): void => {
			// The entry-model table's own barrel and token file, so a case here and
			// the table's rows are one project.
			write(root(), "src/index.css", ALIAS_BARREL);
			write(root(), "src/styles/tokens.css", ALIAS_TOKENS);
			write(root(), "src/App.tsx", '<div className="bg-brand-500 rounded-card" />');
		},
	};
}
