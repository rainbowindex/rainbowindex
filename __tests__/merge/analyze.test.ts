/**
 * `analyzeMerge` (merge/analyze.ts): which class each dropped one lost to, and
 * an output that is `ri()`'s own. Every call states the snapshot it reads, the
 * shipped defaults' where a case names no theme.
 */

import { describe, expect, test } from "vitest";
import { analyzeMerge } from "../../src/merge/analyze.js";
import { createRi } from "../../src/merge/index.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { snapshotOf } from "../helpers/engine/merge.js";
import { rows } from "../helpers/kit/rows.js";

/** The shipped defaults' snapshot: no colour, no type scale, no custom utility. */
const shipped = snapshotOf();

const snapshot = snapshotOf(`
${BRAND_COLOR}@text { display: 4rem, 1.05; lg: 1.25rem, 1.4; }
@utility card { background: red; padding: 1rem; border-radius: 8px; }
`);

describe("analyzeMerge — drop attribution", () => {
	test("rightmost same-property class wins", () => {
		const result = analyzeMerge(["px-2", "py-1", "px-4"], shipped);
		expect(result.output).toBe("py-1 px-4");
		expect(result.kept).toEqual([1, 2]);
		expect(result.dropped).toEqual([{ index: 0, className: "px-2", overriddenBy: [2] }]);
	});

	test("shorthand dominates both axes", () => {
		const result = analyzeMerge(["px-2", "py-1", "p-4"], shipped);
		expect(result.output).toBe("p-4");
		expect(result.dropped.map((d) => d.className).sort()).toEqual(["px-2", "py-1"]);
		for (const drop of result.dropped) {
			expect(drop.overriddenBy).toEqual([2]);
		}
	});

	test("a leading shorthand survives later longhands (mirrors ri)", () => {
		// ri() drops a class only when its own claims are covered — p-2 claims
		// the `padding` shorthand, which px/py longhands never claim. The
		// compiled stylesheet's cascade order settles the visual outcome, so
		// dedup stays conservative here.
		const result = analyzeMerge(["p-2", "px-4", "py-4"], shipped);
		expect(result.output).toBe("p-2 px-4 py-4");
		expect(result.dropped).toEqual([]);
	});

	test("joint overrides attribute every winner", () => {
		// text-lg claims font-size + line-height; the arbitrary property covers
		// font-size and leading-tight covers line-height — only together do
		// they dominate it, so the attribution lists both.
		const result = analyzeMerge(["text-lg", "[font-size:16px]", "leading-tight"], snapshot);
		expect(result.output).toBe("[font-size:16px] leading-tight");
		expect(result.dropped).toEqual([{ index: 0, className: "text-lg", overriddenBy: [1, 2] }]);
	});

	test("duplicate classes attribute to the surviving copy", () => {
		const result = analyzeMerge(["flex", "flex"], shipped);
		expect(result.output).toBe("flex");
		expect(result.dropped).toEqual([{ index: 0, className: "flex", overriddenBy: [1] }]);
	});

	test("variants partition the claim namespace", () => {
		expect(analyzeMerge(["px-2", "hover:px-4"], shipped).dropped).toEqual([]);
		expect(analyzeMerge(["hover:px-2", "sm:hover:px-4"], shipped).dropped).toEqual([]);
		const sameVariant = analyzeMerge(["hover:px-2", "hover:px-4"], shipped);
		expect(sameVariant.dropped).toEqual([{ index: 0, className: "hover:px-2", overriddenBy: [1] }]);
	});

	test("variant order canonicalizes for claims", () => {
		const result = analyzeMerge(["sm:hover:px-2", "hover:sm:px-4"], shipped);
		expect(result.dropped).toEqual([{ index: 0, className: "sm:hover:px-2", overriddenBy: [1] }]);
	});

	test("!important partitions from normal declarations", () => {
		expect(analyzeMerge(["px-2!", "px-4"], shipped).dropped).toEqual([]);
		expect(analyzeMerge(["px-2!", "px-4!"], shipped).dropped).toEqual([
			{ index: 0, className: "px-2!", overriddenBy: [1] },
		]);
	});

	test("unknown classes always survive", () => {
		const result = analyzeMerge(["totally-unknown", "flex", "totally-unknown"], shipped);
		expect(result.dropped).toEqual([]);
		expect(result.kept).toEqual([0, 1, 2]);
	});

	test("dual-mode text: size and color do not conflict", () => {
		const result = analyzeMerge(["text-lg", "text-brand-500"], snapshot);
		expect(result.dropped).toEqual([]);
	});
});

describe("analyzeMerge — theme snapshots", () => {
	test("custom text size conflicts only with the snapshot", () => {
		// No type scale ships, so under the shipped defaults "display" is not a
		// known text size: text-display resolves as a color claim and a color
		// drops it.
		expect(analyzeMerge(["text-display", "text-brand-500"], shipped).dropped).toEqual([
			{ index: 0, className: "text-display", overriddenBy: [1] },
		]);
		// With it, text-display claims font-size/line-height — a color no longer
		// conflicts with it, and another size does.
		expect(analyzeMerge(["text-display", "text-brand-500"], snapshot).dropped).toEqual([]);
		expect(analyzeMerge(["text-display", "text-lg"], snapshot).dropped).toEqual([
			{ index: 0, className: "text-display", overriddenBy: [1] },
		]);
	});

	test("multi-property custom utility survives partial overrides", () => {
		const partial = analyzeMerge(["card", "p-8"], snapshot);
		expect(partial.dropped).toEqual([]);
		expect(partial.output).toBe("card p-8");
	});

	test("a custom utility with only nested rules drops nothing", () => {
		// `bg-noise` fell through to the `bg` prefix and claimed background-color.
		const nested = snapshotOf(`${BRAND_COLOR}@utility bg-noise { &::before { opacity: 0.5; } }`);
		expect(analyzeMerge(["bg-brand-500", "bg-noise"], nested).dropped).toEqual([]);
	});
});

describe("analyzeMerge — output parity with ri()", () => {
	const cases: readonly (readonly string[])[] = [
		["px-2", "py-1", "px-4"],
		["px-2", "py-1", "p-4"],
		["flex", "flex"],
		["hover:px-2", "hover:px-4", "px-1"],
		["sm:hover:px-2", "hover:sm:px-4"],
		["px-2!", "px-4"],
		["totally-unknown", "flex"],
		["text-display", "text-lg", "card", "p-8"],
		["text-lg", "text-brand-500"],
	];

	const bound = createRi(snapshot);
	rows(
		cases.map((classes) => [classes.join(" "), classes] as const),
		(_label, classes) => {
			expect(analyzeMerge(classes, snapshot).output).toBe(bound(...classes));
		},
	);

	test("kept indices reproduce the output", () => {
		for (const classes of cases) {
			const result = analyzeMerge(classes, snapshot);
			expect(result.kept.map((i) => classes[i]).join(" ")).toBe(result.output);
		}
	});
});
