/**
 * Sizing utilities — width, height, min/max dimensions, size, and their
 * logical spellings. Every root is a ladder (utilities/ladder.ts) over one of
 * the named tables below; `size-*` alone writes two properties.
 */

import type { UtilityContext } from "./context.js";
import { multi, type UtilityResult } from "./result.js";
import { type Ladder, readLadder, type ValueSteps } from "./ladder.js";
import { type Family, ladderRows } from "./roots/types.js";

// ---------------------------------------------------------------------------
// Named size values
// ---------------------------------------------------------------------------

// Each table below is built from the same atoms, so a keyword added to one is
// added where it is legal on every axis and constraint, and `min-w-x` and
// `max-w-x` cannot disagree. The order of each table's keys is the order the
// generated claims and the enumeration list them in, so a table's atoms are
// spelled in that order.

/** The intrinsic sizes every size and constraint takes. */
const INTRINSIC = { min: "min-content", max: "max-content", fit: "fit-content" } as const;

/** All six viewport-relative units, which every size and constraint takes —
 *  `min-w-dvh`, `max-h-dvw` — whatever its axis. */
const VIEWPORT = {
	svw: "100svw",
	lvw: "100lvw",
	dvw: "100dvw",
	svh: "100svh",
	lvh: "100lvh",
	dvh: "100dvh",
} as const;

/** `screen` on one axis: the viewport's width across, its height down. */
const screen = (axis: "inline" | "block") => ({ screen: axis === "inline" ? "100vw" : "100vh" });

/** The line height, a block-axis size. */
const LINE = { lh: "1lh" } as const;

/**
 * The named container-width rem ladder, 3xs–7xl.
 *
 * One table, read by every family upstream feeds from `--container-*`: `w-`,
 * `min-w-`, `max-w-`, `basis-`, and `columns-`. So every one of them takes the
 * same steps, from `3xs` up: `columns-3xs` and `max-w-3xs` both resolve.
 */
export const CONTAINER_WIDTHS: Readonly<Record<string, string>> = Object.freeze({
	"3xs": "16rem",
	"2xs": "18rem",
	xs: "20rem",
	sm: "24rem",
	md: "28rem",
	lg: "32rem",
	xl: "36rem",
	"2xl": "42rem",
	"3xl": "48rem",
	"4xl": "56rem",
	"5xl": "64rem",
	"6xl": "72rem",
	"7xl": "80rem",
});

const NAMED_SIZES: Readonly<Record<string, string>> = Object.freeze({
	auto: "auto",
	full: "100%",
	...screen("inline"),
	...VIEWPORT,
	...INTRINSIC,
});

const HEIGHT_NAMED: Readonly<Record<string, string>> = Object.freeze({
	...NAMED_SIZES,
	...screen("block"),
	...LINE,
});

/** The inline axis reads the container ladder, which upstream gives
 *  `--container-*` to; the block axis and `size-*` do not. */
const INLINE_NAMED: Readonly<Record<string, string>> = Object.freeze({
	...NAMED_SIZES,
	...CONTAINER_WIDTHS,
});

const MAX_W_NAMED: Readonly<Record<string, string>> = Object.freeze({
	none: "none",
	...CONTAINER_WIDTHS,
	full: "100%",
	...INTRINSIC,
	prose: "65ch",
	...screen("inline"),
	...VIEWPORT,
});

const MIN_W_NAMED: Readonly<Record<string, string>> = Object.freeze({
	// `auto` is a min-* value only: `max-width: auto` is not valid CSS, and
	// Tailwind registers no `max-w-auto` either.
	auto: "auto",
	"0": "0px",
	...CONTAINER_WIDTHS,
	full: "100%",
	...INTRINSIC,
	...screen("inline"),
	...VIEWPORT,
});

const MIN_H_NAMED: Readonly<Record<string, string>> = Object.freeze({
	auto: "auto",
	"0": "0px",
	full: "100%",
	...INTRINSIC,
	...LINE,
	...screen("block"),
	...VIEWPORT,
});

const MAX_H_NAMED: Readonly<Record<string, string>> = Object.freeze({
	none: "none",
	full: "100%",
	...INTRINSIC,
	...LINE,
	...screen("block"),
	...VIEWPORT,
});

/** A sizing root: its named table, then a fraction, then the spacing scale,
 *  then a bracket. No sizing root negates. */
const sized = (property: string, keywords: Readonly<Record<string, string>>): Ladder => ({
	property,
	keywords,
	fraction: true,
	spacing: true,
});

/** Every sizing root but `size-*`, and the ladder it reads. Logical roots read
 *  the table of their physical counterpart (`min-inline` is `min-w`). */
const SIZING_LADDERS: Readonly<Record<string, Ladder>> = Object.freeze({
	w: sized("width", INLINE_NAMED),
	h: sized("height", HEIGHT_NAMED),
	inline: sized("inline-size", INLINE_NAMED),
	block: sized("block-size", HEIGHT_NAMED),
	"min-w": sized("min-width", MIN_W_NAMED),
	"max-w": sized("max-width", MAX_W_NAMED),
	"min-h": sized("min-height", MIN_H_NAMED),
	"max-h": sized("max-height", MAX_H_NAMED),
	"min-inline": sized("min-inline-size", MIN_W_NAMED),
	"max-inline": sized("max-inline-size", MAX_W_NAMED),
	"min-block": sized("min-block-size", MIN_H_NAMED),
	"max-block": sized("max-block-size", MAX_H_NAMED),
});

/** What `size-*` reads: the width's steps, whose named values are the ones both
 *  axes take. */
const SIZE_STEPS: ValueSteps = { keywords: NAMED_SIZES, fraction: true, spacing: true };

/**
 * `size-*`: width and height at once. The two scales differ only in their named
 * viewport entries (`screen` is `100vw` across and `100vh` down), so anything
 * else reuses the width's reading as-is.
 */
function resolveSize(ctx: UtilityContext): UtilityResult | null {
	const width = readLadder(SIZE_STEPS, ctx);
	if (!width) return null;
	const height = Object.hasOwn(HEIGHT_NAMED, ctx.value) ? HEIGHT_NAMED[ctx.value] : width;
	return multi(["width", width], ["height", height]);
}

/**
 * The sizing roots, each reading its own ladder. Every ladder's keywords are
 * whole names the parser keeps — `w-full` is not the `w` root with the value
 * `full` to it — claimed by the root, which writes the same property for every
 * value (`RowValues` in roots/types.ts).
 */
export const SIZING: Family = {
	rows: [
		// Both axes at once, read through the width's ladder: offered that
		// ladder's names, which are the ones it resolves.
		{ roots: ["size"], resolvers: [resolveSize], space: SIZE_STEPS },
		...ladderRows(SIZING_LADDERS),
	],
};
