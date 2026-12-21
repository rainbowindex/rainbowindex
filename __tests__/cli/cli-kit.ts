/**
 * What the CLI suites share beyond the engine's test kit (helpers/): a crash,
 * and the banner it is said with, and the apps the commands run in, each named
 * once in {@link APPS}.
 *
 * A command runs in process through the kit's `captureCommands`, and the whole
 * binary through `main` (helpers/engine/cli.ts); the artifact suites, which run the
 * built CLI, take only the apps.
 */

import type { CliContext } from "../../src/cli/context.js";
import { entry, type ProjectFiles } from "../helpers/fs/test-project.js";

// --- what a crash says ------------------------------------------------------

/**
 * What a crash is said with, after the prefix and ahead of what was thrown:
 * a bug, and where to report it (`sayFailure`, cli/say.ts).
 */
export const CRASH_BANNER =
	"[rainbowindex] Internal error: this is a bug in rainbowindex. Report it at https://github.com/rainbowindex/rainbowindex/issues:";

/**
 * What `main` builds a command's context with, for a context that throws
 * `thrown` on first use: a bug raised inside the command itself, as one in a
 * planner would be.
 */
export function crashingContext(thrown: unknown): () => CliContext {
	const context = new Proxy({} as CliContext, {
		get() {
			throw thrown;
		},
	});
	return () => context;
}

// --- the apps a command runs in ----------------------------------------------

/** The Vite range a fixture app declares: any one `init` accepts. */
const VITE_RANGE = "^7.0.0";

/** The Rainbow Index range an app that already has it declares. */
const INSTALLED = { rainbowindex: "^0.7.0" } as const;

/**
 * A Vite app: its `package.json` declaring Vite, and anything in `manifest`
 * over it, with `files` beside it. With no `files`, the manifest is the whole
 * app: the minimum `init` accepts.
 */
export function viteApp(
	{
		dependencies,
		devDependencies,
	}: {
		readonly dependencies?: Readonly<Record<string, string>>;
		readonly devDependencies?: Readonly<Record<string, string>>;
	} = {},
	files: ProjectFiles = {},
): ProjectFiles {
	return {
		"package.json": JSON.stringify({
			name: "app",
			private: true,
			...(dependencies === undefined ? {} : { dependencies }),
			devDependencies: { vite: VITE_RANGE, ...devDependencies },
		}),
		...files,
	};
}

/** The Tailwind v4 entry the fixtures migrate: one brand colour in `@theme`. */
const TAILWIND_ENTRY = '@import "tailwindcss";\n\n@theme {\n\t--color-brand: #3366ff;\n}\n';

/** A Tailwind v4 app: `entry` at `src/index.css`, unless `files` puts it elsewhere. */
export function tailwindApp(entry = TAILWIND_ENTRY, files: ProjectFiles = {}): ProjectFiles {
	return {
		"package.json": JSON.stringify({ name: "app", private: true }),
		"src/index.css": entry,
		...files,
	};
}

/** The apps the CLI suites run commands in, by what each one is. */
export const APPS = {
	/** A manifest that declares Vite, and nothing else: the least `init` accepts. */
	bare: viteApp(),
	/** {@link APPS.bare} with Rainbow Index declared too, so `init` installs nothing. */
	installed: viteApp({ devDependencies: INSTALLED }),
	/** The app `create vite` leaves, as far as `init` reads it: a TypeScript entry. */
	scaffolded: viteApp({}, { "tsconfig.json": "{}", "src/main.tsx": "createRoot();\n" }),
	/** A Vite app with React and a component, which every command that writes into an app can finish in. */
	react: viteApp(
		{ dependencies: { react: "^19.0.0" } },
		{ "src/main.tsx": "export {};\n", "src/App.tsx": '<div className="flex" />' },
	),
	/** A React app already wired: Rainbow Index declared, and its entry importing a stylesheet that activates the engine. */
	wired: viteApp(
		{ dependencies: { react: "^19.0.0" }, devDependencies: INSTALLED },
		{
			"src/main.tsx": 'import "./index.css";\n',
			"src/index.css": entry(),
			"src/App.tsx": '<div className="p-4 flex" />',
		},
	),
	/** A Tailwind v4 app with one brand colour, for `migrate`. */
	tailwind: tailwindApp(),
} as const satisfies Readonly<Record<string, ProjectFiles>>;
