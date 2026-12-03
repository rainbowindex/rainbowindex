/**
 * The `-physical-` infix (vocabulary/properties.ts's `LOGICAL_TO_PHYSICAL`,
 * applied by utilities/index.ts): every directional family writes logical
 * properties, and the infix writes the physical ones instead. Swept over the
 * side maps the families emit from, so a family added to them is held to the
 * infix without a row added here: the inverse was a second, hand-written list,
 * and scroll margin and padding were missing from it — `scroll-ml-physical-4`
 * compiled, and wrote `scroll-margin-inline-start`.
 */

import { describe, expect, it } from "vitest";
import {
	BORDER_DIR_PROPS,
	BORDER_SIDE_COLORS,
	INSET_MAP,
	MARGIN_MAP,
	PADDING_MAP,
	ROUNDED_CORNER,
	ROUNDED_SIDE,
	SCROLL_MARGIN_MAP,
	SCROLL_PADDING_MAP,
} from "../../src/utilities/sides.js";
import { LOGICAL_TO_PHYSICAL } from "../../src/vocabulary/properties.js";
import { declsOf } from "../helpers/resolve.js";

/** A property that names a logical position: an axis, or one end of one. */
const LOGICAL_RE = /-(?:inline|block|start|end)(?:-|$)/;
const isLogical = (property: string): boolean => LOGICAL_RE.test(property);

/** Each family's side map, and a value every one of its roots takes. */
const FAMILIES = [
	["padding", PADDING_MAP, "4"],
	["margin", MARGIN_MAP, "4"],
	["scroll margin", SCROLL_MARGIN_MAP, "4"],
	["scroll padding", SCROLL_PADDING_MAP, "4"],
	["inset", INSET_MAP, "4"],
	["border width", BORDER_DIR_PROPS, "2"],
	["border colour", BORDER_SIDE_COLORS, "current"],
	["a side's corners", ROUNDED_SIDE, "4"],
	["one corner", ROUNDED_CORNER, "4"],
] as const;

/** Every root of every family that writes a logical property, with the family's value. */
const LOGICAL_ROOTS = FAMILIES.flatMap(([family, map, value]) =>
	Object.entries(map)
		.filter(([, properties]) => properties.some(isLogical))
		.map(([root, properties]) => [root, family, value, properties] as const),
);

describe("the -physical- infix", () => {
	it("has a physical spelling for every logical property a side map writes", () => {
		const missing = LOGICAL_ROOTS.flatMap(([, , , properties]) => properties).filter(
			(property) => isLogical(property) && LOGICAL_TO_PHYSICAL[property] === undefined,
		);
		expect(missing, "logical properties the -physical- infix leaves logical").toEqual([]);
		const stillLogical = Object.values(LOGICAL_TO_PHYSICAL).flat().filter(isLogical);
		expect(stillLogical).toEqual([]);
	});

	it.each(LOGICAL_ROOTS)("writes %s's physical properties (%s)", (root, _family, value) => {
		const logical = declsOf(`${root}-${value}`);
		const physical = declsOf(`${root}-physical-${value}`);
		if (logical === null || physical === null)
			throw new Error(`${root}-${value} resolves to nothing`);
		expect(Object.keys(physical).filter(isLogical)).toEqual([]);
		expect(physical).toEqual(
			Object.fromEntries(
				Object.entries(logical).flatMap(([property, written]) =>
					(LOGICAL_TO_PHYSICAL[property] ?? [property]).map((side) => [side, written]),
				),
			),
		);
	});

	it.each([
		["inline-physical-4", "width"],
		["block-physical-4", "height"],
		["min-inline-physical-4", "min-width"],
		["max-inline-physical-4", "max-width"],
		["min-block-physical-4", "min-height"],
		["max-block-physical-4", "max-height"],
	])("writes %s as %s, the size's physical property", (cls, property) => {
		expect(Object.keys(declsOf(cls) ?? {})).toEqual([property]);
	});

	it("pins the scroll families, which the hand-written inverse left out", () => {
		expect(declsOf("scroll-ml-physical-4")).toEqual({
			"scroll-margin-left": "calc(4 * var(--spacing))",
		});
		expect(declsOf("scroll-px-physical-4")).toEqual({
			"scroll-padding-left": "calc(4 * var(--spacing))",
			"scroll-padding-right": "calc(4 * var(--spacing))",
		});
	});
});
