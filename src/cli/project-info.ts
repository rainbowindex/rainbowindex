/**
 * What a command knows of the project at its folder, read once per context
 * (`CliContext.project`, cli/context.ts): its manifest and what it declares, the
 * manager it installs with, and which of the paths a command asks the project
 * root about are there — so `init` and `create` answer "is there a Vite config",
 * "is there `src/`" and "does it write TypeScript" from the one probe.
 */

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { type PackageManifest, readPackageManifest } from "../json-file.js";
import { detectPackageManager, type PackageManager } from "./package-manager.js";

/** Every name a Vite config goes by, in the order `init` looks for one. */
const VITE_CONFIG_FILES = [
	"vite.config.ts",
	"vite.config.mts",
	"vite.config.js",
	"vite.config.mjs",
	"vite.config.cts",
	"vite.config.cjs",
] as const;

/** The configs whose presence says a project writes TypeScript (`init` names its Vite config by it). */
export const TSCONFIG_FILES = ["tsconfig.json", "tsconfig.app.json"] as const;

/**
 * Every path a command asks the project root about: its Vite config, `src/`,
 * and the TypeScript configs. The lockfiles are the package manager's to probe
 * (package-manager.ts).
 */
const PROJECT_PROBES: readonly string[] = Object.freeze([
	...VITE_CONFIG_FILES,
	"src",
	...TSCONFIG_FILES,
]);

/** What a command knows of the project at its folder, read on first use. */
export interface ProjectFacts {
	/** Its `package.json`, or `undefined` when it has none that parses to an object. */
	readonly manifest: PackageManifest | undefined;
	/** Every package the manifest declares, whatever the field ({@link declaredDependencies}). */
	readonly dependencies: ReadonlySet<string>;
	/** The manager it installs with (package-manager.ts). */
	readonly packageManager: PackageManager;
	/** Which of {@link PROJECT_PROBES} its root holds. */
	readonly files: ReadonlySet<string>;
	readonly hasSrc: boolean;
	/** Its Vite config, the first of `VITE_CONFIG_FILES` it has, absolute; `null` with none. */
	readonly viteConfig: string | null;
}

/**
 * Every package the manifest declares, whatever the field: what "does the
 * project have X" means to the CLI, decided once.
 *
 * `peerDependencies` and `optionalDependencies` count as much as the other two.
 * Each field is a different promise about *when* a package is installed, and
 * none of them is a reason to add it a second time under another field, so a
 * package a project declares as a peer is one the CLI does not install.
 */
function declaredDependencies(manifest: PackageManifest | undefined): ReadonlySet<string> {
	return new Set(
		[
			manifest?.dependencies,
			manifest?.devDependencies,
			manifest?.peerDependencies,
			manifest?.optionalDependencies,
		].flatMap((field) => Object.keys(field ?? {})),
	);
}

/**
 * The facts of the project at `cwd`, read now. `packageManager` is the manager
 * to install with in place of detecting it; `env` is where the npm user agent
 * that detection reads last is.
 */
export function readProjectFacts(
	cwd: string,
	{
		env,
		packageManager,
	}: { readonly env: NodeJS.ProcessEnv; readonly packageManager?: PackageManager },
): ProjectFacts {
	const manifest = readPackageManifest(resolve(cwd, "package.json"));
	const dependencies = declaredDependencies(manifest);
	const files = new Set(PROJECT_PROBES.filter((path) => existsSync(resolve(cwd, path))));
	const hasSrc = files.has("src");
	const viteConfig = VITE_CONFIG_FILES.find((name) => files.has(name));
	return {
		manifest,
		dependencies,
		packageManager: packageManager ?? detectPackageManager(cwd, env, manifest),
		files,
		hasSrc,
		viteConfig: viteConfig === undefined ? null : resolve(cwd, viteConfig),
	};
}
