/**
 * The property groups a rule's cascade key reads (cascade/property-groups.ts):
 * every property a built-in class emits has one — its `-physical-` spelling
 * included — a shorthand's comes before each longhand it resets, and the
 * families follow one another in Tailwind's order. A physical property's group
 * is its logical equivalent's by construction: the table derives it from the
 * vocabulary's `LOGICAL_TO_PHYSICAL`, so no pair is sampled here.
 */

import { describe, expect, it } from "vitest";
import { GROUPED_PROPERTIES, PROPERTY_GROUPS } from "../../src/cascade/property-groups.js";
import { SLOT_READERS } from "../../src/cascade/slot-readers.generated.js";
import { enumerateClassNames } from "../../src/utilities/enumerate.js";
import type { CSSDeclaration, UtilityNestedBlock } from "../../src/utilities/result.js";
import { FAMILY_PROBE_VALUES } from "../../src/utilities/custom-probes.js";
import { SHORTHANDS } from "../../src/vocabulary/properties.js";
import { cascadeKeyOf } from "../helpers/cascade.js";
import { expectAscending } from "../helpers/order.js";
import { declsOf, resolveClass } from "../helpers/resolve.js";
import { rootClasses } from "../helpers/roots.js";
import { presetTheme } from "../helpers/shipped-styles.js";

/**
 * Every property a built-in class emits, with a class that emits it: the
 * enumerated class surface under the Tailwind preset, and every root under the
 * engine's family probes and an arbitrary value of each shape a family reads,
 * signed where the root negates, and every root's `-physical-` spelling under
 * the probes: the infix writes properties no logical class does.
 */
function emittedProperties(): Map<string, string> {
	const theme = presetTheme(
		"@fluid { min: 20rem; max: 80rem; }\n@fluid card { min: 20rem; max: 60rem; }",
	);
	const enumerated = enumerateClassNames(theme)
		.classes.filter((c) => c.kind !== "custom")
		.map((c) => c.name);
	const shapes = ["[3px]", "[50%]", "[1.5]", "[45deg]", "[red]", "(--x)", "[url(/a.png)]"];
	const values = [
		...FAMILY_PROBE_VALUES,
		...shapes,
		"[0_1px_2px_red]",
		"[to_bottom]",
		...FAMILY_PROBE_VALUES.map((value) => `physical-${value}`),
	];
	const names = new Set([
		...enumerated.flatMap((name) => [name, `-${name}`]),
		...rootClasses(values, { signed: true }),
	]);
	const emitted = new Map<string, string>();
	const visit = (
		name: string,
		declarations: readonly CSSDeclaration[],
		nested: readonly UtilityNestedBlock[] = [],
	) => {
		for (const { property } of declarations)
			if (!emitted.has(property)) emitted.set(property, name);
		for (const block of nested) visit(name, block.declarations, block.nested);
	};
	for (const name of names) {
		const { result } = resolveClass(name, theme);
		if (result !== null) visit(name, result.declarations, result.nested);
	}
	return emitted;
}

describe("PROPERTY_GROUPS", () => {
	it("names every property a built-in utility emits", () => {
		// A property it leaves out sorts with the ones nothing names, after every
		// built-in group: `box-border` after `w-4`, `origin-center` after
		// `scale-50`, wherever its family is. Nothing else notices — the class
		// still compiles — so the whole surface is read here.
		const emitted = emittedProperties();
		expect(emitted.size).toBeGreaterThan(300);
		const missing = [...emitted].filter(([property]) => !(property in PROPERTY_GROUPS));
		expect(missing.map(([property, name]) => `${property} (${name})`)).toEqual([]);
	});

	it("writes each property in one group", () => {
		// A property written twice would take the later group silently.
		const written = GROUPED_PROPERTIES.flat();
		expect(written.filter((property, i) => written.indexOf(property) !== i)).toEqual([]);
	});

	it("puts `all` before every other property", () => {
		const later = Object.entries(PROPERTY_GROUPS).filter(
			([property, group]) => property !== "all" && group <= PROPERTY_GROUPS["all"],
		);
		expect(later).toEqual([]);
	});

	it("puts every shorthand before each longhand it sets", () => {
		// SHORTHANDS is the vocabulary's model of which property resets which,
		// and ri()'s claims follow it: `border-zinc-200 border-y-zinc-800` keeps
		// both because the second refines the first. The stylesheet has to agree,
		// so every pair it lists must be ordered here — a tie hands the outcome to
		// the class names' alphabetical order. The direct pairs are enough: the
		// order is transitive, so a shorthand also comes before every longhand of
		// its longhands.
		const violations: string[] = [];
		for (const [shorthand, longhands] of Object.entries(SHORTHANDS)) {
			for (const longhand of longhands) {
				const s = PROPERTY_GROUPS[shorthand];
				const l = PROPERTY_GROUPS[longhand];
				if (s === undefined || l === undefined || s >= l) {
					violations.push(`${shorthand}(${s}) -> ${longhand}(${l})`);
				}
			}
		}
		expect(violations).toEqual([]);
	});

	it("sorts a physical class in the group of its logical one", () => {
		// The physical scroll properties once had no group: written only by the
		// `-physical-` infix, they sorted with the properties nothing names,
		// after every built-in.
		const physical = Object.keys(declsOf("scroll-ml-physical-4") ?? {});
		expect(physical).toEqual(["scroll-margin-left"]);
		expect(cascadeKeyOf(physical).group).toBe(PROPERTY_GROUPS["scroll-margin-inline-start"]);
		expect(cascadeKeyOf(physical)).toEqual(cascadeKeyOf(["scroll-margin-inline-start"]));
	});

	it("orders the families as Tailwind does", () => {
		expectAscending(
			[
				"position",
				"display", // layout after position
				"width", // sizing after layout
				"background-color",
				"padding", // background before padding
				"font-size", // typography after padding
				"-webkit-font-smoothing",
				"list-style-type", // a list's marker apart from the font
				"opacity",
				"transition", // transitions after effects
				"border-spacing",
				"isolation", // compositing apart from table layout
			],
			(a, b) => PROPERTY_GROUPS[a] - PROPERTY_GROUPS[b],
		);
	});

	it("gives a slot the lowest group of what reads it, but where the table says why not", () => {
		// A slot sorts with the properties that read it (slot-readers.generated.ts),
		// so adding one to a family places it. The table writes a slot only to sort
		// it apart from its readers, and each such slot is one of these.
		const apart = (slot: string) =>
			["--ri-gradient-stops", "--ri-gradient-via", "--ri-gradient-via-position"].includes(slot) || // via-* after from-*/to-*, so its three-stop list wins
			slot.startsWith("--ri-mask-") || // the stop slots cascade before the image
			slot.startsWith("--ri-translate-"); // `translate-none` and `translate-3d` sort after an axis
		const placed = Object.entries(SLOT_READERS).filter(([, readers]) => readers.length > 0);
		const differs = placed
			.filter(([slot, readers]) => {
				const groups = readers.flatMap((reader) => PROPERTY_GROUPS[reader] ?? []);
				return PROPERTY_GROUPS[slot] !== Math.min(...groups);
			})
			.map(([slot]) => slot);
		expect(differs.filter((slot) => !apart(slot))).toEqual([]);
		// And it writes no slot its readers already place.
		const written = GROUPED_PROPERTIES.flat().filter((property) => property.startsWith("--ri-"));
		const read = new Set(placed.map(([slot]) => slot));
		expect(written.filter((slot) => read.has(slot) && !differs.includes(slot))).toEqual([]);
	});
});
