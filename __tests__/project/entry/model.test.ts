/**
 * The entry model, as a table of project shapes (shapes.ts) — the rule, held
 * by the cases it is a rule about.
 *
 * The shapes are written identically, so a predicate reading one file cannot
 * tell them apart. What the model says instead is set-level, and it is one
 * relation (`themeCoveredBy` in src/project/entry-kind.ts): the project has
 * one entry, the file the lookup names, and every other stylesheet of the
 * project is a referencing one when everything it would contribute to a theme
 * is already inside that entry.
 *
 * So the table is the test. Each row is a real tree, and every row is asked
 * the same questions, because a model that answers one pipeline and not
 * another is the defect it is there to catch:
 *
 * 1. The two lookups — `findCSSEntry`, which a lint rule asks synchronously,
 *    and `entryOnDisk`, run whole and kept nowhere — name the entry.
 * 2. `stylesheetKind`, given the set-level scope, says what each stylesheet is.
 * 3. One PostCSS pass per file, the way postcss-cli, Next.js, webpack and
 *    Parcel hand a project over: only the entry compiles a stylesheet, no file
 *    is left holding a directive, and a shape the compiler cannot read through
 *    says so.
 * 4. The bundle those passes assemble: **exactly one preflight, one copy of
 *    the theme's tokens, no directive left for the browser, and the author's
 *    own `h1` after the reset that would override it.** This is what the model
 *    is for; everything else is how.
 * 5. The Vite leg — the plugin the Vite plugin injects, every stylesheet's
 *    `@import`s inlined ahead of it — gives each file the kind every other
 *    pipeline gives it.
 * 6. The lint session reads the entry the lookup named, and answers the row's
 *    classes as the build does.
 * 7. `build`, the command people run most, compiles that entry: one preflight,
 *    the theme's token once, the entry's own `h1` after the reset, the row's
 *    class, and in what it says the codes the entry's pass says — after what
 *    the lookup found, which a command says first.
 * 8. A second entry (RI-1619) and a candidate the walk passed over (RI-1620)
 *    are reported on every channel the project has, in the row that has one
 *    and in no other.
 *
 * A row whose answer is a convention rather than a fact — or is not the answer
 * anyone would want — carries `note` saying which and why.
 */

import { mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { BuildResult } from "../../../src/cli/build.js";
import type { Diagnostic } from "../../../src/diagnostics.js";
import { scopeOf } from "../../../src/project/entry-kind.js";
import { answered, entrySheetOf } from "../../../src/project/entry-lookup.js";
import {
	createProjectShelf,
	nodeReading,
	type Project,
} from "../../../src/project/node/project.js";
import { createNodeImportResolver } from "../../../src/project/node/resolve-import.js";
import { buildIn } from "../../helpers/engine/cli.js";
import { declared, expectRules, lastResetHeadings } from "../../helpers/engine/compiled-css.js";
import { codesOf, withCode } from "../../helpers/kit/diagnostics.js";
import { entryOnDisk, findCSSEntry, stylesheetKind } from "../../helpers/engine/entry.js";
import { expectInOrder } from "../../helpers/kit/order.js";
import {
	type PostcssOutput,
	postcssSession,
	runPostcssFile,
} from "../../helpers/engine/postcss.js";
import { testProject } from "../../helpers/fs/test-project.js";
import { resolvedConfig, vitePlugin } from "../../helpers/engine/vite.js";
import { assemble, inliningLikeVite, marks, opens } from "./bundler.js";
import { H1, type Shape, SHAPES } from "./shapes.js";
import {
	expectAliasFix,
	expectAnswers,
	expectPassedOver,
	expectSecondEntry,
	type LintSession,
	lintSession,
} from "./surfaces.js";

/** The tree on disk, its workspace packages resolvable by specifier: its root, and the app's. */
function projectOf(shape: Pick<Shape, "files" | "cwd" | "links" | "folderLinks">): {
	root: string;
	cwd: string;
} {
	const root = testProject(shape.files);
	for (const [name, target] of Object.entries(shape.links ?? {})) {
		const link = join(root, "node_modules", name);
		mkdirSync(dirname(link), { recursive: true });
		symlinkSync(join(root, target), link, "dir");
	}
	// A second spelling of a folder the project already has, which is what an
	// `@import` through it hands the resolver back.
	for (const [link, target] of Object.entries(shape.folderLinks ?? {})) {
		symlinkSync(join(root, target), join(root, link), "dir");
	}
	return { root, cwd: shape.cwd === undefined ? root : join(root, shape.cwd) };
}

/** Everything every question asks of one row, read once. */
interface Run {
	/** The two lookups' answers, cwd-relative, and what the command's lookup reported. */
	readonly found: string | null;
	readonly resolved: string | null;
	readonly lookupSaid: readonly Diagnostic[];
	readonly project: Project;
	/** Each of the project's own stylesheets' pass, by absolute path. */
	readonly passes: ReadonlyMap<string, PostcssOutput>;
	/** What each file the row names compiled to, second spellings included. */
	readonly handedOver: ReadonlyMap<string, string>;
	/** The bundle the per-file passes assemble for the file the app links. */
	readonly bundle: string;
	/** Under Vite, what the entry and each referencing stylesheet compiled to, by cwd-relative path. */
	readonly vite: ReadonlyMap<string, string>;
	/** The lint session's theme: found, or the row could ask the session nothing. */
	readonly theme: LintSession;
	/** What `build` compiled, scanning the app's markup, and every diagnostic it said, in order. */
	readonly build: BuildResult;
	readonly buildSaid: readonly Diagnostic[];
}

/**
 * What the Vite integration compiles each of `files` to: the PostCSS plugin
 * the Vite plugin injects, one for the run, after the inlining Vite does first
 * — the plugin and its reading of the project made by the plugin's own hooks,
 * with the row's `resolve.alias`.
 */
async function underVite(
	cwd: string,
	files: readonly string[],
	alias: Readonly<Record<string, string>>,
): Promise<Map<string, string>> {
	const vite = vitePlugin();
	await vite.config({ root: cwd });
	await vite.configResolved(
		resolvedConfig(cwd, {
			publicDir: "",
			resolve: {
				alias: Object.entries(alias).map(([find, folder]) => ({
					find,
					replacement: join(cwd, folder),
				})),
			},
		}),
	);
	const run = postcssSession([inliningLikeVite(cwd, alias), ...vite.postcss]);
	const compiled = new Map<string, string>();
	for (const path of files) {
		const file = join(cwd, path);
		compiled.set(path, (await run(readFileSync(file, "utf8"), file)).css);
	}
	return compiled;
}

async function runShape(shape: Shape, cwd: string): Promise<Run> {
	// The row's lint lookups keep their project on a shelf of the row's own, so
	// the next row's surfaces read theirs again rather than this row's.
	const shelf = createProjectShelf();
	const { value: resolved, found: lookupSaid } = entryOnDisk(cwd);
	const found = findCSSEntry(cwd, shelf);

	// One PostCSS pass per file, the way a per-file pipeline hands each over.
	const passes = new Map<string, PostcssOutput>();
	for (const path of Object.keys(shape.kinds)) {
		passes.set(join(cwd, path), await runPostcssFile(cwd, path));
	}
	const handedOver = new Map([...passes].map(([file, out]) => [file, out.css]));
	for (const path of Object.keys(shape.secondSpellings ?? {})) {
		handedOver.set(join(cwd, path), (await runPostcssFile(cwd, path)).css);
	}
	const compiled = new Map([...passes].map(([file, out]) => [opens(file), out.css]));

	const vite = await underVite(
		cwd,
		Object.entries(shape.kinds)
			.filter(([path, kind]) => path === shape.entry || kind === "referencing")
			.map(([path]) => path),
		shape.viteAlias ?? {},
	);

	const build = await buildIn(cwd, { globs: ["src/**/*.tsx"] });
	const theme = lintSession(cwd, undefined, shelf);

	return {
		found: found === null ? null : relative(cwd, found),
		resolved: resolved === null ? null : relative(cwd, resolved),
		lookupSaid,
		// Read whole, on a shelf nothing above kept a project on.
		project: nodeReading(cwd, {}, createProjectShelf()).project(),
		passes,
		handedOver,
		bundle: assemble(opens(join(cwd, shape.linked)), compiled, cwd),
		vite,
		theme,
		build: build.value,
		buildSaid: build.found,
	};
}

/** The classes each `@apply` in `css` names, one list per statement. */
const appliesOf = (css: string): string[][] =>
	[...css.matchAll(/@apply\s+([^;]+);/g)].map((statement) => statement[1].trim().split(/\s+/));

/**
 * What a row must show on each channel, worked out once from its sparse facts:
 * the defaults applied, and the one rule — RI-1619 exactly when the row has a
 * second entry, RI-1620 exactly when the walk passed a candidate over, each on
 * the channels that say it — stated here rather than in every test.
 */
interface Expected {
	/** The entry's text, as the row wrote it. */
	readonly entry: string;
	/** Whether the entry holds the author's own `h1`, which has to land after the reset. */
	readonly holdsH1: boolean;
	/** The classes each `@apply` of the entry names, which `build` leaves for a PostCSS run. */
	readonly applied: readonly (readonly string[])[];
	/** Each stylesheet's own pass, by cwd-relative path: the codes it says, once each, in order. */
	readonly passCodes: Readonly<Record<string, readonly string[]>>;
	/**
	 * What a surface that compiles the entry says, once each and in order: what
	 * the lookup found — the candidate it passed over, a second entry — and then
	 * what the entry's own compile raised. The lint session says this.
	 */
	readonly entryCodes: readonly string[];
	/** What `build` says: {@link entryCodes}, then RI-1009 for an `@apply` it leaves. */
	readonly buildCodes: readonly string[];
	/** How many RI-1620 reports each channel carries. */
	readonly passedOver: 0 | 1;
	/** How many times the bundle and `build` declare the theme's `--color-brand-500`. */
	readonly brandToken: number;
	/** How many preflights each file a pass is handed carries, second spellings included. */
	readonly preflights: Readonly<Record<string, 0 | 1>>;
}

function expectationsOf(shape: Shape, cwd: string): Expected {
	const entry = readFileSync(join(cwd, shape.entry), "utf8");
	const applied = appliesOf(entry);
	const passedOver = shape.passedOver === undefined ? 0 : 1;
	const entryOwn = [
		...(shape.secondEntry === undefined ? [] : ["RI-1619"]),
		...(shape.warns ?? []),
	];
	const passCodes: Record<string, readonly string[]> = {};
	for (const path of Object.keys(shape.kinds)) passCodes[path] = [];
	passCodes[shape.entry] = entryOwn;
	if (shape.passedOver !== undefined) passCodes[shape.passedOver.candidate] = ["RI-1620"];
	const entryCodes = [...(passedOver === 1 ? ["RI-1620"] : []), ...entryOwn];
	return {
		entry,
		holdsH1: entry.includes(H1),
		applied,
		passCodes,
		entryCodes,
		buildCodes: [...entryCodes, ...(applied.length > 0 ? ["RI-1009"] : [])],
		passedOver,
		brandToken: shape.brandToken ?? 1,
		preflights: Object.fromEntries(
			Object.entries({ ...shape.kinds, ...shape.secondSpellings }).map(([path, kind]) => [
				path,
				kind === "entry" ? 1 : 0,
			]),
		),
	};
}

/** The author's own `h1` is in `css` exactly when the entry holds one, and after preflight's reset. */
function expectAfterReset(css: string, holdsH1: boolean, where: string): void {
	const h1 = css.indexOf("font-size: 2rem");
	expect(h1 >= 0, `the entry's own h1 reaches ${where}`).toBe(holdsH1);
	if (holdsH1) {
		expectInOrder([
			["the preflight's reset", lastResetHeadings(css)],
			[`the entry's own h1, in ${where}`, h1],
		]);
	}
}

describe.each(Object.entries(SHAPES))("%s", (_name, shape) => {
	// A row only some filesystems have the shape of runs where it does.
	describe.runIf(shape.requires?.() ?? true)("asked of every surface", () => {
		const { cwd } = projectOf(shape);
		const at = (path: string): string => join(cwd, path);
		let run: Run;
		let want: Expected;

		beforeAll(async () => {
			run = await runShape(shape, cwd);
			want = expectationsOf(shape, cwd);
		});

		it("is named the entry by both lookups, and by the project read from it", () => {
			// A failure says why the row's answer is the entry: the row's own words.
			expect(run.found, `findCSSEntry, because ${shape.why}`).toBe(shape.entry);
			expect(run.resolved, `entryOnDisk, because ${shape.why}`).toBe(shape.entry);
			expect(entrySheetOf(run.project.lookup)?.path).toBe(at(shape.entry));
		});

		it("gives each stylesheet the kind the row says", () => {
			// Asked by the path the project spells each file with. The editor API is
			// IO-free and compares the identities its caller hands it, so a second
			// spelling is the caller's to resolve (src/project/node/file-identity.ts); the
			// Node surfaces resolve it themselves, and the passes hand them both.
			const resolve = createNodeImportResolver({ cwd });
			const project = scopeOf(entrySheetOf(run.project.lookup));
			for (const [path, kind] of Object.entries(shape.kinds)) {
				const answer = stylesheetKind({
					css: readFileSync(at(path), "utf8"),
					resolve,
					from: at(path),
					project,
				});
				expect(answer.entry, `${path} is the ${kind}`).toBe(kind === "entry");
			}
		});

		it("compiles a preflight in the entry's pass alone, and leaves no directive in any", () => {
			for (const [path, preflights] of Object.entries(want.preflights)) {
				const out = marks(run.handedOver.get(at(path)) ?? "");
				expect(out.preflight, `${path} emits ${preflights === 1 ? "a" : "no"} preflight`).toBe(
					preflights,
				);
				expect(out.raw, `${path} is compiled CSS, with no directive left in it`).toBe(0);
			}
		});

		it("reports in each pass what the row names, and nothing else", () => {
			// The entry's pass says that the project has a second entry — what the
			// lookup found, ahead of the compile — and what the compiler could not
			// read through; a candidate the walk passed over says so in its own;
			// every other pass is silent.
			const reported = Object.fromEntries(
				Object.keys(shape.kinds).map((path) => [
					path,
					[...new Set(run.passes.get(at(path))?.codes)],
				]),
			);
			expect(reported).toEqual(want.passCodes);
		});

		it("names the alias fix in every RI-1041 exactly when the unread import is an alias", () => {
			const channels = [
				...[...run.passes.values()].map((out) => out.warnings),
				run.buildSaid,
				run.theme.diagnostics,
			];
			for (const said of channels) {
				for (const warning of withCode(said, "RI-1041")) {
					expectAliasFix(warning, shape.aliasFix === true);
				}
			}
		});

		it("assembles a bundle with one preflight, the theme's token once, and no directive", () => {
			expect(marks(run.bundle)).toEqual({
				preflight: 1,
				brandToken: want.brandToken,
				raw: 0,
				// The `:root` blocks of one compile: the entry's.
				root: marks(run.passes.get(at(shape.entry))?.css ?? "").root,
			});
		});

		it("puts the entry's own `h1` in the bundle exactly when the entry holds one, after the reset", () => {
			expectAfterReset(run.bundle, want.holdsH1, "the bundle");
		});

		it.runIf(shape.unknownRole !== undefined)(
			"declares nothing for the class the theme does not hold, in the bundle, `build` or the lint session",
			() => {
				const role = shape.unknownRole ?? "";
				const token = `color-${role.replace(/^bg-/, "")}`;
				expect(declared(run.bundle, token), "the bundle").toEqual([]);
				expect(declared(run.build.css, token), "`build`").toEqual([]);
				expect(run.theme.inspector.validate(role).ok).not.toBe(true);
			},
		);

		it("gives every stylesheet the same kind under Vite, where its imports arrive inlined", () => {
			// Inlined, a component that imports the entry — or the entry's partial —
			// holds the theme's directives, so the plugin judges it by its own source
			// and identity, not by the text Vite made of it.
			for (const [path, css] of run.vite) {
				const out = marks(css);
				expect(out.preflight, `${path} emits ${path === shape.entry ? "a" : "no"} preflight`).toBe(
					want.preflights[path],
				);
				// A conditional `@import` arrives as a `@layer` or a `@media` around the
				// file, with the directives inside it still directives.
				expect(out.raw, `${path} leaves no directive under Vite`).toBe(0);
			}
		});

		it.runIf(shape.linked !== shape.entry)(
			"leaves the referencing file the app links importing the entry",
			() => {
				// Under Vite that `@import` is gone before the plugin runs, so the entry is
				// in the bundle only when the app links it too: an app that links only the
				// referencing file gets its rules and no theme (docs/vite-plugin.md,
				// **Gotchas**). Every per-file pipeline keeps it.
				expect(run.passes.get(at(shape.linked))?.css).toMatch(/@(import|reference)\s/);
			},
		);

		it("gives the lint session the project's theme, which answers the row's class", () => {
			expectAnswers(run.theme, shape.role);
		});

		it("gives the lint session what the lookup found and what the entry's compile raised, and nothing else", () => {
			expect([...new Set(codesOf(run.theme.diagnostics))]).toEqual(want.entryCodes);
		});

		it("is what `build` compiles: one preflight, the token once, the row's class, and the entry's own `h1` after the reset", () => {
			expect(run.build.cssFile === null ? null : relative(cwd, run.build.cssFile)).toBe(
				shape.entry,
			);
			expect(marks(run.build.css)).toMatchObject({
				preflight: 1,
				brandToken: want.brandToken,
				// The command runs no PostCSS, so an `@apply` of the entry's own is left
				// for one, and said (RI-1009); nothing else of the theme's is left.
				raw: want.applied.length,
			});
			// The row's class, from the markup it scans, and each class the entry applies.
			expectRules(run.build.css, [shape.role, ...want.applied.flat()]);
			expectAfterReset(run.build.css, want.holdsH1, "the output");
		});

		it("says, in `build`, what the lookup found and then what the entry's compile raised", () => {
			expect([...new Set(codesOf(run.buildSaid))]).toEqual(want.buildCodes);
		});

		it("reports a second entry on every channel exactly when the project has one, naming both", () => {
			// A class only the second entry declares compiles to nothing, which no
			// count above can see: nothing is wrong with the output.
			const channels = {
				"the command's lookup": run.lookupSaid,
				"`build`": run.buildSaid,
				"the entry's own pass": run.passes.get(at(shape.entry))?.warnings ?? [],
				"the lint session": run.theme.diagnostics,
			};
			for (const [channel, said] of Object.entries(channels)) {
				if (shape.secondEntry === undefined) expect(withCode(said, "RI-1619"), channel).toEqual([]);
				else expectSecondEntry(said, at(shape.entry), [at(shape.secondEntry)]);
			}
		});

		it("reports a candidate the walk passed over on every channel exactly when there is one, and which", () => {
			// What the candidate holds itself is not in what is built from the entry,
			// which would otherwise be silent. No row declares the alias, so no alias
			// matched: the fix the diagnostic names is where to declare one.
			const { passedOver } = shape;
			const candidate = passedOver === undefined ? null : at(passedOver.candidate);
			expect(answered(run.project.lookup).passedOver, "the lookup").toEqual(
				passedOver === undefined
					? null
					: {
							candidate,
							unreadImports: [{ specifier: passedOver.unread, aliases: [] }],
							entry: at(shape.entry),
						},
			);
			const passes = [...run.passes].flatMap(([file, out]) =>
				withCode(out.warnings, "RI-1620").map((warning) => ({ file, warning })),
			);
			expect(
				passes.map(({ file }) => file),
				"the candidate's own pass, and no other",
			).toEqual(candidate === null ? [] : [candidate]);
			const inSession = withCode(run.theme.diagnostics, "RI-1620");
			expect(inSession, "the lint session, once").toHaveLength(want.passedOver);
			const inCommand = withCode(run.lookupSaid, "RI-1620");
			expect(inCommand, "the command's lookup, once").toHaveLength(want.passedOver);
			const inBuild = withCode(run.buildSaid, "RI-1620");
			expect(inBuild, "`build`, once").toHaveLength(want.passedOver);
			if (passedOver === undefined || candidate === null) return;
			for (const said of [
				...passes.map(({ warning }) => warning),
				...inSession,
				...inCommand,
				...inBuild,
			]) {
				expectPassedOver(said, {
					candidate,
					unread: passedOver.unread,
					entry: at(shape.entry),
					alias: shape.aliasFix === true,
				});
			}
		});
	});
});
