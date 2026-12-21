/**
 * The stylesheets under a Vite root that activate Rainbow Index: what a source
 * edit recompiles, and what the dev server lists when it starts. Not the theme,
 * which is the entry's alone.
 */

import { readFile } from "node:fs/promises";
import { displayPath } from "../../display-path.js";
import { diagnostic } from "../../diagnostics.js";
import { hasRIActivation } from "../../directives/activation.js";
import { stylesheetsOnDisk } from "../../project/node/css-files.js";
import type { Report, ReportOf } from "../../report.js";
import { compareCodeUnits } from "../../text.js";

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

/**
 * Say which stylesheets activate Rainbow Index, as the dev server does once it
 * listens: each from `root`, sorted, through `info` — or RI-1602 when there is
 * none, which is about no stylesheet, so no `ri-disable` can silence it.
 */
export function sayStylesheets(
	root: string,
	stylesheets: Iterable<string>,
	info: (line: string) => void,
	report: Report,
): void {
	const files = [...stylesheets].sort(compareCodeUnits);
	if (files.length === 0) {
		report.report(
			diagnostic(
				"RI-1602",
				`The Vite plugin is registered, but no CSS entry with \`@import "rainbowindex"\` was found under ${root}. Create one, such as src/index.css, import it from your app entry and restart the dev server. Or run \`rainbowindex init\`.`,
			),
		);
		return;
	}
	info(`CSS entries: ${files.map((file) => displayPath(root, file)).join(", ")}`);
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
