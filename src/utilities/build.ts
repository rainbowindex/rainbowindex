/**
 * What a family builds its answers and class names from: where a reading's
 * value lands, and the bare root — the empty value, and the one way a root and
 * a value join into a class.
 */

import { single, type UtilityResult } from "./result.js";

/**
 * The empty value part: the bare root itself (`ring`, `grayscale`).
 *
 * A ladder whose root answers a name with no value lists this among its
 * keywords, and a static table writes the bare root as its `""` name; both are
 * joined onto their root by {@link joinRoot}. A resolver asks `ctx.bare`.
 */
export const BARE_VALUE = "";

/**
 * A root and a value joined into a class: `p` and `4` are `p-4`. The
 * {@link BARE_VALUE} is the bare root, and an empty root makes the value the
 * whole class (`block`, `hidden`).
 */
export function joinRoot(root: string, value: string): string {
	if (value === BARE_VALUE) return root;
	return root === "" ? value : `${root}-${value}`;
}

/**
 * Where a reading's value lands: one property, or a builder for a family that
 * writes several declarations around it — a slot and the chain that reads it, a
 * colour multiplied by an alpha slot. A ladder states one (`Ladder.property`),
 * and so does a row's colour (`ColorTarget.property`).
 */
export type Lands = string | ((value: string) => UtilityResult);

/** `value` written where `lands` says. */
export function land(lands: Lands, value: string): UtilityResult {
	return typeof lands === "string" ? single(lands, value) : lands(value);
}
