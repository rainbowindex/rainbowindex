/**
 * `rainbowindex init` and `rainbowindex create`: an existing Vite app wired for
 * Rainbow Index, or a new one scaffolded and then wired.
 */

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DOCS_ORIGIN, stop } from "../diagnostics.js";
import { decodePreset } from "../project/preset.js";
import { stylesheetToRewrite } from "../project/css-files.js";
import type { CliContext } from "./context.js";
import { commandLine, getCreateCommand, getInstallCommand } from "./package-manager.js";
import { importedFiles, importsKind, toImportPath } from "./paths.js";
import { applyPlan, type DryRun, type FileEdit, installPlan, type Plan, plan } from "./plan.js";
import { TSCONFIG_FILES } from "./project-info.js";
import { added, created, plain, replaced, type Said, say, tell, updated } from "./say.js";
import { insertFirst, insertImportStatement } from "./source-edit.js";
import { patchViteConfig, VITE_CONFIG_MANUAL_SNIPPET, VITE_CONFIG_SOURCE } from "./vite-config.js";

/** `rainbowindex init`'s options. */
export interface InitOptions {
	/** The stylesheet to create or patch. */
	cssFile?: string;
	/** A playground theme, packed. Decoded by `init`; see src/project/preset.ts. */
	preset?: string;
}

/** `rainbowindex create`'s options: `init`'s, and what to scaffold where. */
export interface CreateOptions extends InitOptions, DryRun {
	targetDir: string;
	template?: string;
}

/** What {@link planInit} plans from: the flags, with the preset already decoded. */
interface InitPlanInput {
	cssFile?: string;
	/** The playground theme as CSS, or `null` with no `--preset`. */
	presetCSS: string | null;
	/** Whose work a stylesheet already there is. */
	owner: StylesheetOwner;
}

const ENTRY_FILES = [
	"src/main.tsx",
	"src/main.ts",
	"src/main.jsx",
	"src/main.js",
	"main.tsx",
	"main.ts",
	"main.jsx",
	"main.js",
] as const;

const DEFAULT_CREATE_TEMPLATE = "react-ts";

/**
 * Whose work a stylesheet that already exists is. `init` meets the app's own,
 * and a preset is never written over that. `create` meets the one the template
 * wrote seconds earlier, which holds nobody's work yet, so the preset replaces it.
 */
type StylesheetOwner = "app" | "template";

/** The theme `--preset` holds, as CSS: a token that does not decode stops the command, with RI-1611. */
function presetCSSOf(opts: Pick<InitOptions, "preset">): Promise<string | null> {
	return opts.preset === undefined ? Promise.resolve(null) : decodePreset(opts.preset);
}

/** What `init` does: the preset decoded, then the wiring planned (`planInit`). */
export async function planInitCommand(opts: InitOptions, context: CliContext): Promise<Plan> {
	// Decoded before anything is planned, so a bad token leaves nothing installed
	// and nothing written.
	const presetCSS = await presetCSSOf(opts);
	return planInit({ cssFile: opts.cssFile, presetCSS, owner: "app" }, context);
}

/**
 * What wiring the Vite app the context runs in takes: the plugin in its config,
 * the activation import in its stylesheet — created if there is none, and
 * imported from the app's entry then — and the package, installed last.
 *
 * Worked out whole before any of it is done. A config that cannot be patched
 * (an unterminated `plugins: [`) stops the command here, so nothing is
 * installed and nothing written, rather than leaving a project half-wired with
 * a dependency and a stylesheet it did not ask for.
 */
async function planInit(opts: InitPlanInput, context: CliContext): Promise<Plan> {
	const { cwd } = context;
	const viteConfigPath = loadViteProject(context);
	const entries = await entryModules(context);
	const cssPath = await resolveStylesheetPath(context, entries, opts.cssFile);
	const { presetCSS, owner } = opts;

	const shownCSS = context.show(cssPath);
	const config = await viteConfigEdit(context, viteConfigPath, entries);
	const original = await context.read(cssPath);
	const preset =
		presetCSS === null ? null : presetEdit(cssPath, shownCSS, presetCSS, original, owner);
	const stylesheet = preset ?? activationEdit(cssPath, shownCSS, original);
	const entryImport = original === null ? stylesheetImportEdit(context, entries[0], cssPath) : null;
	const edits = [config, stylesheet, entryImport].filter((edit) => edit !== null);
	// Run once every file is written, or, with `RI_OFFLINE` set, said as the
	// command to run by hand (`installPlan`, cli/plan.ts).
	const { dependencies, packageManager } = context.project();
	const needsPackage = !dependencies.has("rainbowindex");
	const install = needsPackage
		? installPlan(
				getInstallCommand(packageManager, ["rainbowindex"], { dev: true }),
				context,
				"dev dependency: rainbowindex",
			)
		: null;

	const after: Said[] = [tell("Initialized", "initialize", `Vite project: ${cwd}`)];
	if (presetCSS !== null && preset === null) {
		after.push(
			plain(""),
			say(`--preset not applied: ${shownCSS} already exists.`),
			say("Paste this in yourself if you want it:"),
			plain(""),
			plain(presetCSS),
		);
	}
	if (edits.length === 0 && !needsPackage) {
		after.push(say("Rainbow Index was already wired for Vite."));
	} else {
		after.push(
			plain(""),
			say("Next steps:"),
			plain("  1. Restart your dev server (Vite must reload vite.config to pick up the plugin)."),
			plain(
				"  2. Add utility classes to your components. Autocomplete works after `rainbowindex generate-types`.",
			),
			plain(
				`  3. Customize via CSS directives (@color, @text, @spacing). See ${DOCS_ORIGIN}/docs/theming.md`,
			),
		);
	}
	return plan({
		edits,
		installs: install?.installs,
		after: [...after, ...(install?.after ?? [])],
	});
}

