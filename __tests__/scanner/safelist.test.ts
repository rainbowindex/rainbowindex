/**
 * `safelist()` (safelist.ts): at runtime, the class list its arguments
 * join to; to the scanner, a call whose literal arguments are classes in every
 * file type, plain `.js` included, so a library's dist can name the classes it
 * renders. Discovering a dependency's safelisted files is
 * package-discovery.test.ts.
 */

import { describe, expect } from "vitest";
import { safelist } from "../../src/safelist.js";
import { readings } from "../helpers/engine/candidates.js";
import { rows } from "../helpers/kit/rows.js";

describe("safelist() at runtime", () => {
	rows(
		(
			[
				[["a", "b", "c"], "a b c"],
				[["a", false, "b", null, "c", undefined, ""], "a b c"],
				[["flex items-center", "px-4"], "flex items-center px-4"],
				[[false, null, undefined, ""], ""],
				[[], ""],
			] as const
		).map(
			([parts, joined]) =>
				[`joins ${JSON.stringify(parts)} to ${JSON.stringify(joined)}`, { parts, joined }] as const,
		),
		(_case, { parts, joined }) => {
			expect(safelist(...parts)).toBe(joined);
		},
	);
});

describe("a safelist() call, to the scanner", () => {
	readings({
		"names a class with each literal argument": {
			path: "x.js",
			content: `import { safelist } from "rainbowindex";\nconst base = safelist("stroke-cap-round", "stroke-join-round", "stroke-3.2");`,
			values: {
				"stroke-cap-round": "safelist",
				"stroke-join-round": "safelist",
				"stroke-3.2": "safelist",
			},
		},
		"names a class with each token of one literal": {
			path: "x.js",
			content: `safelist("fill-none stroke-current");`,
			values: { "fill-none": "safelist", "stroke-current": "safelist" },
		},
		"reads a template literal without interpolation": {
			path: "x.js",
			content: "safelist(`rotate-90 -scale-x-100`);",
			values: { "rotate-90": "safelist", "-scale-x-100": "safelist" },
		},
		// `BASE` is a variable, so the second call contributes the literal
		// "rotate-90" alone; BASE's classes come from its own call on the line
		// above.
		"reads its literal arguments, and no variable's value": {
			path: "x.js",
			content: `const BASE = safelist("stroke-3.2");\nconst cls = safelist(BASE, "rotate-90");`,
			values: { "stroke-3.2": "safelist", "rotate-90": "safelist", BASE: "absent" },
		},
		// A sentence that spells the call is documentation: its literals are read
		// as the rest of the sentence is, and no editor acts on them as classes.
		"in a comment is no call, and declares nothing": {
			path: "x.js",
			content: `// call safelist("x-6") to keep it`,
			values: { "x-6": "expression" },
		},
		"in prose is no call, and declares nothing": {
			path: "notes.md",
			content: `Call safelist("x-6") to keep it.`,
			values: { "x-6": "expression" },
		},
		"is read in a plain .js file, as a library's dist is": {
			path: "dist/library.js",
			content: `var x=safelist("fill-current","rotate-90");`,
			values: { "fill-current": "safelist", "rotate-90": "safelist" },
		},
		// Read where no other helper pass runs — an HTML file's script — so only
		// the call reader can give a literal the safelist origin: a name that
		// merely ends in `safelist`, or a literal outside any call, is the
		// whole-file scan's plain token.
		"is a call of that name only": {
			path: "notes.html",
			content: `<script>notsafelist("x-1"); safelist_("x-2"); const s = "x-3"; safelist("x-4"); obj.safelist("x-5");</script>`,
			values: {
				"x-1": "plain",
				"x-2": "plain",
				"x-3": "plain",
				"x-4": "safelist",
				"x-5": "safelist",
			},
		},
	});
});
