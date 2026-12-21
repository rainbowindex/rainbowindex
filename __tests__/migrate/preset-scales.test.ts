/**
 * `src/migrate/preset-scales.ts` against the preset it describes.
 *
 * The migrator writes one `initial` removal per token when a Tailwind entry
 * clears a namespace, so the list of tokens has to be the preset's list. The
 * migrator cannot read the preset — it takes text and returns text, with no
 * `node:` in its graph — so the preset's generator writes the names down beside
 * it, and `__tests__/core/generated.test.ts` holds that file to the generator.
 * This does not share the generator's reading of Tailwind's theme.css: it
 * compiles the real `rainbowindex/tailwind.css` and asks the resolved theme
 * what the preset added.
 *
 * "Added" is the operative word. A resolved theme is the engine's defaults plus
 * the preset, and `--color-*: initial` in Tailwind clears Tailwind's scale, not
 * this compiler's `paper`/`ink`. So each scale is diffed against an empty
 * project's, and what the preset contributes is what must be listed.
 */

import { describe, expect, it } from "vitest";
import type { NamedRecord } from "../../src/directives/foundation.js";
import { DIRECTIVE_TYPE_NAMES } from "../../src/directives/names.js";
import { themeFieldOf } from "../../src/directives/registry.js";
import { SCALES } from "../../src/directives/scales.js";
import { SHIPPED_SCALES, tokensAClearRemoves } from "../../src/migrate/preset-scales.js";
import { PRESET_BREAKPOINTS, PRESET_TOKENS } from "../../src/migrate/preset-scales.generated.js";
import { SHADOW_FAMILIES } from "../../src/migrate/model.js";
import { FLAT_SCALES } from "../../src/theme/scales.js";
import { presetTheme } from "../helpers/engine/shipped-styles.js";
import { shippedDefaults } from "../helpers/engine/theme.js";

const preset = presetTheme();
const empty = shippedDefaults();

/**
 * Directive → the record on a resolved theme its names merge into, as the
 * registry joins them (`themeFieldOf`): every scale, `@color`'s palette and
 * `@animate`'s blocks.
 */
const FIELDS: Readonly<Record<string, NamedRecord>> = Object.fromEntries(
	DIRECTIVE_TYPE_NAMES.flatMap((directive) => {
		const field = themeFieldOf(directive);
		return field === null ? [] : [[directive, field]];
	}),
);

/** The tokens the preset adds to one scale, each with its value, in the resolver's order. */
function added(directive: string): [token: string, value: unknown][] {
	const field = FIELDS[directive];
	return Object.entries(preset[field]).filter(([token]) => !Object.hasOwn(empty[field], token));
}

describe("the preset tokens a clear removes match rainbowindex/tailwind.css", () => {
	for (const directive of Object.keys(FIELDS)) {
		it(`lists every @${directive} token the preset ships, and no other`, () => {
			// A sorted comparison: the migrator emits removals in this list's order,
			// which is the preset's, but a drift in the order is not a drift in what
			// is cleared and should not fail here.
			expect([...tokensAClearRemoves(directive).preset].sort()).toEqual(
				added(directive)
					.map(([token]) => token)
					.sort(),
			);
		});
	}

	it("SHIPPED_SCALES lists every token a stylesheet with no directives holds, by scale", () => {
		// What a clear has to remove besides the preset's, read from what the
		// compiler resolves with nothing declared: a token the defaults gain is
		// removed from the day it ships.
		const scales = Object.entries({ ...FLAT_SCALES, ...SCALES });
		const held = scales
			.map(([directive, { field }]) => [directive, Object.keys(empty[field])] as const)
			.filter(([, tokens]) => tokens.length > 0);
		expect(held.length).toBeGreaterThan(0);
		expect([...SHIPPED_SCALES].map(([directive, tokens]) => [directive, [...tokens]])).toEqual(
			held,
		);
	});

	it("names only directives that hold tokens", () => {
		expect(Object.keys(PRESET_TOKENS).filter((directive) => !(directive in FIELDS))).toEqual([]);
	});

	it("names no directive the preset ships nothing in", () => {
		// The migrator reads a miss as "nothing restores this scale, so the clear is
		// already the state". A stale row would write removals for tokens that do
		// not exist; a stale absence would silently undo a clear.
		expect(
			Object.keys(PRESET_TOKENS).filter(
				(directive) => tokensAClearRemoves(directive).preset.length === 0,
			),
		).toEqual([]);
	});

	it("spells the DEFAULT of every namespace that has one", () => {
		// Tailwind's bare `--radius` / `--shadow` / `--blur` are the DEFAULT of their
		// namespace, and its `-*: initial` takes them with the rest (checked against
		// tailwindcss 4.3.3). Missing them would leave `shadow` resolving after
		// `--shadow-*: initial`.
		for (const directive of ["rounded", "shadow", "blur"] as const) {
			expect(tokensAClearRemoves(directive).preset).toContain("DEFAULT");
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
		expect(Object.fromEntries(added("breakpoint"))).toEqual(PRESET_BREAKPOINTS);
	});
});