/**
 * Scaffold a Vite app with `create vite`, then wire it as `init` would. The
 * scaffold runs first — there is nothing to plan the wiring against before it —
 * so a dry run says what it would run and stops there.
 */
export async function createViteProject(opts: CreateOptions, context: CliContext): Promise<void> {
	const { cwd, runner } = context;
	const { packageManager } = context.project();
	const targetRoot = resolve(cwd, opts.targetDir);
	await ensureScaffoldTargetIsUsable(targetRoot);

	// Decoded before the scaffold for the reason `init` decodes it before
	// anything is planned, and here a bad token would also leave an app behind
	// that a second run refuses as a directory that is not empty.
	const presetCSS = await presetCSSOf(opts);

	const template = opts.template || DEFAULT_CREATE_TEMPLATE;
	const scaffold = getCreateCommand(packageManager, opts.targetDir, template);
	const command = commandLine(scaffold);
	// The scaffold is said as a plan's step is, in the tense the run is in.
	await applyPlan(plan({ notes: [tell("Running:", "run:", command)] }), context, opts);
	if (opts.dryRun) {
		context.out.say("Would then wire the new app as `rainbowindex init` does.");
		return;
	}
	await runner.run(scaffold.command, scaffold.args, cwd);

	// Every template ships a stylesheet its entry imports. It is the template's,
	// not yet anyone's work, so --preset is written over it. The new app is read
	// afresh, and installs with the manager its folder was scaffolded by.
	const app = context.at(targetRoot, { packageManager });
	await applyPlan(
		await planInit({ cssFile: opts.cssFile, presetCSS, owner: "template" }, app),
		app,
	);

	const shownTarget = context.show(targetRoot);
	context.out.say(`Ready: ${shownTarget}`);
	context.out.say(`Next: cd ${shownTarget} && ${packageManager} run dev`);
}

/**
 * The project's Vite config when it has one; a project that is not a Vite app
 * stops `init`, with RI-1623.
 */
function loadViteProject(context: CliContext): string | null {
	const { manifest, dependencies, viteConfig } = context.project();
	const hasViteScript = Object.values(manifest?.scripts ?? {}).some((script) =>
		/\bvite\b/.test(script),
	);
	if (!dependencies.has("vite") && !hasViteScript && viteConfig === null) {
		throw stop(
			"RI-1623",
			`"${context.cwd}" doesn't look like a Vite project. Add Vite first or run rainbowindex create <app-name>.`,
		);
	}
	return viteConfig;
}

/** Stops `create`, with RI-1623, when the folder it scaffolds into holds anything already. */
async function ensureScaffoldTargetIsUsable(targetRoot: string): Promise<void> {
	if (!existsSync(targetRoot)) return;
	const entries = await readdir(targetRoot);
	if (entries.length > 0) {
		throw stop(
			"RI-1623",
			`Target directory "${targetRoot}" already exists and isn't empty. Choose a new directory.`,
		);
	}
}

/**
 * The config with the plugin registered: a new one, or the existing one
 * patched — `null` when it has it. One the transform cannot read its way into
 * stops `init`, with RI-1623 and the lines to add by hand.
 */
async function viteConfigEdit(
	context: CliContext,
	// The project's, as its facts were probed — nothing between the probe and
	// this call creates a Vite config.
	existingPath: string | null,
	entries: readonly EntryModule[],
): Promise<FileEdit | null> {
	if (!existingPath) {
		const path = resolve(context.cwd, chooseViteConfigName(context, entries));
		return {
			path,
			content: VITE_CONFIG_SOURCE,
			said: [created(`Vite config: ${context.show(path)}`)],
		};
	}

	const original = await context.readFound(existingPath);
	const patched = patchViteConfig(original);
	if (typeof patched !== "string") {
		throw stop(
			"RI-1623",
			`Couldn't update "${existingPath}" (${patched.reason}).\n\n` +
				`Add these lines to your Vite config:\n${VITE_CONFIG_MANUAL_SNIPPET}`,
		);
	}
	if (patched === original) return null;
	const shown = context.show(existingPath);
	return {
		path: existingPath,
		content: patched,
		said: [updated(`Vite config: ${shown}`)],
	};
}

/** One of the app's JavaScript entries ({@link ENTRY_FILES}) that it has, and what it holds. */
interface EntryModule {
	readonly path: string;
	readonly source: string;
}

