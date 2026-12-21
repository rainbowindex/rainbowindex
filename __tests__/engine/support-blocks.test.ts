/**
 * The `@property` registrations a compile carries (engine/support-blocks.ts),
 * read as the structured `registrations` the result hands out, and as the
 * `@property` rules each support row prints from them.
 *
 * A custom property inherits unless it is registered, so a slot two classes
 * meet on carries a parent's answer onto a child: measured in Chrome over the
 * compiler's own output, a child's `shadow-md` under a parent's
 * `shadow-red-500` drew red, a parent's `ring-offset-4` widened a child's
 * `ring-2`, and `<div class="drop-shadow-md"><div class="blur-sm">` gave the
 * child `filter: blur(8px) drop-shadow(…)` where Tailwind gives `blur(8px)`.
 * The inline `var(…, <fallback>)` a value carries cannot answer it — a
 * fallback covers a property that is unset, and an inherited one is set — so
 * each such slot is registered `inherits: false`, as Tailwind registers each
 * `--tw-*` slot, value for value.
 */

import { describe, expect, it, test } from "vitest";
import type { CompilationResult } from "../../src/engine/index.js";
import { SUPPORT_BLOCKS, type SupportBlock } from "../../src/engine/support-blocks.js";
import { propertyBlock } from "../../src/css/print.js";
import { ANIMATION_SLOTS } from "../../src/utilities/animations.js";
import { FAMILIES } from "../../src/utilities/roots/index.js";
import { SUPPORT_ORDER } from "../../src/utilities/roots/types.js";
import type { SlotRegistration } from "../../src/utilities/slots.js";
import { BACKDROP_FILTER_SLOTS, FILTER_SLOTS } from "../../src/utilities/effects/filters.js";
import { offered } from "../helpers/engine/offered.js";
import { type Allowed, holdKnown, holdRule } from "../helpers/checkout/policy.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { presetTheme } from "../helpers/engine/shipped-styles.js";
import { shippedDefaults, themeOf, withFixtures } from "../helpers/engine/theme.js";

/** How an engine slot is spelled: `--ri-` and its name. */
const RI_SLOT = String.raw`--ri-[\w-]+`;

/** Every engine slot a text names between `before` and `after`, the slot its first capture. */
const slots = (before = "", after = ""): RegExp => new RegExp(`${before}(${RI_SLOT})${after}`, "g");

/** The enter/exit animation row: the one that registers the enter slots, and the keyframes it emits. */
const ANIMATION_ROW: SupportBlock =
	SUPPORT_BLOCKS.find((block) =>
		block.registrations.some((slot) => slot.name === "--ri-enter-opacity"),
	) ?? expect.fail("no support row registers --ri-enter-opacity");

/** The registration a compile carries for `slot`, or undefined. */
function registrationOf(
	result: Pick<CompilationResult, "registrations">,
	slot: string,
): SlotRegistration | undefined {
	return result.registrations.find((registration) => registration.name === slot);
}

