/**
 * The sizing family (utilities/sizing.ts): width and height, their min/max
 * forms and logical spellings, the container ladder and fractions. Each row is
 * a class and every declaration it sets, read the way the compiler reads it.
 */

import { describe, expect, test } from "vitest";
import { declsOf } from "../helpers/resolve.js";
import { emits } from "../helpers/rows.js";

describe("width and height", () => {
	emits([
		["w-4", { width: "calc(4 * var(--spacing))" }],
		["w-full", { width: "100%" }],
		["w-px", { width: "1px" }],
		["w-1/2", { width: "50%" }],
		["w-[300px]", { width: "300px" }],
		["h-screen", { height: "100vh" }],
		["h-px", { height: "1px" }],
		["h-lh", { height: "1lh" }],
		["min-w-0", { "min-width": "0px" }],
		["min-w-px", { "min-width": "1px" }],
		["min-w-1/2", { "min-width": "50%" }],
		["max-w-lg", { "max-width": "32rem" }],
		["max-w-prose", { "max-width": "65ch" }],
		["max-h-px", { "max-height": "1px" }],
		["max-h-lh", { "max-height": "1lh" }],
	]);

	// The viewport units are not tied to an axis: a block length can be a
	// fraction of the viewport's width, and an inline one of its height.
	emits([
		["min-w-dvh", { "min-width": "100dvh" }],
		["max-w-svh", { "max-width": "100svh" }],
		["min-h-dvw", { "min-height": "100dvw" }],
		["max-h-lvw", { "max-height": "100lvw" }],
	]);

	// `size-*` sets the width, then the height.
	emits([
		["size-4", { width: "calc(4 * var(--spacing))", height: "calc(4 * var(--spacing))" }],
		["size-px", { width: "1px", height: "1px" }],
	]);

	// `auto` is a min-width/min-height value and not a max-* one, which is why
	// Tailwind registers `min-w-auto` and no `max-w-auto`; the logical spellings
	// share the physical tables.
	emits([
		["min-w-auto", { "min-width": "auto" }],
		["min-h-auto", { "min-height": "auto" }],
		["min-inline-auto", { "min-inline-size": "auto" }],
		["min-block-auto", { "min-block-size": "auto" }],
		["max-w-auto", null],
		["max-h-auto", null],
		["max-inline-auto", null],
		["max-block-auto", null],
	]);
});

/**
 * `inline-*` and `block-*` are the logical width and height, beside the
 * `inline` and `block` display values, which they leave alone.
 */
describe("logical sizing", () => {
	emits([
		["inline-4", { "inline-size": "calc(4 * var(--spacing))" }],
		["inline-auto", { "inline-size": "auto" }],
		["inline-px", { "inline-size": "1px" }],
		["inline-full", { "inline-size": "100%" }],
		["inline-screen", { "inline-size": "100vw" }],
		["inline-dvw", { "inline-size": "100dvw" }],
		["inline-dvh", { "inline-size": "100dvh" }],
		["inline-lvw", { "inline-size": "100lvw" }],
		["inline-svh", { "inline-size": "100svh" }],
		["inline-min", { "inline-size": "min-content" }],
		["inline-max", { "inline-size": "max-content" }],
		["inline-fit", { "inline-size": "fit-content" }],
		["inline-1/2", { "inline-size": "50%" }],
		["inline-[20cqi]", { "inline-size": "20cqi" }],
		["inline-(--w)", { "inline-size": "var(--w)" }],
		// The block axis: `screen` is the viewport's height.
		["block-4", { "block-size": "calc(4 * var(--spacing))" }],
		["block-screen", { "block-size": "100vh" }],
		["block-full", { "block-size": "100%" }],
		["block-lh", { "block-size": "1lh" }],
		["min-inline-4", { "min-inline-size": "calc(4 * var(--spacing))" }],
		["max-inline-full", { "max-inline-size": "100%" }],
		["min-inline-1/2", { "min-inline-size": "50%" }],
		["max-inline-[40rem]", { "max-inline-size": "40rem" }],
		["min-block-dvh", { "min-block-size": "100dvh" }],
		["max-block-lh", { "max-block-size": "1lh" }],
		["min-block-(--v)", { "min-block-size": "var(--v)" }],
		["inline", { display: "inline" }],
		["inline-block", { display: "inline-block" }],
		["block", { display: "block" }],
	]);
});

/**
 * Any fraction, not only the ones completion offers: the fraction space is
 * infinite and Tailwind compiles all of it, so a lookup table alone rejected
 * `w-7/9`. Every family that takes a fraction reads it through the one reader
 * (utilities/values.ts), so the same fraction is the same length everywhere.
 */
describe("fractions", () => {
	emits([
		["w-1/3", { width: "33.333333%" }],
		["w-7/9", { width: "calc(7 / 9 * 100%)" }],
		["max-w-13/17", { "max-width": "calc(13 / 17 * 100%)" }],
		["w-1/0", null],
		["w-a/b", null],
		["w-1.5/3", null],
		["w-/3", null],
		["w-3/", null],
	]);

	test.each([
		["max-w", "max-width"],
		["min-inline", "min-inline-size"],
		["basis", "flex-basis"],
		["inset", "inset"],
		["inset-x", "inset-inline"],
		["top", "inset-block-start"],
		["translate-x", "--ri-translate-x"],
	])("%s-<fraction> writes to %s the length w-<fraction> is", (root, property) => {
		for (const fraction of ["1/2", "1/3", "2/3", "5/12", "7/9", "13/17"]) {
			const cls = `${root}-${fraction}`;
			expect(declsOf(cls)?.[property], cls).toBe(declsOf(`w-${fraction}`)?.width);
		}
	});
});

/**
 * The container ladder — Tailwind's `--container-*` namespace — is one table,
 * read by every inline-axis family upstream feeds from it, so `max-w-3xs`
 * resolves as `columns-3xs` does.
 */
describe("the container ladder", () => {
	emits([
		["w-md", { width: "28rem" }],
		["w-3xs", { width: "16rem" }],
		["w-2xs", { width: "18rem" }],
		["min-w-md", { "min-width": "28rem" }],
		["max-w-3xs", { "max-width": "16rem" }],
		["basis-md", { "flex-basis": "28rem" }],
		["columns-3xs", { columns: "16rem" }],
		["inline-md", { "inline-size": "28rem" }],
		["min-inline-md", { "min-inline-size": "28rem" }],
	]);

	// An inline-axis scale stays off the block axis, as upstream keeps it: the
	// ladder is read per branch rather than added to the named sizes, which
	// `size-` and `h-` would have read too.
	emits([
		["h-md", null],
		["size-md", null],
		["block-md", null],
		["min-h-md", null],
		["max-h-md", null],
	]);

	// …and shadows neither the spacing scale nor the keyword values.
	emits([
		["w-4", { width: "calc(4 * var(--spacing))" }],
		["w-full", { width: "100%" }],
		["basis-4", { "flex-basis": "calc(4 * var(--spacing))" }],
		["min-w-0", { "min-width": "0px" }],
	]);
});
