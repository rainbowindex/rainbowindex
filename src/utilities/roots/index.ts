/**
 * Every registration row, family by family: each family module states its own
 * rows and statics (`Family`, roots/types.ts), and the contested roots, which
 * two families read, are stated once (roots/contested.ts).
 *
 * A root has exactly one row, so the order of the families here decides
 * nothing about which resolver wins a name — each row states that for its own
 * roots. It decides only the order the enumeration walks the roots in, which is
 * the label a class two value spaces produce is given.
 */

import { ANCHORS } from "../anchors.js";
import { ANIMATIONS } from "../animations.js";
import { BACKGROUNDS } from "../backgrounds.js";
import { BORDERS } from "../borders.js";
import { FILTERS } from "../effects/filters.js";
import { MASKS } from "../effects/masks.js";
import { SHADOWS } from "../effects/shadows.js";
import { TRANSFORMS } from "../effects/transforms.js";
import { TRANSITIONS } from "../effects/transitions.js";
import { INTERACTION } from "../interaction.js";
import { LAYOUT } from "../layout.js";
import { SIZING } from "../sizing.js";
import { SPACING } from "../spacing.js";
import { SVG } from "../svg.js";
import { TYPOGRAPHY } from "../typography.js";
import { CONTESTED } from "./contested.js";
import { type Family, type RootGroup, settleRow } from "./types.js";

/** Every family, in the order the enumeration walks their roots. */
export const FAMILIES: readonly Family[] = [
	SPACING,
	SIZING,
	TYPOGRAPHY,
	CONTESTED,
	BACKGROUNDS,
	BORDERS,
	LAYOUT,
	ANCHORS,
	INTERACTION,
	SHADOWS,
	TRANSITIONS,
	TRANSFORMS,
	FILTERS,
	MASKS,
	ANIMATIONS,
	SVG,
];

/** Every row, each of its keywords placed (roots/types.ts, `settleRow`). */
export const ROOT_GROUPS: readonly RootGroup[] = FAMILIES.flatMap(({ rows }) => rows).map(
	settleRow,
);

/**
 * The rows' whole names of one kind, each joined onto its root (`""` is the
 * bare root): `whole` for the names a resolver answers and the merge gives a
 * claim row of its own, `wholeByRoot` for the keywords the root claims, a
 * ladder's above all. The parser keeps both kinds whole (utilities/statics.ts).
 */
export function wholeNamesOf(field: "whole" | "wholeByRoot"): readonly string[] {
	const names: string[] = [];
	for (const row of ROOT_GROUPS) {
		for (const root of row.roots) {
			for (const value of row[field]) names.push(value === "" ? root : `${root}-${value}`);
		}
	}
	return Object.freeze(names);
}