describe("the shadow and ring slots", () => {
	const theme = withFixtures(
		["scales"],
		themeOf(
			"@shadow { DEFAULT: 0 1px 3px rgb(0 0 0 / 0.1); md: 0 4px 6px -1px rgb(0 0 0 / 0.1); }",
		),
	);

	// Each shadow family's alpha slot, which a size's `/alpha` writes and the
	// family's colour reads: `100%` where nothing wrote it, which also makes a
	// colour class with no size beside it the plain colour.
	test.each([
		["shadow-theme-500", "--ri-shadow-alpha"],
		["shadow-md/20", "--ri-shadow-alpha"],
		["inset-shadow-theme-500", "--ri-inset-shadow-alpha"],
		["inset-shadow-[inset_0_1px_2px_red]/50", "--ri-inset-shadow-alpha"],
		["text-shadow-theme-500", "--ri-text-shadow-alpha"],
		["text-shadow-[0_1px_red]/50", "--ri-text-shadow-alpha"],
		["drop-shadow-theme-500", "--ri-drop-shadow-alpha"],
		["drop-shadow-[0_1px_2px_red]/25", "--ri-drop-shadow-alpha"],
	])("%s writes %s, registered so a descendant cannot inherit it", (cls, slot) => {
		const result = compileClasses([cls], theme);
		expect(result.css).toContain(slot);
		expect(registrationOf(result, slot)).toEqual({
			name: slot,
			syntax: '"<percentage>"',
			initial: "100%",
		});
	});

	// Every other slot of the families. No initial value where the slot has
	// none: it stays guaranteed-invalid until a class writes it, so the value's
	// own `var(…, <fallback>)` still supplies the colour the class baked in.
	test.each([
		["shadow-md", "--ri-shadow", '"*"', "0 0 #0000"],
		["shadow-theme-500", "--ri-shadow-color", '"*"', undefined],
		["inset-shadow-[inset_0_1px_2px_red]", "--ri-inset-shadow", '"*"', "0 0 #0000"],
		["inset-shadow-theme-500", "--ri-inset-shadow-color", '"*"', undefined],
		["text-shadow-theme-500", "--ri-text-shadow-color", '"*"', undefined],
		["drop-shadow-theme-500", "--ri-drop-shadow-color", '"*"', undefined],
		["ring-2", "--ri-ring-shadow", '"*"', "0 0 #0000"],
		["ring-theme-500", "--ri-ring-color", '"*"', undefined],
		["inset-ring-2", "--ri-inset-ring-shadow", '"*"', "0 0 #0000"],
		["inset-ring-theme-500", "--ri-inset-ring-color", '"*"', undefined],
		["ring-offset-2", "--ri-ring-offset-shadow", '"*"', "0 0 #0000"],
		["ring-offset-2", "--ri-ring-offset-width", '"<length>"', "0px"],
		["ring-offset-theme-500", "--ri-ring-offset-color", '"*"', "#fff"],
		["ring-inset", "--ri-ring-inset", '"*"', undefined],
	])("%s writes %s, registered so a descendant cannot inherit it", (cls, slot, syntax, initial) => {
		const result = compileClasses([cls], theme);
		expect(result.css).toContain(`${slot}:`);
		expect(registrationOf(result, slot)).toEqual(
			initial === undefined ? { name: slot, syntax } : { name: slot, syntax, initial },
		);
	});
});

describe("the filter chains", () => {
	const theme = presetTheme();

	// `syntax: "*"` and no initial value, so a slot stays guaranteed-invalid
	// until a class writes it: every `var(--ri-…,)` in the chain contributes
	// nothing, and a reset written `--ri-blur: initial` (`blur-none`,
	// `drop-shadow-none`) means "contribute nothing" rather than "contribute the
	// initial value". Any member of a chain re-emits the whole chain, so one
	// class per side asks for every block.
	test.each([...FILTER_SLOTS, ...BACKDROP_FILTER_SLOTS])(
		"%s is registered, so a filter class cannot inherit one",
		(slot) => {
			const opener = BACKDROP_FILTER_SLOTS.includes(slot) ? "backdrop-blur-md" : "blur-md";
			const result = compileClasses([opener], theme);
			expect(result.rules[0].css).toContain(slot);
			expect(registrationOf(result, slot)).toEqual({ name: slot, syntax: '"*"' });
		},
	);

	it("keeps a parent's drop-shadow off a child that only blurs", () => {
		// `drop-shadow-md` writes the geometry slot and `blur-sm` composes the same
		// chain; the stylesheet the two share carries the registration that makes
		// the slot per-element, and the colour slot beside it, which is what kept
		// `drop-shadow-md/20` from tinting a child whose only class was a colour.
		const result = compileClasses(["drop-shadow-md", "blur-sm"], theme);
		expect(result.css).toContain("--ri-drop-shadow: drop-shadow(");
		expect(result.css).toContain("filter: var(--ri-blur,)");
		expect(registrationOf(result, "--ri-drop-shadow")).toEqual({
			name: "--ri-drop-shadow",
			syntax: '"*"',
		});
		expect(registrationOf(result, "--ri-drop-shadow-color")).toEqual({
			name: "--ri-drop-shadow-color",
			syntax: '"*"',
		});
	});
});

