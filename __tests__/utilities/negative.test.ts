/**
 * The leading `-`. A negatable root (vocabulary/roots.ts `negates`) negates
 * every value form it takes; a value with no negative (`auto`, a direction, a
 * keyword) resolves to nothing under `-`; and every other root refuses the
 * sign — emitting the positive declaration for `-top-full`, `-tracking-tight`
 * or `-w-full` would ship the opposite of what was written. The sign is the
 * root's to read: a signed class is never another root's positive one.
 */

import { describe, expect, it, test } from "vitest";
import { negates, ROOTS } from "../../src/vocabulary/roots.js";
import { riFor } from "../helpers/merge.js";
import { declsOf } from "../helpers/resolve.js";
import { compileClasses } from "../helpers/rules.js";
import { themeOf, withFixtures } from "../helpers/theme.js";
import { sweepRoots } from "../helpers/roots.js";

const theme = withFixtures(["colors", "scales", "typography"]);

/** A class's declaration blocks, selectors stripped, or "" when it emits nothing. */
function body(cls: string): string {
	return compileClasses([cls], theme)
		.rules.map((rule) => rule.css.slice(rule.css.indexOf("{")))
		.join("\n");
}

const rulesFor = (cls: string) => compileClasses([cls], theme).rules;

describe("negatable roots negate every value form", () => {
	// The spacing family's own signed rows (`-top-full`, `-m-full`, …) are
	// spacing.test.ts's.
	test.each([
		["-tracking-tight", `letter-spacing: calc(${theme.tracking.tight} * -1)`],
		["-tracking-[0.1em]", "letter-spacing: calc(0.1em * -1)"],
		["-tracking-(--x)", "letter-spacing: calc(var(--x) * -1)"],
		["-indent-[12px]", "text-indent: calc(12px * -1)"],
		["-indent-(--x)", "text-indent: calc(var(--x) * -1)"],
		["-bg-linear-45", "--ri-gradient-position: calc(45deg * -1)"],
		["-bg-linear-[45deg]", "--ri-gradient-position: calc(45deg * -1)"],
		["-bg-linear-45/oklch", "--ri-gradient-position: calc(45deg * -1) in oklch"],
		["-bg-conic-90", "--ri-gradient-position: from calc(90deg * -1)"],
		["-outline-offset-[3px]", "outline-offset: calc(3px * -1)"],
		["-outline-offset-(--x)", "outline-offset: calc(var(--x) * -1)"],
	])("%s emits %s", (cls, declaration) => {
		expect(body(cls)).toContain(`${declaration};`);
	});

	// Every negatable root of the vocabulary, one spelling each — `4`, or a
	// value of the root's own scale where it reads no number. The sign is
	// decided on the root the parser splits the class into, so a root the
	// parser read differently (`backdrop` + `hue-rotate-4`) fails here.
	const SAMPLE: Readonly<Record<string, string>> = { tracking: "tight" };
	const NEGATABLE = ROOTS.filter(negates).map((root) => `-${root}-${SAMPLE[root] ?? "4"}`);

	test("are the vocabulary's, every family of them", () => {
		expect(NEGATABLE).toEqual(
			expect.arrayContaining(["-inset-x-4", "-my-4", "-scroll-mx-4", "-spin-in-4", "-zoom-out-4"]),
		);
	});

	test.each(NEGATABLE)("%s resolves, to something other than its positive", (cls) => {
		const negative = body(cls);
		expect(negative).not.toBe("");
		expect(negative).not.toBe(body(cls.slice(1)));
	});
});

