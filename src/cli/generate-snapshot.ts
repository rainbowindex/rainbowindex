/**
 * `rainbowindex generate-snapshot` — the non-Vite path to a theme-aware `ri()`.
 *
 * `ri()` decides whether `text-lg` is a size or a color by asking the published
 * snapshot. A compile publishes one; a browser bundle never runs a compile, so
 * without help every project-defined size, weight, font slot, and color name is
 * unknown and `ri("text-lg text-white")` drops the size.
 *
 * The Vite plugin solves this with a virtual module. Every other bundler gets
 * this: a small generated file, committed or gitignored as you prefer, that
 * publishes the theme the moment it is imported. Import it once at your entry
 * point, above everything else, and the default `ri()` is correct everywhere.
 *
 * The generated module is deterministic — sorted, and derived from the CSS
 * entry alone — so re-running it on an unchanged theme rewrites nothing and
 * produces no diff. The theme is the one the Vite plugin and the unplugin
 * adapter publish (compile/client-theme.ts).
 */

import { snapshotFromTheme } from "../compile/snapshot.js";
import { docComment } from "./generated.js";
import { themeFilePlan } from "./theme-read.js";

/** `rainbowindex generate-snapshot`'s options. */
export interface GenerateSnapshotOptions {
	cssFile?: string;
	output?: string;
}

/** Default output path, resolved against cwd. */
const SNAPSHOT_FILE = "rainbowindex-snapshot.ts";

/** How a snapshot module this command wrote, whatever theme it holds, is told from a person's. */
const SNAPSHOT_MODULE = docComment("generate-snapshot");

/**
 * The snapshot module, written where `-o` says, inside the project, and never
 * over a file of a person's without a copy (`generatedFile`).
 */
export const planSnapshot = themeFilePlan<GenerateSnapshotOptions>({
	file: SNAPSHOT_FILE,
	format: SNAPSHOT_MODULE,
	files({ theme, path, source, importPath }) {
		const snapshot = snapshotFromTheme(theme);

		const header = SNAPSHOT_MODULE.header({
			from: source,
			body: `
Import this once, as early as possible in your entry point:

  import "${importPath}";

That publishes the theme, so the default \`ri()\` resolves your project's
text sizes, weights, font slots and color names. Without it \`ri()\` has no
theme and can read a size as a color and drop it.

For multi-tenant rendering, more than one theme in one process, import
\`ri\` from here instead of from "rainbowindex": it's bound to this snapshot
and shares no module state.`,
		});
		// JSON.stringify with an indent, embedded as a TS expression: the shape is
		// plain data by construction (serializeSnapshot returns arrays, strings, a
		// string-keyed record, and the `null` a deferring functional root claims), so
		// there is nothing here a bundler must interpret.
		const content = `${header}
import { createRi, hydrateSnapshot, publishSnapshot } from "rainbowindex";

export const snapshot = hydrateSnapshot(${JSON.stringify(snapshot, null, "\t")});

publishSnapshot(snapshot);

export const ri = createRi(snapshot);
`;
		return [{ path, content }];
	},
});