/**
 * The whole class surface — every enumerated class under the Tailwind preset,
 * sized, arbitrary, `(--var)`, `/alpha` and reset forms — and the slots it
 * writes that nothing registers. Each one listed needs "a slot two classes meet
 * on, or a design variable that should inherit?" answered before it is
 * registered: `--ri-rounded-scale` is the second kind (assembly sets it on
 * `:root` inside an `@supports` block and `rounded-scale-*` overrides it for a
 * subtree, docs/theming.md). No shadow, ring or filter slot is among them, and
 * one registered is one line deleted here.
 */
describe("the slots the class surface writes", () => {
	/** Each of `slots` left unregistered, for `why`. */
	const because = (why: string, ...slots: string[]): Allowed[] =>
		slots.map((where) => ({ where, why }));
	const UNREGISTERED: Allowed[] = [
		...because("animate-*'s timing", "--ri-anim-duration", "--ri-anim-easing", "--ri-anim-fill"),
		...because("border-spacing-x/y", "--ri-border-spacing-x", "--ri-border-spacing-y"),
		...because(
			"divide-*-reverse, space-*-reverse",
			"--ri-divide-x-reverse",
			"--ri-divide-y-reverse",
			"--ri-space-x-reverse",
			"--ri-space-y-reverse",
		),
		...because(
			"the gradient stops (their positions are registered)",
			"--ri-gradient-from",
			"--ri-gradient-position",
			"--ri-gradient-stops",
			"--ri-gradient-to",
			"--ri-gradient-via",
		),
		...because(
			"mask-image's stops, shapes and positions",
			"--ri-mask-bottom-from",
			"--ri-mask-bottom-to",
			"--ri-mask-conic-from",
			"--ri-mask-conic-position",
			"--ri-mask-conic-to",
			"--ri-mask-left-from",
			"--ri-mask-left-to",
			"--ri-mask-linear-from",
			"--ri-mask-linear-position",
			"--ri-mask-linear-to",
			"--ri-mask-radial-from",
			"--ri-mask-radial-position",
			"--ri-mask-radial-shape",
			"--ri-mask-radial-size",
			"--ri-mask-radial-to",
			"--ri-mask-right-from",
			"--ri-mask-right-to",
			"--ri-mask-top-from",
			"--ri-mask-top-to",
		),
		...because("the design variable", "--ri-rounded-scale"),
		...because(
			"scrollbar-color's parts, scroll-snap-type's strictness",
			"--ri-scrollbar-thumb",
			"--ri-scrollbar-track",
			"--ri-snap-strictness",
		),
	];

	it("are registered, but for the ones listed", () => {
		const theme = presetTheme();
		const compiled = compileClasses([...offered(theme).names], theme);
		const registered = new Set(compiled.registrations.map((registration) => registration.name));
		// Each slot, and the first class that writes it: "register it" is only
		// actionable with the class in hand. A listed slot that is registered now,
		// or written by nothing, is a line to delete.
		const writer = new Map<string, string>();
		for (const rule of compiled.rules) {
			for (const [, slot] of rule.css.matchAll(slots())) {
				if (!writer.has(slot)) writer.set(slot, rule.selector);
			}
		}
		// Not a vacuous pass: the reader finds the slots the families above
		// register, which the preset's sizes write.
		holdKnown(writer.keys(), [
			"--ri-shadow-color",
			"--ri-ring-offset-width",
			"--ri-drop-shadow-alpha",
		]);
		holdRule(
			[...writer]
				.filter(([slot]) => !registered.has(slot))
				.map(([slot, selector]) => ({ where: slot, text: selector })),
			{ allowed: UNREGISTERED },
			"register the slot (engine/support-blocks.ts), or list it here with why it inherits",
		);
	});
});

