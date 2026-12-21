/**
 * The `-physical-` infix (vocabulary/properties.ts's `LOGICAL_TO_PHYSICAL`,
 * applied by utilities/index.ts): every directional family writes logical
 * properties, and the infix writes the physical ones instead. Swept over the
 * side maps the families emit from, so a family added to them is held to the
 * infix without a row added here: the inverse was a second, hand-written list,
 * and scroll margin and padding were missing from it — `scroll-ml-physical-4`
 * compiled, and wrote `scroll-margin-inline-start`.
 */

import { isDeepStrictEqual } from "node:util";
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
import { spacing } from "../helpers/fixtures/emitted.js";
import { faults, rows } from "../helpers/kit/rows.js";
import { emits, emitted } from "../helpers/engine/emits.js";

/** A property that names a logical position: an axis, or one end of one. */
const LOGICAL_RE = /-(?:inline|block|start|end)(?:-|$)/;
const isLogical = (property: string): boolean => LOGICAL_RE.test(property);

/**
 * Where each logical position lands on a horizontal, left-to-right page — the
 * CSS fact, written here rather than read from the table under test, so a
 * wrong entry in `LOGICAL_TO_PHYSICAL` fails against it.
 */
const SIDES: Readonly<Record<string, readonly string[]>> = {
	"inline-start": ["left"],
	"inline-end": ["right"],
	"block-start": ["top"],
	"block-end": ["bottom"],
	inline: ["left", "right"],
	block: ["top", "bottom"],
};

/** A corner, its block end first: `start-end` is the top right. */
const CORNERS: Readonly<Record<string, string>> = {
	"start-start": "top-left",
	"start-end": "top-right",
	"end-start": "bottom-left",
	"end-end": "bottom-right",
};

/** The logical sizes. */
const SIZES: Readonly<Record<string, string>> = { inline: "width", block: "height" };

/**
 * The physical properties `property` lands on, in order: each side the position
 * names, an inset's being the bare side. A property that names no logical
 * position lands on itself.
 */
function physicalOf(property: string): readonly string[] {
	const corner = /^border-((?:start|end)-(?:start|end))-radius$/.exec(property);
	if (corner) return [`border-${CORNERS[corner[1]]}-radius`];
	const size = /^((?:min-|max-)?)(inline|block)-size$/.exec(property);
	if (size) return [`${size[1]}${SIZES[size[2]]}`];
	const side = /^([a-z-]+?)-((?:inline|block)(?:-start|-end)?)(-(?:width|style|color))?$/.exec(
		property,
	);
	if (side === null) return [property];
	const [, family, position, aspect = ""] = side;
	return SIDES[position].map((at) => (family === "inset" ? at : `${family}-${at}${aspect}`));
}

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

	it("lands each logical property on the sides a left-to-right page puts it on", () => {
		const misplaced = faults(
			Object.entries(LOGICAL_TO_PHYSICAL),
			([logical, physical]) =>
				isDeepStrictEqual(physical, physicalOf(logical)) ? null : `lands on ${physical.join(", ")}`,
			([logical]) => logical,
		);
		expect(misplaced).toEqual([]);
	});

	describe("writes a family's physical properties, the value as the logical class writes it", () => {
		rows(
			LOGICAL_ROOTS.map(
				([root, , value]) => [`${root}-physical-${value}`, `${root}-${value}`] as const,
			),
			(cls, logicalClass) => {
				const logical = emitted(logicalClass);
				expect(logical, `${logicalClass} resolves`).not.toBeNull();
				expect(emitted(cls)).toEqual(
					logical?.flatMap(([property, value]) =>
						physicalOf(property).map((side) => [side, value]),
					),
				);
			},
		);
	});

	describe("writes a size's physical property", () => {
		emits([
			["inline-physical-4", { width: spacing("4") }],
			["block-physical-4", { height: spacing("4") }],
			["min-inline-physical-4", { "min-width": spacing("4") }],
			["max-inline-physical-4", { "max-width": spacing("4") }],
			["min-block-physical-4", { "min-height": spacing("4") }],
			["max-block-physical-4", { "max-height": spacing("4") }],
		]);
	});

	describe("pins the scroll families, which the hand-written inverse left out", () => {
		emits([
			["scroll-ml-physical-4", { "scroll-margin-left": spacing("4") }],
			[
				"scroll-px-physical-4",
				{ "scroll-padding-left": spacing("4"), "scroll-padding-right": spacing("4") },
			],
		]);
	});
});
