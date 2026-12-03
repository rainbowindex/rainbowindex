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
import { resolveClass } from "../helpers/resolve.js";
import { emits } from "../helpers/rows.js";
import { defaultTheme } from "../helpers/theme.js";

/**
 * The CSS property a claim names: the claim itself, or what follows its
 * `~family:` namespace, which partitions the merge key and is no part of the
 * property (`namespacedClaim`, merge/claim-codec.ts).
 */
const claimedProperty = (claim: string): string => claim.replace(/^~[^:]*:/, "");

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
	const theme = defaultTheme();
	const snapshot = createThemeSnapshot(theme);
	// Every root of every production row whose value space offers a colour.
	const rows = ROOT_GROUPS.filter((row) => row.readsColor).flatMap((row) => row.roots);

	it.each(rows)("%s", (root) => {
		// What only the colour writes, and what only another reading of the root
		// writes: a mask stop's colour and position both redraw the mask image, and
		// a shadow's colour and its whole shadow both re-emit the shadow.
		const claims = Object.entries(PREFIX_CLAIMS[root] ?? {}).map(
			([reading, claimed]) => [reading, claimed.map(claimedProperty)] as const,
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
		const split = SHAPES.map((shape) => {
			const cls = `${root}-${shape}`;
			const { declarations, warnings } = resolveClass(cls, theme);
			expect(warnings, cls).toEqual([]);
			const written = declarations.map(({ property }) => property);
			const writesColour = written.some((property) => colour.has(property));
			// Never both: a value is the colour or the root's own, not a mix.
			expect(
				!writesColour || !written.some((property) => own.has(property)),
				`${cls} writes ${written.join(", ")}`,
			).toBe(true);
			return [cls, writesColour, readingOf(cls, root, snapshot) === "color"] as const;
		});
		expect(split.filter(([, writes, reads]) => writes !== reads)).toEqual([]);
	});

	it("holds for every kind of root that has a colour", () => {
		// The rows the table walks include the ones a colour shares with a width,
		// a size, a stop position and a whole shadow, and the colour-only ones.
		for (const root of ["border", "border-t", "outline", "stroke", "decoration", "text"]) {
			expect(rows, root).toContain(root);
		}
		for (const root of ["ring", "from", "shadow", "bg", "accent", "scrollbar-thumb"]) {
			expect(rows, root).toContain(root);
		}
	});
});

/**
 * A `/` with nothing after it names no modifier: `bg-conic/` and `bg-radial/`
 * have no rule, as `shadow/` and `@container/` have none, while the bare form
 * and its interpolation do.
 */
describe("a `/` with nothing after it names no modifier", () => {
	emits([
		["bg-conic", { "background-image": "conic-gradient(var(--ri-gradient-stops))" }],
		[
			"bg-conic/oklab",
			{
				"--ri-gradient-position": "in oklab",
				"background-image": "conic-gradient(var(--ri-gradient-stops))",
			},
		],
		["bg-conic/", null],
		["bg-radial/", null],
		["shadow/", null],
		["@container/", null],
	]);
});
