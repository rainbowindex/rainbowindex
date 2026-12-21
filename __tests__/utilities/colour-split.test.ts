/**
 * The colour split, decided once for every family: a root that reads a colour
 * beside a value of its own — a width, a size, a stop position, a whole shadow —
 * writes the colour exactly where `ri()` reads one (merge/resolve.ts), and never
 * the colour and its own value at once. Both layers ask `arbitraryRole` with the
 * own value the root's row states (utilities/roots/types.ts, `ColorTarget`).
 */

import { describe, expect, it } from "vitest";
import { createThemeSnapshot } from "../../src/engine/theme-snapshot.js";
import { PREFIX_CLAIMS } from "../../src/merge/claim-tables.js";
import { readingOf } from "../../src/merge/resolve.js";
import { ROOT_GROUPS } from "../../src/utilities/roots/index.js";
import { resolveClass } from "../helpers/engine/resolve.js";
import { faults, rows } from "../helpers/kit/rows.js";
import { shippedDefaults } from "../helpers/engine/theme.js";
import { claimedProperty } from "../merge/claim-reading.js";

describe("a root that reads a colour writes one exactly where `ri()` reads it", () => {
	/**
	 * Arbitrary values every colour-or-own split reads differently: lengths,
	 * percentages and numbers, colours by name, hex and function, custom
	 * properties in both spellings and under each hint, whole shadows, images, and
	 * each with an alpha.
	 */
	const SHAPES = [
		"[3px]",
		"[50%]",
		"[2]",
		"[1.5]",
		"[thin]",
		"[calc(1px*2)]",
		"[red]",
		"[#fff]",
		"[rgb(0_0_0)]",
		"[currentcolor]",
		"[var(--x)]",
		"(--x)",
		"[length:var(--x)]",
		"(length:--x)",
		"[color:var(--x)]",
		"(color:--x)",
		"[number:var(--x)]",
		"[percentage:var(--x)]",
		"[line-width:var(--x)]",
		"[0_0_2px_red]",
		"[1px_solid_red]",
		"[url(/a.png)]",
		"[3px]/7",
		"[red]/50",
		"(--x)/50",
		"[color:red]/50",
	];
	const theme = shippedDefaults();
	const snapshot = createThemeSnapshot(theme);
	// Every root of every production row whose value space offers a colour.
	const colourRoots = ROOT_GROUPS.filter((row) => row.readsColor).flatMap((row) => row.roots);

	rows(
		colourRoots.map((root) => [root, PREFIX_CLAIMS[root] ?? {}] as const),
		(root, claimed) => {
			// What only the colour writes, and what only another reading of the root
			// writes: a mask stop's colour and position both redraw the mask image, and
			// a shadow's colour and its whole shadow both re-emit the shadow.
			const claims = Object.entries(claimed).map(
				([reading, properties]) => [reading, properties.map(claimedProperty)] as const,
			);
			const colours = claims.find(([reading]) => reading === "color")?.[1] ?? [];
			const others = new Set(
				claims
					.filter(([reading]) => !["color", "bare", "slash"].includes(reading))
					.flatMap(([, properties]) => properties),
			);
			const colour = new Set(colours.filter((property) => !others.has(property)));
			const own = new Set([...others].filter((property) => !colours.includes(property)));
			expect(colour.size, `${root} writes a colour of its own`).toBeGreaterThan(0);
			const classes = SHAPES.map((shape) => `${root}-${shape}`);
			const found = faults(classes, (cls) => {
				const { declarations, warnings } = resolveClass(cls, theme);
				if (warnings.length > 0) return `warns ${warnings.join("; ")}`;
				const written = declarations.map(({ property }) => property);
				const writesColour = written.some((property) => colour.has(property));
				// Never both: a value is the colour or the root's own, not a mix.
				if (writesColour && written.some((property) => own.has(property))) {
					return `writes the colour and its own value, ${written.join(", ")}`;
				}
				const readsColour = readingOf(cls, root, snapshot) === "color";
				if (writesColour === readsColour) return null;
				return `${writesColour ? "writes" : "writes no"} colour, ri() ${readsColour ? "reads" : "reads no"} colour`;
			});
			expect(found).toEqual([]);
		},
	);

	it("holds for every kind of root that has a colour", () => {
		// The rows the table walks include the ones a colour shares with a width,
		// a size, a stop position and a whole shadow, and the colour-only ones.
		expect(colourRoots).toEqual(
			expect.arrayContaining([
				...["border", "border-t", "outline", "stroke", "decoration", "text"],
				...["ring", "from", "shadow", "bg", "accent", "scrollbar-thumb"],
			]),
		);
	});
});
