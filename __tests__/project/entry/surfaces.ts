/**
 * One project, one CSS entry, whichever surface asks: what the entry suites
 * share — the project a suite holds, the surfaces it asks of it, and how what
 * they say is asserted.
 *
 * Every surface that needs an entry asks the one lookup: `build` and the
 * `generate-*` commands, `add`, `migrate`, the lint rules and the PostCSS
 * plugin. A suite asks each through a verb here rather than spelling the
 * surface's call, so how a command is run, or what it said is read, is
 * decided once. What a command said is heard (`hearing`), never printed and
 * read back; what it printed is the terminal's own concern.
 */

import { beforeEach, expect } from "vitest";
import type { BuildOptions, BuildResult } from "../../../src/cli/build.js";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { unreadImportFix } from "../../../src/project/unread-import.js";
import { buildIn, type CommandCapture, captureCommands } from "../../helpers/cli.js";
import { type Hearing, type ReportSource, withCode } from "../../helpers/diagnostics.js";
import { type PostcssOutput, runPostcssFile } from "../../helpers/postcss.js";
import { entry, testProject, write } from "../../helpers/test-project.js";
import { ALIAS_BARREL, ALIAS_TOKENS } from "./shapes.js";

/** A zebra palette as an entry: the theme a suite here puts where an entry goes. */
export const ZEBRA_THEME: string = entry("@color { zebra: 0.18 330; }\n");

/** A Tailwind entry, the stylesheet `migrate` looks for. */
export const TAILWIND = '@import "tailwindcss";\n@theme { --color-zebra: #f0f; }\n';

// ---------------------------------------------------------------------------
// The surfaces
// ---------------------------------------------------------------------------

/** The lint rules' session for a project: the theme they validate against, and what it says. */
export type LintSession = NonNullable<ReturnType<typeof getProjectTheme>>;

/**
 * The lint rules' session for the project at `cwd`, with their `css` option
 * when given. A project they find no theme for throws: a test that asks the
 * session something cannot pass because there was none. Where no session is
 * the answer, ask `getProjectTheme` itself.
 */
export function lintSession(cwd: string, css?: string): LintSession {
	const session = getProjectTheme({ cwd, css });
	if (session === null) throw new Error(`The lint rules found no theme for ${cwd}.`);
	return session;
}

/** That `session`'s theme answers `cls`: a class the lint rules accept. */
export function expectAnswers(session: LintSession, cls: string): void {
	expect(session.inspector.validate(cls), `the lint session answers ${cls}`).toEqual({ ok: true });
}

/** What a suite asks of the project it holds. */
export interface ProjectSuite {
	/** The running test's project folder, empty when the test starts. */
	root(): string;
	/** What a {@link command} printed. */
	readonly out: CommandCapture;
	/** {@link buildIn} the project, or in `cwd`. */
	build(extra?: Partial<BuildOptions>, cwd?: string): Promise<Hearing<BuildResult>>;
	/** The file at `rel` through the PostCSS plugin, as a bundler hands it over. */
	postcssPass(rel: string): Promise<PostcssOutput>;
	/** `argv` run in the project as the command line runs it, printing into {@link out}. */
	command(argv: readonly string[]): Promise<void>;
	/** {@link lintSession} of the project. */
	lintSession(css?: string): LintSession;
	/** The table's barrel at `src/index.css`, the token file it means, and markup that reads both. */
	writeBarrelProject(): void;
}

/**
 * A project of its own for every test of the file it is called in, and the
 * surfaces that ask it — called once, at the file's top level.
 */
export function projectSuite(): ProjectSuite {
	const out = captureCommands();
	let current: string | undefined;
	beforeEach(() => {
		current = testProject({}, { perTest: true });
	});
	const root = (): string => {
		if (current === undefined) throw new Error("projectSuite(): no test is running.");
		return current;
	};
	return {
		root,
		out,
		build: (extra = {}, cwd = root()) => buildIn(cwd, extra),
		postcssPass: (rel) => runPostcssFile(root(), rel),
		command: (argv) => out.run(root(), argv),
		lintSession: (css) => lintSession(root(), css),
		writeBarrelProject() {
			// The entry-model table's own barrel and token file: one project.
			write(root(), "src/index.css", ALIAS_BARREL);
			write(root(), "src/styles/tokens.css", ALIAS_TOKENS);
			write(root(), "src/App.tsx", '<div className="bg-brand-500 rounded-card" />');
		},
	};
}

// ---------------------------------------------------------------------------
// What the surfaces say
// ---------------------------------------------------------------------------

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

/** A candidate the walk passed over: its path, the import it could not read, and the entry chosen instead. */
export interface PassedOver {
	readonly candidate: string;
	readonly unread: string;
	readonly entry: string;
	/** Whether the import is written as an alias, so the message names where to declare one. */
	readonly alias: boolean;
}

/** That `message`, an RI-1620, names the candidate, the import it could not read, the entry, and the fix. */
export function expectPassedOver(message: string | undefined, passed: PassedOver): void {
	for (const named of [passed.candidate, passed.unread, passed.entry]) {
		expect(message).toContain(`"${named}"`);
	}
	expectAliasFix(message, passed.alias);
}

/**
 * The one RI-1619 among what `reported` carries: `chosen` is the entry every
 * surface uses, and each of `others` a second stylesheet that is an entry too.
 */
export function expectSecondEntry(
	reported: ReportSource,
	chosen: string,
	others: readonly string[],
): void {
	const second = withCode(reported, "RI-1619");
	expect(second).toHaveLength(1);
	expect(second[0]).toContain(`"${chosen}" is the one`);
	const named = others.map((path) => `"${path}"`).join(", ");
	expect(second[0]).toContain(`${named} ${others.length === 1 ? "is" : "are"} not`);
}
