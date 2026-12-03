/**
 * The stylesheets under a Vite root that activate Rainbow Index: what a source
 * edit recompiles, and what the dev server lists when it starts. Not the theme,
 * which is the entry's alone.
 */

import { readFile } from "node:fs/promises";
import { relative } from "node:path";
import { hasRIActivation } from "../../directives/activation.js";
import { stylesheetsOnDisk } from "../../project/css-files.js";
import { slashes } from "../../paths.js";
import type { ReportOf } from "../../report.js";

/**
 * Every activating CSS file under `root`: the plugin's one walk of the tree,
 * which seeds {@link RiStylesheets}. A folder the walk cannot list is reported to
 * `report` (RI-1601). A file that cannot be read is the compile's to report, and
 * is left out here.
 */
export async function activatingStylesheets(
	root: string,
	report: ReportOf<"RI-1601">,
): Promise<string[]> {
	const read = await Promise.all(
		[...stylesheetsOnDisk(root, report)].map(async (file) => {
			const content = await readFile(file, "utf-8").catch(() => "");
			return hasRIActivation(content) ? file : null;
		}),
	);
	return read.filter((file) => file !== null);
}

/** `file` as the plugin names it to the author: relative to `root`, with `/` on every platform. */
export function rootRelative(root: string, file: string): string {
	return slashes(relative(root, file));
}

/**
 * Every stylesheet that activates Rainbow Index, kept current as the plugin
 * sees each one change. A stylesheet that starts or stops activating changes
 * what the entry lookup would answer, so it drops the project the plugin
 * holds: that rule lives here, once, for every way a file is seen to change.
 */
export interface RiStylesheets extends Iterable<string> {
	readonly size: number;
	/** Keep `file` exactly while `text` activates Rainbow Index; answers whether it does. */
	track(file: string, text: string): boolean;
	/** Read a changed stylesheet off disk and track what it holds now — nothing, for one that is gone. */
	recheck(file: string): Promise<void>;
	/** A file the watcher saw deleted, which activates nothing now. */
	deleted(file: string): void;
}

/** The stylesheets `seed` names, dropping the project through `forgetProject` whenever one starts or stops activating. */
export function riStylesheets(seed: Iterable<string>, forgetProject: () => void): RiStylesheets {
	const files = new Set(seed);
	const track = (file: string, text: string): boolean => {
		const activates = hasRIActivation(text);
		const tracked = files.has(file);
		if (activates) files.add(file);
		else files.delete(file);
		// `transform` runs at `pre`, ahead of the PostCSS pass of the same file:
		// the entry a project gains after the server starts is read before the
		// first pass that needs it.
		if (activates !== tracked) forgetProject();
		return activates;
	};
	return {
		get size() {
			return files.size;
		},
		[Symbol.iterator]: () => files.values(),
		track,
		async recheck(file) {
			const text = await readFile(file, "utf-8").catch(() => null);
			track(file, text ?? "");
		},
		deleted(file) {
			if (files.has(file)) track(file, "");
		},
	};
}