/** Every one of {@link ENTRY_FILES} the app at the context's folder has, in that order. */
async function entryModules(context: CliContext): Promise<EntryModule[]> {
	const paths = ENTRY_FILES.map((name) => resolve(context.cwd, name));
	const sources = await Promise.all(paths.map((path) => context.read(path)));
	return paths.flatMap((path, i) => {
		const source = sources[i];
		return source === null ? [] : [{ path, source }];
	});
}

/**
 * Any stylesheet on a candidate path is one `init` can wire: it asks the
 * lookup for the file, not for a theme, since the theme is what it is about
 * to add.
 */
const anyStylesheet = (): boolean => true;

/**
 * The stylesheet `init` creates or patches: the one named, else the one the
 * app's entry already imports, else the one the project's lookup settles on —
 * `rainbowindex.json`'s `css`, then the candidate paths, as every command finds
 * it — else `src/index.css`, or `index.css` with no `src/`.
 */
async function resolveStylesheetPath(
	context: CliContext,
	entries: readonly EntryModule[],
	cssFile?: string,
): Promise<string> {
	const { cwd } = context;
	// Held to the project, and absolute, by now (`Invocation.run`, cli/args.ts).
	if (cssFile) return cssFile;
	return (
		(await importedStylesheet(entries, context)) ??
		stylesheetToRewrite(cwd, context.out, { accepts: anyStylesheet }) ??
		resolve(cwd, context.project().hasSrc ? "src/index.css" : "index.css")
	);
}

/**
 * The stylesheet `preset`, a theme from the playground, writes: into a file this
 * command creates, or over the stylesheet a template scaffolded moments ago. `null`
 * when it is declined. Overwriting a stylesheet someone already has would be the
 * one destructive thing `init` does, and a flag on a setup command is not where a
 * person expects to lose work, so against the app's own entry the preset is
 * declined, loudly, with the theme printed so it can be pasted deliberately.
 */
function presetEdit(
	path: string,
	shown: string,
	preset: string,
	original: string | null,
	owner: StylesheetOwner,
): FileEdit | null {
	if (original === null) {
		return {
			path,
			content: preset,
			said: [created(`stylesheet: ${shown} (from --preset)`)],
		};
	}
	if (owner === "app") return null;
	return {
		path,
		content: preset,
		said: [replaced(`the template's stylesheet with --preset: ${shown}`)],
	};
}

/**
 * The stylesheet with the package's marker in it: created with nothing else, or
 * `null` when it is wired. One that imports the marker — `rainbowindex`, however it
 * is spelled, `rainbowindex/index.css` and `url(rainbowindex)` included — gains no
 * second one.
 */
function activationEdit(path: string, shown: string, original: string | null): FileEdit | null {
	if (original === null) {
		return {
			path,
			content: '@import "rainbowindex";\n',
			said: [created(`stylesheet: ${shown}`)],
		};
	}
	if (importsKind(original, "marker")) return null;
	return {
		path,
		// First, ahead of every import the stylesheet has: the marker activates the
		// theme the rest of the file is written against.
		content: insertFirst(original, '@import "rainbowindex";'),
		said: [updated(`stylesheet: ${shown}`)],
	};
}

/**
 * The app's entry importing a stylesheet `init` created — `null` when there is
 * no entry, or it imports the file already, however the import spells it.
 */
function stylesheetImportEdit(
	context: CliContext,
	entry: EntryModule | undefined,
	cssPath: string,
): FileEdit | null {
	if (entry === undefined) return null;
	if (importedFiles(entry.source, entry.path, context.cwd).includes(cssPath)) return null;
	const relativePath = toImportPath(dirname(entry.path), cssPath);
	return {
		path: entry.path,
		content: insertImportStatement(entry.source, `import "${relativePath}";`),
		said: [added(`stylesheet import: ${context.show(entry.path)}`)],
	};
}

/**
 * The stylesheet the app's JavaScript entries import, the first that is there,
 * when one does: the one step of finding the stylesheet that is `init`'s own,
 * since a stylesheet with no theme yet is found by who imports it. Read through
 * the context, which is where `init` reads the one it takes.
 */
async function importedStylesheet(
	entries: readonly EntryModule[],
	context: CliContext,
): Promise<string | null> {
	for (const entry of entries) {
		for (const stylesheet of importedFiles(entry.source, entry.path, context.cwd)) {
			if (stylesheet?.endsWith(".css") && (await context.read(stylesheet)) !== null) {
				return stylesheet;
			}
		}
	}
	return null;
}

/** The name a new Vite config takes: TypeScript where the project writes it, else the module kind it is. */
function chooseViteConfigName(context: CliContext, entries: readonly EntryModule[]): string {
	const { manifest, dependencies, files } = context.project();
	const typeScriptEntry = ["src/main.ts", "src/main.tsx"].map((name) => resolve(context.cwd, name));
	if (
		TSCONFIG_FILES.some((name) => files.has(name)) ||
		entries.some((entry) => typeScriptEntry.includes(entry.path)) ||
		dependencies.has("typescript")
	) {
		return "vite.config.ts";
	}
	return manifest?.type === "module" ? "vite.config.js" : "vite.config.mjs";
}
