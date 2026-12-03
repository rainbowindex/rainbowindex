/**
 * `src/migrate/preset-scales.ts` against the preset it describes.
 *
 * The migrator writes one `initial` removal per token when a Tailwind entry
 * clears a namespace, so the list of tokens has to be the preset's list. The
 * migrator cannot read the preset — it takes text and returns text, with no
 * `node:` in its graph — so the preset's generator writes the names down beside
 * it, and `__tests__/generated.test.ts` holds that file to the generator. This
 * does not share the generator's reading of Tailwind's theme.css: it compiles
 * the real `rainbowindex/tailwind.css` and asks the resolved theme what the
 * preset added.
 *
 * "Added" is the operative word. A resolved theme is the engine's defaults plus
 * the preset, and `--color-*: initial` in Tailwind clears Tailwind's scale, not
 * this compiler's `paper`/`ink`. So each scale is diffed against an empty
 * project's, and what the preset contributes is what must be listed.
 */

import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { SCALES } from "../../src/directives/scales.js";
import { PRESET_SCALES } from "../../src/migrate/preset-scales.js";
import { PRESET_BREAKPOINTS } from "../../src/migrate/preset-scales.generated.js";
import { SHADOW_FAMILIES } from "../../src/migrate/model.js";
import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import { FLAT_SCALES } from "../../src/theme/scales.js";
import { PRESET } from "../helpers/preset.js";

const preset = analyzeProjectCSS(PRESET).theme;
const empty = analyzeProjectCSS("").theme;

/**
 * Directive → the scale on a resolved theme that holds its tokens: every scale
 * row the directives read, and the two directives whose entries are not a
 * scale row's — `@color`'s ramps and `@animate`'s blocks.
 */
const FIELDS: Readonly<Record<string, keyof ResolvedTheme>> = {
	...Object.fromEntries(
		Object.entries({ ...FLAT_SCALES, ...SCALES }).map(([directive, row]) => [directive, row.field]),
	),
	color: "colors",
	animate: "animations",
};

/** The tokens the preset adds to one scale, in the resolver's order. */
function added(directive: string): string[] {
	const field = FIELDS[directive];
	const before = new Set(Object.keys(empty[field] as Record<string, unknown>));
	return Object.keys(preset[field] as Record<string, unknown>).filter((key) => !before.has(key));
}

describe("PRESET_SCALES matches rainbowindex/tailwind.css", () => {
	for (const directive of Object.keys(FIELDS)) {
		it(`lists every @${directive} token the preset ships, and no other`, () => {
			// A sorted comparison: the migrator emits removals in this list's order,
			// which is the preset's, but a drift in the order is not a drift in what
			// is cleared and should not fail here.
			expect([...(PRESET_SCALES.get(directive) ?? [])].sort()).toEqual(added(directive).sort());
		});
	}

	it("names only directives that hold tokens", () => {
		expect([...PRESET_SCALES.keys()].filter((directive) => !(directive in FIELDS))).toEqual([]);
	});

	it("names no directive the preset ships nothing in", () => {
		// The migrator reads a miss as "nothing restores this scale, so the clear is
		// already the state". A stale row would write removals for tokens that do
		// not exist; a stale absence would silently undo a clear.
		expect(
			[...PRESET_SCALES.keys()].filter((directive) => PRESET_SCALES.get(directive)?.length === 0),
		).toEqual([]);
	});

	it("spells the DEFAULT of every namespace that has one", () => {
		// Tailwind's bare `--radius` / `--shadow` / `--blur` are the DEFAULT of their
		// namespace, and its `-*: initial` takes them with the rest (checked against
		// tailwindcss 4.3.3). Missing them would leave `shadow` resolving after
		// `--shadow-*: initial`.
		for (const directive of ["rounded", "shadow", "blur"] as const) {
			expect(PRESET_SCALES.get(directive)).toContain("DEFAULT");
		}
	});

	it("names the families the preset ships as @utility rather than tokens", () => {
		// These read no theme namespace, so no removal reaches them and the migrator
		// reports the clear instead. The preset has to actually define them, or the
		// report is about nothing.
		const names = new Set(preset.customUtilities.map((cu) => cu.name));
		for (const family of SHADOW_FAMILIES) {
			expect(
				[...names].some((name) => name === family || name.startsWith(`${family}-`)),
				family,
			).toBe(true);
		}
	});

	it("holds each breakpoint at the length the preset gives it", () => {
		const before = new Set(Object.keys(empty.breakpoints));
		const lengths = Object.entries(preset.breakpoints).filter(([name]) => !before.has(name));
		expect(Object.fromEntries(lengths)).toEqual(PRESET_BREAKPOINTS);
	});
});
