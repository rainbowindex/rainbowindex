/**
 * Every flag a command takes, once: its help, and the option it lands on. The
 * command table (cli/commands.ts) hands each command the specs it takes, by
 * reference. `--help` and `--version` are every command line's
 * ({@link GLOBAL_FLAGS}): the parser reads them ahead of a command's own.
 */

import { insideProject } from "./paths.js";

/** What a help screen shows of a flag. */
export interface FlagHelp {
	names: readonly string[];
	/** Defined when the flag consumes the next token. */
	valueName?: string;
	/** Heading override for help output when listing every alias would be
	 *  redundant (e.g. --minify notes --optimize in its description). */
	helpLabel?: string;
	describe: string;
}

/** A flag every command line takes, whatever its command: what it asks for in place of a run. */
export interface GlobalFlag extends FlagHelp {
	readonly asks: "help" | "version";
}

const VERSION_FLAG: GlobalFlag = {
	names: ["-v", "--version"],
	describe: "Show version",
	asks: "version",
};

export const HELP_FLAG: GlobalFlag = {
	names: ["-h", "--help"],
	describe: "Show this help",
	asks: "help",
};

/** The flags every command line takes (cli/args.ts), in the order the global help lists them. */
export const GLOBAL_FLAGS: readonly GlobalFlag[] = [VERSION_FLAG, HELP_FLAG];

/** One CLI flag: its help, and how it lands on the options of a command that
 *  takes it. A flag that takes no value ignores `value`. */
export interface FlagSpec<O> extends FlagHelp {
	take(opts: O, value: string): void;
	/**
	 * Set on a flag whose value is a path the command writes to, or beside: what
	 * the path is, as a refusal names it.
	 */
	readonly projectPath?: string;
	/**
	 * Makes the value absolute, once it is inside the project at `root`, or stops
	 * (`insideProject`). The run does this before anything is planned
	 * (`Invocation.run`, cli/args.ts): the flag is parsed before the folder it is
	 * read from is known.
	 */
	hold?(opts: O, root: string): void;
}

const namesOf = (names: string | readonly string[]): readonly string[] =>
	typeof names === "string" ? [names] : names;

/** A flag that takes a value, which lands on the option `key`. */
function valueFlag<K extends string>(
	key: K,
	names: string | readonly string[],
	valueName: string,
	describe: string,
	{ projectPath }: { readonly projectPath?: string } = {},
): FlagSpec<{ [P in K]?: string }> {
	return {
		names: namesOf(names),
		valueName,
		describe,
		projectPath,
		take(opts, value) {
			opts[key] = value;
		},
		hold:
			projectPath === undefined
				? undefined
				: (opts, root) => {
						const value = opts[key];
						if (value !== undefined) opts[key] = insideProject(root, value, projectPath);
					},
	};
}

/** A flag that takes no value, and turns the option `key` on. */
function booleanFlag<K extends string>(
	key: K,
	names: string | readonly string[],
	describe: string,
	{ helpLabel }: { readonly helpLabel?: string } = {},
): FlagSpec<{ [P in K]: boolean }> {
	return {
		names: namesOf(names),
		helpLabel,
		describe,
		take(opts) {
			opts[key] = true;
		},
	};
}

export const WRITE = booleanFlag(
	"write",
	"--write",
	"Apply the migration in place (default: write a preview beside it)",
);

// `--css` and `-o` mean different things per command family, so each meaning
// keeps its own description: the description, and whether the command writes to
// the stylesheet, are the only things that differ.
const cssInput = (describe: string, projectPath?: string) =>
	valueFlag("cssFile", "--css", "<file>", describe, { projectPath });

/** `-o`, for every command that writes where it is told: never outside the project. */
const output = (describe: string) =>
	valueFlag("output", ["-o", "--output"], "<file>", describe, { projectPath: "output path" });

export const OUTPUT = output("Output CSS file path (omit to write to stdout)");

export const WATCH = booleanFlag(
	"watch",
	"--watch",
	"Re-run on source-file changes (requires --output)",
);

export const MINIFY = booleanFlag(
	"minify",
	["--minify", "--optimize"],
	"Minify + browser fallbacks via LightningCSS (alias: --optimize)",
	{ helpLabel: "--minify" },
);

export const STRICT = booleanFlag(
	"strict",
	"--strict",
	"Drop the `string & {}` escape hatch from the union",
);

export const TEMPLATE = valueFlag(
	"template",
	"--template",
	"<name>",
	"Vite template (default: react-ts)\nExamples: vanilla, vanilla-ts, react, react-ts, vue, vue-ts, svelte, svelte-ts",
);

export const PRESET = valueFlag(
	"preset",
	"--preset",
	"<token>",
	"A theme from the playground, written into the stylesheet\nTake it from rainbowindex.dev/remix; a link holding one works too",
);

export const CSS_INPUT = cssInput("CSS input with directives (auto-detected if omitted)");
export const CSS_INPUT_TYPES = cssInput(
	"CSS input with directives such as @color, @text and @utility",
);
export const CSS_INPUT_FONTS = cssInput("CSS input with @font directives");

export const TOKENS_OUTPUT = output(
	"Token module path (default: rainbowindex-tokens.ts); tokens.json lands beside it",
);
export const SNAPSHOT_OUTPUT = output("Snapshot module path (default: rainbowindex-snapshot.ts)");

// The stylesheets a command writes to: `init` and `create` patch it, and
// `migrate` writes its translation over it with `--write` and beside it without.
export const CSS_TARGET = cssInput(
	"Stylesheet path to create/patch\n(default: the one the app's entry imports, then the project's entry,\nthen src/index.css, or index.css with no src/)",
	"stylesheet path",
);
export const CSS_MIGRATE = cssInput(
	"Tailwind CSS entry to translate (auto-detected if omitted)",
	"stylesheet path",
);

export const DRY_RUN = booleanFlag(
	"dryRun",
	"--dry-run",
	"Print what would change, and change nothing",
);