describe("a support row's registrations", () => {
	it("hold the stop position every gradient stop class writes, which the preset does not enumerate", () => {
		const { rules, registrations } = compileClasses(["from-10%", "via-50%", "to-90%"]);
		const written = new Set(
			rules.flatMap((rule) => [...rule.css.matchAll(slots("", ":"))].map(([, slot]) => slot)),
		);
		expect(written).toEqual(
			new Set([
				"--ri-gradient-from-position",
				"--ri-gradient-via-position",
				"--ri-gradient-to-position",
			]),
		);
		const registered = new Set(registrations.map(({ name }) => name));
		expect([...written].filter((slot) => !registered.has(slot))).toEqual([]);
	});

	it("make a row wanted wherever a rule's CSS names a slot it registers", () => {
		for (const block of SUPPORT_BLOCKS) {
			for (const { name } of block.registrations) {
				// Whatever class wrote it: `p` is a root no row is forced by.
				expect(block.wantedByRule(`a: var(${name});`), name).toBe(true);
			}
		}
	});

	it("are read off the user's CSS but for one row, the animation row, whose keyframes only a class brings", () => {
		expect(SUPPORT_BLOCKS.filter((block) => block.ignoresUserCSS)).toEqual([ANIMATION_ROW]);
	});

	it("reach the compile result, in table order, beside the rules they print", () => {
		const result = compileClasses(["from-red-500", "mask-t-from-50%", "shadow-md", "animate-in"]);
		const names = result.registrations.map((slot) => slot.name);
		expect(names).toContain("--ri-gradient-from-position");
		expect(names).toContain("--ri-mask-top-from-position");
		expect(names).toContain("--ri-enter-opacity");
		expect(new Set(names).size).toBe(names.length);
	});

	it("are carried once per result, whichever surface matched the row", () => {
		// A class and the user's own CSS both need the gradient scaffolding; the
		// result holds the row once and its blocks once.
		const gradientRow = SUPPORT_BLOCKS.find((block) =>
			block.registrations.some((slot) => slot.name === "--ri-gradient-from-position"),
		);
		const gradientBlocks = (result: CompilationResult) =>
			result.registrations.filter((slot) => slot.name === "--ri-gradient-from-position");
		const userCSS = ".x { background-image: linear-gradient(red, blue); }";
		const both = compileClasses(["bg-linear-to-r"], shippedDefaults(), { userCSS });
		expect(gradientBlocks(both)).toHaveLength(1);

		const scanned = compileClasses([], shippedDefaults(), {
			userCSS: `${userCSS}\n.y { background-image: radial-gradient(red, blue); }`,
		});
		expect(scanned.rules).toEqual([]);
		expect(scanned.registrations).toEqual(gradientRow?.registrations);
		expect(gradientBlocks(scanned)).toHaveLength(1);

		const none = compileClasses([]);
		expect(none.registrations).toEqual([]);
		expect(none.keyframes).toEqual([]);
	});

	it("are read off the user's CSS for its tokens, but for the rows only the compile loop emits", () => {
		const theme = themeOf("@text { lg: 1.25rem, 1.4; }");
		const result = compileClasses([], theme, {
			userCSS: ".x { font-size: var(--text-lg); animation: var(--ri-enter-opacity); }",
		});
		expect([...result.usedTextSizes]).toEqual(["lg"]);
		// User CSS naming the enter/exit variables never brings in their
		// keyframes; that row is the compile loop's alone.
		expect(result.keyframes).toEqual([]);
		expect(compileClasses(["animate-in"], theme).keyframes).toEqual([...ANIMATION_ROW.keyframes]);
	});
});

describe("what a rule's text reads for its support rows", () => {
	const FILTER_SLOT = "--ri-blur";

	it("is not its selector, which reads no custom property", () => {
		const said = compileClasses([`[&[data-x='${FILTER_SLOT}']]:flex`]);
		expect(said.rules).toHaveLength(1);
		expect(said.registrations).toEqual([]);
	});

	it("is its declarations and at-rule preludes", () => {
		const names = (cls: string) => compileClasses([cls]).registrations.map(({ name }) => name);
		expect(names("blur-[2px]")).toContain(FILTER_SLOT);
		expect(names("hover:blur-[2px]")).toContain(FILTER_SLOT);
		expect(names(`[${FILTER_SLOT}:1px]`)).toContain(FILTER_SLOT);
	});

	it.each(["animate-in", "animate-out", "hover:animate-in", "[animation:enter_1s]"])(
		"wants the keyframes for %s, which names them",
		(cls) => {
			expect(compileClasses([cls]).keyframes).toEqual([...ANIMATION_ROW.keyframes]);
		},
	);

	it("does not take another keyframes' name for the enter or exit animation", () => {
		expect(compileClasses(["[animation:entering_1s]"]).keyframes).toEqual([]);
	});
});

