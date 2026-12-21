/**
 * The leading `-`. A negatable root (vocabulary/roots.ts `negates`) negates
 * every value form it takes; a value with no negative (`auto`, a direction, a
 * keyword) resolves to nothing under `-`; and every other root refuses the
 * sign — emitting the positive declaration for `-top-full`, `-tracking-tight`
 * or `-w-full` would ship the opposite of what was written. The sign is the
 * root's to read: a signed class is never another root's positive one.
 */

import { isDeepStrictEqual } from "node:util";
import { describe, expect, it, test } from "vitest";
import { negates, ROOTS } from "../../src/vocabulary/roots.js";
import { colorVar } from "../helpers/fixtures/emitted.js";
import { riFor } from "../helpers/engine/merge.js";
import { resolveClass } from "../helpers/engine/resolve.js";
import { sweepRoots } from "../helpers/engine/roots.js";
import { rows } from "../helpers/kit/rows.js";
import { type Emitted, emits, emitted } from "../helpers/engine/emits.js";
import { themeOf, withFixtures } from "../helpers/engine/theme.js";

const theme = withFixtures(["colors", "scales", "typography"]);

describe("negatable roots negate every value form", () => {
	// The spacing family's own signed rows (`-top-full`, `-m-full`, …) are
	// spacing.test.ts's, the fluid ones fluid.test.ts's, a mask's angle
	// effects/masks.test.ts's.
	rows(
		{
			"-tracking-tight": ["letter-spacing", `calc(${theme.tracking.tight} * -1)`],
			"-tracking-[0.1em]": ["letter-spacing", "calc(0.1em * -1)"],
			"-tracking-(--x)": ["letter-spacing", "calc(var(--x) * -1)"],
			"-indent-[12px]": ["text-indent", "calc(12px * -1)"],
			"-indent-(--x)": ["text-indent", "calc(var(--x) * -1)"],
			"-bg-linear-45": ["--ri-gradient-position", "calc(45deg * -1)"],
			"-bg-linear-[45deg]": ["--ri-gradient-position", "calc(45deg * -1)"],
			"-bg-linear-45/oklch": ["--ri-gradient-position", "calc(45deg * -1) in oklch"],
			"-bg-conic-90": ["--ri-gradient-position", "from calc(90deg * -1)"],
			"-outline-offset-[3px]": ["outline-offset", "calc(3px * -1)"],
			"-outline-offset-(--x)": ["outline-offset", "calc(var(--x) * -1)"],
			"-rotate-[10deg]": ["rotate", "calc(10deg * -1)"],
			"-hue-rotate-[10deg]": ["--ri-hue-rotate", "hue-rotate(calc(10deg * -1))"],
			"-scale-50": ["--ri-scale-x", "calc(50% * -1)"],
			"-translate-x-[3px]": ["--ri-translate-x", "calc(3px * -1)"],
		} satisfies Record<string, Emitted>,
		(cls, declaration) => {
			expect(emitted(cls, theme)).toContainEqual(declaration);
		},
	);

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

	describe("each resolves, to something other than its positive", () => {
		rows(
			NEGATABLE.map((cls) => [cls, cls.slice(1)] as const),
			(cls, positive) => {
				const negative = emitted(cls, theme);
				expect(negative).not.toBeNull();
				expect(negative).not.toEqual(emitted(positive, theme));
			},
		);
	});
});

describe("a value or root with no negative meaning resolves to nothing", () => {
	emits(
		[
			// Roots Tailwind gives no negative.
			["-border-2", null],
			["-stroke-2", null],
			["-leading-4", null],
			["-max-w-4", null],
			["-w-full", null],
			["-w-4", null],
			["-text-[12px]", null],
			["-flex", null],
			["-bg-red-500", null],
			["-rounded-full", null],
			["-p-4", null],
			["-gap-4", null],
			["-scroll-p-4", null],
			["-inset-shadow-sm", null],
			["-row-span-2", null],
			["-mask-linear-from-[50%]", null],
			// Values under a negatable root that a sign cannot turn around. That each
			// claims nothing for ri() either is held for every enumerated name's `-`
			// spelling by __tests__/merge/merge-parity-props.test.ts.
			["-m-auto", null],
			["-inset-auto", null],
			["-top-auto", null],
			["-start-auto", null],
			["-inset-x-auto", null],
			["-scroll-m-auto", null],
			["-z-auto", null],
			["-order-first", null],
			["-order-last", null],
			["-order-none", null],
			["-col-auto", null],
			["-row-auto", null],
			["-col-start-auto", null],
			["-scale-3d", null],
			["-space-x-reverse", null],
			["-bg-linear-to-r", null],
			["-bg-linear-[to_bottom]", null],
			["-bg-linear-(--angle)", null],
			["-bg-conic", null],
			["-bg-conic/oklch", null],
			["-bg-conic-[from_90deg]", null],
			["-underline-offset-auto", null],
			["-zoom-in", null],
			["-zoom-out", null],
		],
		theme,
	);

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
			const negative = resolveClass(`-${cls}`, theme).result;
			return negative !== null && isDeepStrictEqual(negative, resolveClass(cls, theme).result)
				? "-… emits its positive"
				: null;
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

	emits(
		{
			"bg-linear-30": { "background-color": colorVar("linear-30") },
			"outline-offset-blue": { "outline-color": colorVar("offset-blue") },
			"-outline-offset-blue": null,
		},
		named,
	);

	test("-bg-linear-30 is the gradient it is with no such colour", () => {
		const gradient = emitted("-bg-linear-30");
		expect(gradient).toContainEqual(["--ri-gradient-position", "calc(30deg * -1)"]);
		expect(emitted("-bg-linear-30", named)).toEqual(gradient);
	});
});
