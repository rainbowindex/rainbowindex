/**
 * The command table: every subcommand, the flags it takes, what its
 * positional arguments mean, how it runs, and the help prose around its
 * generated Options section. The parser (cli/args.ts) and both help screens
 * (cli/help.ts) read it.
 */

import { resolve } from "node:path";
import { stop } from "../diagnostics.js";
import type { BuildOptions } from "./build.js";
import { runBuild, type StopRequested } from "./build-command.js";
import type { CliContext } from "./context.js";
import { type GenerateSnapshotOptions, planSnapshot } from "./generate-snapshot.js";
import { type GenerateTokensOptions, planTokens } from "./generate-tokens.js";
import { type GenerateTypesOptions, planTypes } from "./generate-types.js";
import { type MigrateOptions, planMigration } from "./migrate.js";
import { type PreloadFontsOptions, preloadFonts } from "./preload-fonts.js";
import { type ScanOptions, scanFiles } from "./scan.js";
import {
	type CreateOptions,
	createViteProject,
	type InitOptions,
	planInitCommand,
} from "./vite-setup.js";
import { type DryRun, type Plan, runPlan } from "./plan.js";
import {
	CSS_INPUT,
	CSS_INPUT_FONTS,
	CSS_INPUT_TYPES,
	CSS_MIGRATE,
	CSS_TARGET,
	DRY_RUN,
	MINIFY,
	OUTPUT,
	PRESET,
	SNAPSHOT_OUTPUT,
	STRICT,
	TEMPLATE,
	TOKENS_OUTPUT,
	WATCH,
	WRITE,
	type FlagHelp,
	type FlagSpec,
} from "./flags.js";

/** What each subcommand is run with, by its name: the one list of subcommands. */
export interface CommandOptions {
	build: BuildOptions;
	init: Planned<InitOptions>;
	create: CreateOptions;
	migrate: Planned<MigrateOptions>;
	"generate-types": Planned<GenerateTypesOptions>;
	"generate-snapshot": Planned<GenerateSnapshotOptions>;
	"generate-tokens": Planned<GenerateTokensOptions>;
	"preload-fonts": PreloadFontsOptions;
	scan: ScanOptions;
}

export type Subcommand = keyof CommandOptions;

/** The command a command line that names none runs. */
export const DEFAULT_COMMAND = "build" satisfies Subcommand;

/** What the help screens read of a subcommand: everything about it that does not touch its options. */
export interface CommandHelp {
	/** One line: the per-command screen's title and the global screen's listing. */
	summary: string;
	/** How the global screen shows the command, beside its summary. */
	synopsis: string;
	/** Its usage lines, one per form, as written: the screen sets them in. */
	usage: string;
	/** Prose rendered between Usage and Options (init explains itself first). */
	intro?: string;
	flags: readonly FlagHelp[];
	/** Hand-written prose rendered after the Options section. */
	body: string;
}

/** Declarative model for one subcommand: which flags it accepts, what its
 *  positional arguments mean, how it runs, and the hand-written help prose
 *  around the generated Options section. */
interface CommandShape<O> extends CommandHelp {
	flags: readonly FlagSpec<O>[];
	/** The options before any argument is read. */
	defaults(): O;
	/** Takes one positional argument onto the options, or answers false when
	 *  the command has no room left for it. */
	positional(opts: O, arg: string): boolean;
	/** Stops, with RI-1621, when the parsed options are missing what the command needs. */
	validate?(opts: O): void;
	/**
	 * The folder the command's path flags are read from, and held to: the one
	 * it runs in, unless it says otherwise.
	 */
	pathsFrom?(opts: O, cwd: string): string;
}

/**
 * A subcommand as the parser, the help screens and the entry read it: its
 * shape, and how it runs — a command that writes files as every such command
 * does ({@link planned}), any other its own way.
 */
export interface CommandSpec<O> extends CommandShape<O> {
	/** Runs the command to its end, which for a `--watch` is once `stopRequested` resolves. */
	run(opts: O, context: CliContext, stopRequested: StopRequested): Promise<void>;
}

