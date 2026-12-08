// @ts-check

/**
 * The file both rebuild scenarios edit, the same at every size: where it is in
 * a tree, its baseline and the classes that baseline carries, the edits a
 * scenario makes to it, and putting the baseline back.
 *
 * Every edit must present a class no edit before it did, or the engines'
 * candidate caches turn the second and later rebuilds into no-ops and the
 * scenario measures nothing. Arbitrary values are unbounded, unique and
 * compiled from scratch by every engine under test. The baseline is written
 * whenever a tree is prepared and whenever a session closes, so an edit left by
 * a run that was killed is gone before the next run reads the tree.
 */

import { writeFile } from "node:fs/promises";
import { join } from "node:path";

/** The class the file carries in its slot until something edits it. */
const SLOT_BASELINE = "w-[999px]";
const TARGET_ROOT = "flex items-center justify-between gap-2 p-4";
const TARGET_ROWS = Object.freeze([
	"text-sm font-medium",
	"px-3 py-2 rounded-md",
	"text-gray-700 mt-2",
	"block w-full",
	"relative border",
	"grid mb-4",
]);

/** @param {string} slot The class the file carries where edits land. */
function render(slot) {
	return [
		"export function EditTarget({ items }: { items: string[] }) {",
		"\treturn (",
		`\t\t<div className="${slot} ${TARGET_ROOT}">`,
		...TARGET_ROWS.map((classes, i) => `\t\t\t<span className="${classes}">{items[${i}]}</span>`),
		"\t\t</div>",
		"\t);",
		"}",
		"",
	].join("\n");
}

/** @param {number} nth */
function editClass(nth) {
	// Cycle the property so the work is not always the same resolver, and vary
	// the value so no two edits share a candidate.
	const props = ["w", "h", "top", "left", "p", "m", "gap", "text"];
	const prop = props[nth % props.length];
	return `${prop}-[${1000 + nth}px]`;
}

const PATH = "src/edit-target.tsx";
const BASELINE = render(SLOT_BASELINE);

export const EDIT_TARGET = Object.freeze({
	/** Where the file is, from the tree's root. */
	path: PATH,
	baseline: BASELINE,
	/** The baseline's classes, which the tree's ground truth includes. */
	classes: Object.freeze(
		[SLOT_BASELINE, TARGET_ROOT, ...TARGET_ROWS].flatMap((classes) => classes.split(" ")),
	),
	/**
	 * The edits a rebuild scenario makes, one after another: every one rewrites
	 * the file with a class no edit before it carried, in place of the class the
	 * last one did, so the file keeps its shape over a bench run.
	 */
	edits() {
		let nth = 0;
		return {
			/** The next edit: the file's content, and the class it newly carries. */
			next() {
				const added = editClass(nth++);
				return { content: render(added), added };
			},
		};
	},
	/**
	 * Writes the baseline into the tree at `dir`.
	 *
	 * @param {string} dir
	 */
	restore(dir) {
		return writeFile(join(dir, PATH), BASELINE);
	},
});
