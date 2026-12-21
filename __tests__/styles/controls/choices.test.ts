/**
 * Choices (src/styles/controls/choices.css): the words that name a choice,
 * the chip and the segments of a set. A segment binds the pointer, the choice
 * and a refusal at one weight each, so their order decides; it is read in
 * order, a selector the segment binds twice there twice.
 */

import { describe, expect, it } from "vitest";
import { nestedRules, ownDeclarations } from "../../helpers/engine/compiled-css.js";
import { blocksOf, CHOSEN, forcedOf, PRESSABLE, paintOf, part, REFUSED } from "./reader.js";

describe("the segmented control", () => {
	it("sets its segments in a grey track, on its middle line", async () => {
		expect(await paintOf("segmented-track")).toEqual(
			await paintOf("inline-flex items-center bg-component"),
		);
	});

	it("answers the pointer, the choice and a refusal on each segment, the grey over the choice", async () => {
		const rule = await part("segment-button");
		expect(ownDeclarations(rule)).toMatchObject(
			await paintOf("bg-transparent text-secondary-foreground cursor-pointer select-none"),
		);
		// The choice and the refusal weigh one each, so the order decides: the
		// chosen chip and ink, then the grey of a refusal over them, then the
		// chosen pair of forced colours over the grey's. A chosen segment that
		// refuses is both, so it outweighs either: the muted fill, and the grey
		// of a refusal in forced colours over the chosen pair.
		const states = nestedRules(rule);
		// The pointer leaves the chosen one as it is, so its forced colours hold
		// under the pointer too.
		expect([...states.keys()]).toEqual([
			`&:hover${PRESSABLE}:not(${CHOSEN.slice(1)})`,
			CHOSEN,
			REFUSED,
			`${REFUSED}${CHOSEN.slice(1)}`,
			CHOSEN,
		]);
		const [hover, chosen, refused, refusedChosen, forced] = states.values();
		expect(ownDeclarations(hover)).toEqual(await paintOf("text-primary-foreground"));
		expect(ownDeclarations(chosen)).toEqual(await paintOf("choice-chip text-primary-foreground"));
		expect(ownDeclarations(refused)).toEqual(await paintOf("control-disabled"));
		expect(ownDeclarations(refusedChosen)).toEqual(await paintOf("choice-chip-disabled"));
		expect(forcedOf(refusedChosen)).toEqual(forcedOf(await part("forced-chosen-disabled")));
		expect(ownDeclarations(forced)).toEqual({ "forced-color-adjust": "none" });
		// The chosen pair, whole: its arms under the pointer and the press too.
		expect(blocksOf(forced)).toEqual(blocksOf(await part("forced-chosen")));
	});

	it("keeps a chosen choice that refuses in the muted fill of a refusal, with no edge", async () => {
		// Every filled control of the theme refuses so: `primary-control` and
		// `tertiary-control` take `bg-disabled` too.
		expect(await paintOf("choice-chip-disabled")).toEqual(
			await paintOf("bg-disabled inset-ring-transparent"),
		);
	});
});

describe("choice-label", () => {
	it("names a choice in the secondary ink, and changes only the ink when the choice is made", async () => {
		const label = await paintOf("choice-label");
		expect(label).toMatchObject(
			await paintOf("font-sans text-body-sm font-medium text-secondary-foreground"),
		);
		expect(label.transition).toBe("color var(--duration-fast) var(--ease-standard)");
		expect(await paintOf("choice-label-checked")).toEqual(await paintOf("text-primary-foreground"));
	});
});