/** A planned command's options: its own, and `--dry-run`, which the runner adds and reads. */
type Planned<O> = O & DryRun;

/**
 * A command that writes files, as the table spells it: in place of a `run`,
 * its `plan` — what it would write and install, from its own options.
 */
interface PlannedShape<O> extends CommandShape<O> {
	/** What the command writes and installs, worked out without touching anything. */
	plan(opts: O, context: CliContext): Promise<Plan>;
}

/**
 * A command that writes files through a plan: `runPlan` (cli/plan.ts) works out
 * its plan and carries it out, or only says it on `--dry-run`. The flag is added
 * here, to the flags and the defaults, so no planner's options name it.
 */
function planned<O extends object>({
	flags,
	defaults,
	plan,
	...shape
}: PlannedShape<O>): CommandSpec<Planned<O>> {
	return {
		...shape,
		flags: [...flags, DRY_RUN],
		defaults: () => ({ ...defaults(), dryRun: false }),
		run: (opts, context) => runPlan(plan, opts, context),
	};
}

/** How a command takes one positional argument: false when it has no room left for it. */
type Positional<O> = (opts: O, arg: string) => boolean;

/** Every positional lands on the list `key`. */
const many =
	<K extends string>(key: K): Positional<{ [P in K]: string[] }> =>
	(opts, arg) => {
		opts[key].push(arg);
		return true;
	};

/** The first positional lands on the option `key`, and there is room for no other. */
const one =
	<K extends string>(key: K): Positional<{ [P in K]?: string }> =>
	(opts, arg) => {
		if (opts[key]) return false;
		opts[key] = arg;
		return true;
	};

/** The command takes no positional arguments. */
const none: Positional<unknown> = () => false;

const firstIsSource = one("source");
const restAreGlobs = many("globs");

