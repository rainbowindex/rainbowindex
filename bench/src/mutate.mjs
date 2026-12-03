// @ts-check

/**
 * The edits both rebuild scenarios make, the in-memory one and the watched one.
 *
 * Every iteration must present a class no iteration before it did, or the
 * engines' candidate caches turn the second and later rebuilds into no-ops and
 * the scenario measures nothing. Arbitrary values are unbounded, unique and
 * compiled from scratch by every engine under test.
 */

import { EDIT_TARGET } from "./tree.mjs";

/** @param {number} nth */
function makeClass(nth) {
	// Cycle the property so the work is not always the same resolver, and vary
	// the value so no two iterations share a candidate.
	const props = ["w", "h", "top", "left", "p", "m", "gap", "text"];
	const prop = props[nth % props.length];
	return `${prop}-[${1000 + nth}px]`;
}

/**
 * The edits a rebuild scenario makes, one after another: every one rewrites
 * `EDIT_TARGET` with a class no edit before it carried, in place of the class
 * the last one did, so the file keeps its shape over a bench run. Both scenarios
 * edit through this, so the in-memory figure and the watched one time the same
 * edits.
 */
export function editStream() {
	let nth = 0;
	return {
		/** The next edit: the file's content, and the class it newly carries. */
		next() {
			const added = makeClass(nth++);
			return { content: EDIT_TARGET.render(added), added };
		},
	};
}
