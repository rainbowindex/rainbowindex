/**
 * Data, and what stands beside it (src/styles/controls/data.css): the
 * surface, band and rows of a table, the box of a chip, and the turning mark
 * of work in progress.
 */

import { describe, expect, it } from "vitest";
import { ownDeclarations, readRules } from "../../helpers/engine/compiled-css.js";
import { compiled, forcedOf, paintOf, part, statesOf, topRule } from "./reader.js";

describe("the data surface", () => {
	it("sets rows of data on the container, under a band laid over a part's own fill, which forced colours drop", async () => {
		expect(await paintOf("data-surface")).toEqual(await paintOf("rounded-lg bg-container"));
		// A layer, so a band that holds over rows paints the surface under it and
		// stays opaque, and one that does not lets the surface show through.
		const band = await part("data-band");
		expect(ownDeclarations(band)).toEqual({
			"background-image": "linear-gradient(var(--color-component), var(--color-component))",
		});
		expect(forcedOf(band)).toEqual({ "background-image": "none" });
	});

	it("tints a row of data for the pointer, focus and a choice, and deepens it for a press where a row takes one", async () => {
		// The row holds the tint for whatever covers it to lay over the row's
		// own fill, its stripe: it paints nothing itself.
		const row = await part("data-row");
		expect(ownDeclarations(row)).toEqual({});
		expect(statesOf(row)).toEqual([
			[
				'&:is(:hover, :focus-within, [aria-selected="true"])',
				{ "--data-row-tint": "var(--color-transparent-hover)" },
			],
		]);
		const press = await part("data-row-press");
		expect(ownDeclarations(press)).toEqual({});
		expect(statesOf(press)).toEqual([
			["&:active", { "--data-row-tint": "var(--color-component-hover)" }],
		]);
		// What covers the row paints the tint as a fill, which a part's own
		// transition times and forced colours paint as the page.
		expect(await paintOf("data-row-tint")).toEqual({
			"background-color": "var(--data-row-tint, transparent)",
		});
	});

	it("draws a chip's box from variables that a part with sizes sets", async () => {
		expect(await paintOf("chip-box")).toEqual({
			"--chip-height": "20px",
			"--chip-room": "6px",
			"--chip-corner": "var(--rounded-sm)",
			"block-size": "var(--chip-height)",
			"padding-inline": "var(--chip-room)",
			"border-radius": "var(--chip-corner)",
		});
	});
});

describe("loader-mark", () => {
	it("turns the mark over once and then one spoke of eight at a time", async () => {
		const root = await compiled(".part { @a loader-mark; }");
		expect(ownDeclarations(topRule(root))).toEqual({
			...(await paintOf("animate-turn")),
			scale: "-1 1",
		});
		const rules = readRules(root);
		const turn = rules.filter(({ wrappers }) => wrappers.at(-1) === "@keyframes turn");
		expect(turn.map(({ own }) => own.rotate)).toContain("360deg");
		const animations = rules.flatMap(({ own }) => own["--animate-turn"] ?? []);
		expect(animations).toContain("turn 800ms steps(8) infinite");
	});
});