describe("a value or root with no negative meaning resolves to nothing", () => {
	test.each([
		// Roots Tailwind gives no negative.
		"-border-2",
		"-stroke-2",
		"-leading-4",
		"-max-w-4",
		"-w-full",
		"-w-4",
		"-text-[12px]",
		"-flex",
		"-bg-red-500",
		"-rounded-full",
		"-p-4",
		"-gap-4",
		"-scroll-p-4",
		"-inset-shadow-sm",
		"-row-span-2",
		"-mask-linear-from-[50%]",
		// Values under a negatable root that a sign cannot turn around. That each
		// claims nothing for ri() either is held for every enumerated name's `-`
		// spelling by __tests__/merge/merge-parity-props.test.ts.
		"-m-auto",
		"-inset-auto",
		"-top-auto",
		"-start-auto",
		"-inset-x-auto",
		"-scroll-m-auto",
		"-z-auto",
		"-order-first",
		"-order-last",
		"-order-none",
		"-col-auto",
		"-row-auto",
		"-col-start-auto",
		"-scale-3d",
		"-space-x-reverse",
		"-bg-linear-to-r",
		"-bg-linear-[to_bottom]",
		"-bg-linear-(--angle)",
		"-bg-conic",
		"-bg-conic/oklch",
		"-bg-conic-[from_90deg]",
		"-underline-offset-auto",
		"-zoom-in",
		"-zoom-out",
	])("%s", (cls) => {
		expect(rulesFor(cls)).toEqual([]);
	});

	it("no root emits its positive declarations under a `-`", () => {
		// Over every root, a negative class either emits nothing
		// or emits something its positive does not. Zero is excluded — `-m-0` is `0`.
		const values = [
			"4",
			"px",
			"full",
			"auto",
			"1/2",
			"45",
			"[12px]",
			"(--x)",
			"none",
			"sm",
			"tight",
			"first",
			"reverse",
			"3d",
			"to-r",
			"error-500",
			"[50%]",
		];
		const ignored = sweepRoots(["", ...values], (cls) => {
			const negative = body(`-${cls}`);
			return negative !== "" && negative === body(cls) ? "-… emits its positive" : null;
		});
		expect(ignored).toEqual([]);
	});
});

describe("a value form with no negative claims nothing for ri()", () => {
	// These compile to no rule at all, so claiming the positive form's properties
	// would make ri() keep the negative spelling and drop the class that styles
	// the element. Which value forms refuse the sign is the generators' answer,
	// derived beside the claims (NAMES_WITH_NO_NEGATIVE in
	// src/merge/static-props.generated.ts); that every such spelling claims nothing is
	// merge-parity-props.test.ts's sweep.
	const ri = riFor(theme);

	it("keeps the class whose rule still applies", () => {
		expect(ri("inset-4 -inset-auto")).toBe("inset-4 -inset-auto");
		expect(ri("order-2 -order-first")).toBe("order-2 -order-first");
		expect(ri("zoom-in-50 -zoom-in")).toBe("zoom-in-50 -zoom-in");
		// The unsigned spellings still merge — this is about the sign, not the name.
		expect(ri("inset-4 inset-auto")).toBe("inset-auto");
		expect(ri("order-2 order-first")).toBe("order-first");
	});
});

describe("a signed class is its own root's to read", () => {
	// Theme colours named like a longer root's value: `bg-linear-30` is the
	// colour `linear-30` to `bg`, and `outline-offset-blue` the colour
	// `offset-blue` to `outline`. Neither `bg` nor `outline` has a negative, so
	// the signed class is the longer root's alone, never the positive colour.
	const named = themeOf("@color { linear: 0.2 30; offset-blue: oklch(0.6 0.2 160); }");

	test("the unsigned class is the colour", () => {
		expect(declsOf("bg-linear-30", named)).toEqual({
			"background-color": "var(--color-linear-30)",
		});
		expect(declsOf("outline-offset-blue", named)).toEqual({
			"outline-color": "var(--color-offset-blue)",
		});
	});

	test("the signed class is the longer root's, or nothing", () => {
		expect(declsOf("-bg-linear-30", named)).toEqual({
			"--ri-gradient-position": "calc(30deg * -1)",
			"background-image": "linear-gradient(var(--ri-gradient-stops))",
		});
		expect(declsOf("-outline-offset-blue", named)).toBeNull();
	});
});