describe("the enter and exit animations", () => {
	/** The `@property` rules the animation row registers, as assembly prints them. */
	const ANIMATION_PROPERTIES = ANIMATION_SLOTS.map(propertyBlock);

	it("are one @keyframes each, reading the slots the utilities write", () => {
		expect(ANIMATION_ROW.keyframes.map((block) => block.split(" {")[0])).toEqual([
			"@keyframes enter",
			"@keyframes exit",
		]);
		for (const slot of ["--ri-enter-opacity", "--ri-enter-scale", "--ri-enter-translate-x"]) {
			expect(ANIMATION_ROW.keyframes[0]).toContain(`var(${slot},`);
		}
	});

	it("register every slot the keyframes read, and no other", () => {
		const read = new Set(
			ANIMATION_ROW.keyframes.flatMap((block) =>
				[...block.matchAll(slots(String.raw`var\(`))].map((match) => match[1]),
			),
		);
		const registered = new Set(
			ANIMATION_PROPERTIES.map((block) => slots("@property ").exec(block)?.[1]),
		);
		expect(registered).toEqual(read);
	});

	it.each([
		["--ri-enter-opacity", "<number>"],
		["--ri-enter-translate-x", "<length-percentage>"],
		["--ri-enter-rotate", "<angle>"],
	])("register %s as %s", (slot, syntax) => {
		expect(ANIMATION_PROPERTIES.find((block) => block.includes(`@property ${slot} `))).toContain(
			`syntax: "${syntax}"`,
		);
	});
});

describe("the scale axes", () => {
	it("take the percentages the scale utilities write", () => {
		// `scale-95` writes `--ri-scale-x: 95%`. Registered as `<number>` alone, a
		// browser reads that as invalid and falls back to the initial `1`, so the
		// element does not scale at all.
		const result = compileClasses(["scale-95", "-scale-x-100", "scale-z-50"]);
		for (const axis of ["x", "y", "z"]) {
			// The registration holds the syntax string as `@property` prints it, quoted.
			expect(registrationOf(result, `--ri-scale-${axis}`)?.syntax, axis).toBe(
				'"<number> | <percentage>"',
			);
		}
	});
});

/**
 * A chain's slot unregistered inherits: on `<div class="rotate-x-12"><div
 * class="skew-x-6">` the child's `transform` reads the parent's `--ri-rotate-x`
 * and rotates too. Every chain registers the slots it reads.
 */
describe("a composed property's slots", () => {
	it.each([
		[
			"rotate-x-12",
			["--ri-rotate-x", "--ri-rotate-y", "--ri-rotate-z", "--ri-skew-x", "--ri-skew-y"],
		],
		[
			"ordinal",
			[
				"--ri-ordinal",
				"--ri-slashed-zero",
				"--ri-numeric-figure",
				"--ri-numeric-spacing",
				"--ri-numeric-fraction",
			],
		],
	])("are registered by %s", (cls, slots) => {
		const registered = compileClasses([cls]).registrations.map((slot) => slot.name);
		expect(registered).toEqual(expect.arrayContaining(slots));
	});
});

test("each support row is one family's, once, in a place of the emission order", () => {
	// The families own their rows (`Family.support`) and the engine only orders
	// them, so a row no family registers, or two families register, is caught here.
	const ids = FAMILIES.flatMap(({ support = [] }) => support.map(({ id }) => id));
	expect([...ids].sort()).toEqual([...SUPPORT_ORDER].sort());
});