export const COMMANDS: { [K in Subcommand]: CommandSpec<CommandOptions[K]> } = {
	build: {
		summary: "Generate CSS from source files",
		synopsis: "rainbowindex <glob> [options]",
		usage: "rainbowindex <glob...> [options]\nrainbowindex --css <file> [options]",
		flags: [OUTPUT, WATCH, MINIFY, CSS_INPUT],
		defaults: () => ({ globs: [], watch: false, minify: false }),
		positional: many("globs"),
		validate(opts) {
			if (opts.watch && opts.output === undefined) {
				throw stop(
					"RI-1621",
					'--output is required with --watch. Example: rainbowindex "src/**/*.tsx" --watch -o dist/styles.css',
				);
			}
		},
		body: `Inputs:
  Pass one or more globs to scan for class names. If no globs are passed and
  a CSS file with @source directives is found, those are used instead.

Examples:
  rainbowindex "src/**/*.tsx" -o dist/styles.css
  rainbowindex "src/**/*.tsx" --watch -o dist/styles.css
  rainbowindex --css src/styles.css -o dist/styles.css --minify`,
		run: runBuild,
	},
	init: planned<InitOptions>({
		summary: "Wire Rainbow Index into the current Vite app",
		synopsis: "rainbowindex init",
		usage: "rainbowindex init [options]",
		intro: `What this does:
  1. Creates or patches vite.config.* to register the Vite plugin.
  2. Creates or updates a CSS entry file with @import "rainbowindex".
  3. Adds the CSS import to your entry file (src/main.tsx, src/main.ts, …).
  4. Installs rainbowindex as a dev dependency (if not already installed).`,
		flags: [CSS_TARGET, PRESET],
		defaults: () => ({}),
		positional: none,
		body: `Notes:
  Detects pnpm, yarn, bun or npm from lockfiles, package.json#packageManager
  or npm_config_user_agent. Requires an existing Vite project. If you don't
  have one yet, use \`rainbowindex create <dir>\`.

Examples:
  rainbowindex init
  rainbowindex init --css src/styles.css
  rainbowindex init --preset <token from rainbowindex.dev/remix>`,
		plan: planInitCommand,
	}),
	create: {
		summary: "Scaffold a Vite app with Rainbow Index ready",
		synopsis: "rainbowindex create <dir>",
		usage: "rainbowindex create <dir> [options]",
		// Its scaffold comes first, and there is nothing to plan against before it
		// (cli/plan.ts), so it takes `--dry-run` itself, and says the scaffold it
		// would run.
		flags: [TEMPLATE, CSS_TARGET, PRESET, DRY_RUN],
		defaults: () => ({ targetDir: "", dryRun: false }),
		positional: one("targetDir"),
		validate(opts) {
			if (opts.targetDir === "") {
				throw stop(
					"RI-1621",
					"create requires a project directory. Example: rainbowindex create my-app",
				);
			}
		},
		// `--css` goes to the `init` that runs inside the new app.
		pathsFrom: (opts, cwd) => resolve(cwd, opts.targetDir),
		body: `What this does:
  1. Runs \`create vite\` for the given template.
  2. Runs \`rainbowindex init\` inside the new directory.

Examples:
  rainbowindex create my-app
  rainbowindex create my-app --template vue-ts
  rainbowindex create my-app --preset <token from rainbowindex.dev/remix>`,
		run: createViteProject,
	},
	migrate: planned<MigrateOptions>({
		summary: "Translate a Tailwind v4 project into Rainbow Index directives",
		synopsis: "rainbowindex migrate tailwind",
		usage: "rainbowindex migrate tailwind [glob...] [options]",
		intro: `What this does:
  1. Finds the Tailwind CSS entry and translates its @theme into directives.
  2. Adds @import "rainbowindex/tailwind.css" so the familiar class names
     keep resolving, and keeps your dark-mode strategy.
  3. Scans the globs you pass and reports every class the new theme rejects.
  4. Writes migration-report.md with what still needs a person.`,
		flags: [CSS_MIGRATE, WRITE],
		defaults: () => ({ source: "", globs: [], write: false }),
		// The first positional names the tool; everything after it is a glob to
		// check the migrated theme against.
		positional: (opts, arg) => firstIsSource(opts, arg) || restAreGlobs(opts, arg),
		validate(opts) {
			if (opts.source === "") {
				throw stop(
					"RI-1621",
					"migrate requires a source. The only one is `tailwind`: rainbowindex migrate tailwind",
				);
			}
			if (opts.source !== "tailwind") {
				throw stop(
					"RI-1621",
					`Unknown migration source "${opts.source}". The only one is \`tailwind\`.`,
				);
			}
		},
		body: `Safety:
  Nothing is overwritten without --write. By default the translated entry is
  written beside the original as <name>.rainbowindex.css so you can read it
  first. With --write, the original is kept as <name>.css.tailwind.bak. A file
  of yours where the preview or migration-report.md goes is kept as .bak.
  --dry-run writes nothing at all, and says what either would write.

Examples:
  rainbowindex migrate tailwind
  rainbowindex migrate tailwind "src/**/*.{ts,tsx}"
  rainbowindex migrate tailwind --css app/globals.css --write`,
		plan: planMigration,
	}),
	"generate-types": planned<GenerateTypesOptions>({
		summary: "Generate TypeScript types for ri() autocomplete",
		synopsis: "rainbowindex generate-types",
		usage: "rainbowindex generate-types [options]",
		flags: [CSS_INPUT_TYPES, STRICT],
		defaults: () => ({ strict: false }),
		positional: none,
		body: `Output:
  Writes \`rainbowindex-env.d.ts\` to the current working directory. Include it
  in tsconfig.json#include (or the equivalent) so the editor picks it up.
  Re-run it when the theme changes; unchanged input rewrites nothing.

Examples:
  rainbowindex generate-types
  rainbowindex generate-types --strict --css src/styles.css`,
		plan: planTypes,
	}),
	"generate-snapshot": planned<GenerateSnapshotOptions>({
		summary: "Generate a theme snapshot module so client ri() is theme-aware",
		synopsis: "rainbowindex generate-snapshot",
		usage: "rainbowindex generate-snapshot [options]",
		flags: [CSS_INPUT_TYPES, SNAPSHOT_OUTPUT],
		defaults: () => ({}),
		positional: none,
		body: `Why:
  \`ri()\` asks the published theme whether \`text-lg\` is a size or a color. A
  browser bundle runs no compile, so without a published theme it guesses, and
  a size can be read as a color and dropped. The Vite plugin handles this on
  its own. This command is for every other bundler.

Output:
  Writes \`rainbowindex-snapshot.ts\` to the current working directory. Import
  it once, as early as possible in your entry point:

    import "./rainbowindex-snapshot";

  It also exports \`ri\` bound to that snapshot, for multi-tenant rendering.
  Re-run it when the theme changes; unchanged input rewrites nothing.

Examples:
  rainbowindex generate-snapshot
  rainbowindex generate-snapshot --css src/styles.css -o src/theme.ts`,
		plan: planSnapshot,
	}),
	"generate-tokens": planned<GenerateTokensOptions>({
		summary: "Generate typed token exports and a W3C Design Tokens file",
		synopsis: "rainbowindex generate-tokens",
		usage: "rainbowindex generate-tokens [options]",
		flags: [CSS_INPUT_TYPES, TOKENS_OUTPUT],
		defaults: () => ({}),
		positional: none,
		body: `Why:
  A class is the right way to style an element and the wrong way to hand a
  chart library a series color or a canvas a fill. Those need the token's
  value. This writes the theme as data, so that code can read it without
  re-declaring the palette in JavaScript.

Output:
  \`rainbowindex-tokens.ts\`: \`tokens.color.brand[500]\`, typed \`as const\`, so a
  typo is a compile error and the editor completes the names. The values are
  \`var()\` references rather than literals, so they still follow the cascade.

  \`tokens.json\` beside it: the same theme in the W3C Design Tokens format,
  with values resolved to hex, which is what Style Dictionary and Figma
  importers read. A design tool has no cascade to resolve a \`var()\` against.

  Both are sorted and derived from the CSS entry alone, so re-running on an
  unchanged theme rewrites nothing.

Examples:
  rainbowindex generate-tokens
  rainbowindex generate-tokens --css src/styles.css -o src/tokens.ts`,
		plan: planTokens,
	}),
	"preload-fonts": {
		summary: 'Generate <link rel="preload"> tags',
		synopsis: "rainbowindex preload-fonts",
		usage: "rainbowindex preload-fonts [options]",
		flags: [CSS_INPUT_FONTS],
		defaults: () => ({}),
		positional: none,
		body: `Output:
  Prints <link rel="preload"> tags to stdout, one per @font face marked
  preload. Only local-file and raw-URL faces qualify: Google serves CSS, not
  the font binary, so a Google or system slot never produces a tag.

Examples:
  rainbowindex preload-fonts --css src/styles.css > preload.html`,
		run: preloadFonts,
	},
	scan: {
		summary: "Show what the class scanner extracts (debugging)",
		synopsis: "rainbowindex scan <file...>",
		usage: "rainbowindex scan <file|glob...>",
		flags: [],
		defaults: () => ({ globs: [] }),
		positional: many("globs"),
		validate(opts) {
			if (opts.globs.length === 0) {
				throw stop(
					"RI-1621",
					'scan requires at least one file or glob. Example: rainbowindex scan "src/**/*.tsx"',
				);
			}
		},
		body: `Output:
  One line per extracted class candidate, per file. Scanner warnings (skipped
  over-long lines, unreadable files) print to stderr with [RI-NNNN] codes.
  A class missing here was never seen by the scanner. Check how it appears
  in the markup. A class listed here that still doesn't generate fails
  later. Check the build warnings.

Examples:
  rainbowindex scan src/components/icons/logo.tsx
  rainbowindex scan "src/**/*.tsx"`,
		run: scanFiles,
	},
};

/** Whether `name` is a subcommand: a key of the table. */
export function isSubcommand(name: string): name is Subcommand {
	return Object.hasOwn(COMMANDS, name);
}

/** Every command by name, in the table's order, as the help screens and the flag map read them all alike. */
export const SPECS: readonly (readonly [Subcommand, CommandHelp])[] = Object.keys(COMMANDS)
	.filter(isSubcommand)
	.map((name) => [name, COMMANDS[name]]);
