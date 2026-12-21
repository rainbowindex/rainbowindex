/**
 * The SVG family (utilities/svg.ts): stroke width, dash offset, miter limit and
 * opacity, and the `none` paints. Each row is a class and every declaration it
 * sets, read the way the compiler reads it.
 */

import { describe } from "vitest";
import { SVG } from "../../src/utilities/svg.js";
import { emits, everyStatic } from "../helpers/engine/emits.js";

describe("every static the family's table lists", () => {
	everyStatic(SVG.statics ?? {});
});

emits([
	// A stroke width is a plain number, decimals included — a dot, or an
	// underscore where a dot cannot be written.
	["stroke-0", { "stroke-width": "0" }],
	["stroke-1", { "stroke-width": "1" }],
	["stroke-6", { "stroke-width": "6" }],
	["stroke-1.5", { "stroke-width": "1.5" }],
	["stroke-6.4", { "stroke-width": "6.4" }],
	["stroke-6_4", { "stroke-width": "6.4" }],
	["stroke-[3px]", { "stroke-width": "3px" }],
	// The dash offset and the miter limit are decimal ladders too.
	["stroke-offset-4", { "stroke-dashoffset": "4" }],
	["stroke-offset-1.5", { "stroke-dashoffset": "1.5" }],
	["stroke-miter-1.5", { "stroke-miterlimit": "1.5" }],
	["stroke-opacity-50", { "stroke-opacity": "0.5" }],
	["fill-none", { fill: "none" }],
	["stroke-none", { stroke: "none" }],
]);
