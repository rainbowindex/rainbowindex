// @ts-check

/**
 * Regenerates `src/cascade/slot-readers.generated.ts`: every slot variable a
 * built-in class writes (`--ri-blur`, `--ri-space-x-reverse`), and the
 * properties whose values read it, through any slot between them.
 *
 * A slot sorts with what reads it: `blur-sm` writes `--ri-blur` and `filter`
 * reads it, so the slot takes the filter's group in the cascade
 * (cascade/property-groups.ts). The cascade cannot import the families that
 * spell their slots, so it reads this, which the families decide by what they
 * emit: a slot added to a family has its group once this runs, and
 * `__tests__/core/generated.test.ts` fails until it has.
 *
 * The surface read is the claim tables' (lib/claims.mjs): every class the probe
 * theme enumerates and every root's probes, each also at an alpha, signed and
 * unsigned.
 */

import { DISCARD } from "../src/report.js";
import { enumerateClassNames } from "../src/utilities/enumerate.js";
import { PREFIX_DISPATCH, resolveUtility } from "../src/utilities/index.js";
import { parseUtility } from "../src/utilities/parser.js";
import { probeTheme, rootProbes } from "./lib/claims.mjs";
import { command, moduleDoc } from "./lib/generated.mjs";
import { compareCodeUnits } from "./lib/text.mjs";

/** @typedef {import("../src/utilities/result.js").CSSDeclaration} CSSDeclaration */
/** @typedef {import("../src/utilities/result.js").UtilityNestedBlock} UtilityNestedBlock */

/** A `var()` and the custom property it reads. */
const VAR_RE = /var\(\s*(--[\w-]+)/g;

/**
 * Every slot the surface writes, and the properties that read it, sorted: a
 * slot read by another slot is read by what reads that one. A slot no class
 * reads — one a keyframe reads — has no readers.
 *
 * @returns {Map<string, string[]>}
 */
function deriveSlotReaders() {
	const theme = probeTheme();
	const names = new Set(
		enumerateClassNames(theme)
			.classes.filter((entry) => entry.kind !== "custom")
			.map((entry) => entry.name),
	);
	for (const root of PREFIX_DISPATCH.keys()) for (const name of rootProbes(root)) names.add(name);
	// Each at an alpha too: a shadow size's `/20` writes its family's alpha slot,
	// which only the colour that multiplies by it reads (`shadow-md/20`).
	for (const name of [...names]) names.add(`${name}/50`);

	/** @type {Set<string>} */
	const written = new Set();
	/** @type {Map<string, Set<string>>} */
	const readBy = new Map();
	/**
	 * @param {readonly CSSDeclaration[]} declarations
	 * @param {readonly UtilityNestedBlock[]} nested
	 */
	const visit = (declarations, nested) => {
		for (const { property, value } of declarations) {
			if (property.startsWith("--ri-")) written.add(property);
			for (const [, slot] of value.matchAll(VAR_RE)) {
				const readers = readBy.get(slot) ?? new Set();
				readers.add(property);
				readBy.set(slot, readers);
			}
		}
		for (const block of nested) visit(block.declarations, block.nested);
	};
	for (const name of names) {
		for (const signed of [name, `-${name}`]) {
			const result = resolveUtility(parseUtility(signed), theme, DISCARD);
			if (result) visit(result.declarations, result.nested);
		}
	}

	/**
	 * @param {string} slot
	 * @param {Set<string>} seen
	 * @returns {string[]}
	 */
	const properties = (slot, seen) => {
		if (seen.has(slot)) return [];
		seen.add(slot);
		return [...(readBy.get(slot) ?? [])].flatMap((reader) =>
			reader.startsWith("--") ? properties(reader, seen) : [reader],
		);
	};
	return new Map(
		[...written]
			.sort(compareCodeUnits)
			.map((slot) => [slot, [...new Set(properties(slot, new Set()))].sort(compareCodeUnits)]),
	);
}

/**
 * The module.
 *
 * @param {Map<string, string[]>} readers
 * @returns {string}
 */
function renderModule(readers) {
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"Every slot variable a built-in class writes, and the properties whose",
				"values read it: what cascade/property-groups.ts gives a slot its group by.",
			],
			why: "a slot and its readers are what the families emit, and this follows.",
		}),
		"",
		"export const SLOT_READERS: Readonly<Record<string, readonly string[]>> = {",
		...[...readers].map(
			([slot, properties]) =>
				`\t${JSON.stringify(slot)}: [${properties.map((property) => JSON.stringify(property)).join(", ")}],`,
		),
		"};",
		"",
	].join("\n");
}

/**
 * The module, as path → source.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	return new Map([["src/cascade/slot-readers.generated.ts", renderModule(deriveSlotReaders())]]);
}

await command(import.meta.url, generate);
