/**
 * @font body grammar — slot declarations.
 *
 * A slot is a nested rule, `sans { family: …; from: google; … }`, or, when it
 * has no options, a declaration, `mono: ui-monospace, monospace;`. The family
 * is `system` or a font stack (`"Inter", ui-sans-serif`), and `from google`
 * loads it from Google — read by font-family.ts, with the trust boundary every
 * emitted value passes. The slot's body — its options, its face defaults and
 * its faces — is font-slot-body.ts's, and font-slot-build.ts builds the slot. This
 * module reads the directive's body: which entries are slots, in which of the two forms,
 * and what each slot's declarations are.
 *
 * Every entry is read once, straight into the slot it describes: a nested
 * slot's declarations are its body's entries, and nothing is written back out
 * as text to be read again. The spellings from before 0.5 — `from "<path>"`,
 * `from system`, `@face { … }`, `italic:`, `fallback:`, `unicodeRange:`,
 * `subset:` and the five-key metrics cluster — were deprecated in 0.4.1 and
 * are gone: each now reads as what it is, an entry the grammar does not know
 * (RI-1217), and docs/fonts.md names the replacement.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { FontSlot } from "../fonts/model.js";
import { type NestedEntrySpec, readNestedEntry } from "./entries/block.js";
import { asDeclaration, flatPolicy, namedEntries } from "./entries/policy.js";
import type { BlockEntry, BodyEntry } from "./entries/scan.js";
import { readPreamble } from "./font-family.js";
import { EMPTY_SLOT_BODY, nestedFontEntries, optionBlock, readSlotBody } from "./font-slot-body.js";
import { buildSlot } from "./font-slot-build.js";
import type { BodyCap } from "./foundation.js";
import type { BodyReport } from "./report.js";

/**
 * The most slots a `@font` body holds, to bound the fetches its slots make:
 * the row's `cap`, applied before the body is read.
 */
const MAX_FONT_SLOTS = 20;

/** The `@font` row's cap ({@link MAX_FONT_SLOTS}). */
export const FONT_CAP: BodyCap = {
	entries: MAX_FONT_SLOTS,
	refused: () =>
		diagnostic(
			"RI-1216",
			`@font block exceeds ${MAX_FONT_SLOTS} slot definitions, so the remaining slots were skipped. Remove unused slots, or move rarely used ones to another stylesheet.`,
		),
};

/**
 * A slot redefined across `@font` directives is defined once, so it does not
 * emit two `--font-<slot>` variables and fetch both payloads.
 */
export function fontSlotRedefined(slot: string): Diagnostic {
	return diagnostic(
		"RI-1215",
		`@font slot "${slot}" is defined more than once. The last definition wins. Remove the earlier definition.`,
	);
}

/**
 * The slots a `@font` slot's block reserves: its family, which it cannot do
 * without (RI-1221), and where it loads from. One written with a `{ … }` block
 * after it keeps its value, and the block is said of; one whose block never
 * closes is read as it stands.
 */
function slotSpec(slot: string): NestedEntrySpec<"family" | "from"> {
	return {
		slots: { family: ["family"], from: ["from"] },
		malformed: {
			blocked: (entry) => ({ say: optionBlock(slot, entry.key), read: asDeclaration(entry) }),
		},
		required: {
			slot: "family",
			missing: () =>
				diagnostic(
					"RI-1221",
					`@font slot "${slot}" has a block but no \`family:\` declaration, so it names no font. Write \`${slot} { family: "<Family>", <fallback>; }\`, or \`family: system;\` for the system stack.`,
				),
		},
	};
}

/**
 * Read the canonical `@font` slot, `sans { family: …; from: google; … }`: its
 * `family` and `from` declarations are the slot's family and where it loads
 * from, and every other declaration is its body, read as every block nested
 * in `@font` is ({@link nestedFontEntries}) once its family is.
 */
function readNestedSlot(slot: string, block: BlockEntry, report: BodyReport): FontSlot | null {
	const read = readNestedEntry(nestedFontEntries(block, slot, report), slotSpec(slot), report);
	if (read === null) return null;
	// The body is read even for slots that ignore it (system, unsafe family) so
	// its diagnostics — unknown keys, metrics problems — fire.
	const pre = readPreamble(read.required, read.slots.from, slot, report);
	return buildSlot(slot, pre, readSlotBody(read.rest, slot, report), report);
}

/**
 * Read a `@font` body's entries into its slots. The registry row's reader.
 *
 * ```
 * sans { family: "Inter", ui-sans-serif; from: google; weight: 300 700; }
 * mono: ui-monospace, monospace;
 * ```
 *
 * A slot's name names a class, `font-<slot>`. The slot body's keys are the
 * slot's options — `weight`, `face`, the descriptors inside one — not names it
 * gives tokens, so they are read under a report that says so.
 */
export function readFontBody(entries: Iterable<BodyEntry>, report: BodyReport): FontSlot[] {
	const configs: FontSlot[] = [];

	// The canonical slot is a block. Keys and block names arrive unescaped from
	// the scanner, so `\32 xl { … }` and `2xl: …` name the same slot. The name
	// becomes `--font-<slot>` and the class `font-<slot>`, so it is held to the
	// name rules every other scale's keys are.
	for (const { entry, name: slot, about } of namedEntries(entries, flatPolicy(report), report)) {
		const slotAbout: BodyReport = { ...about, keys: "options" };
		if (entry.kind === "block") {
			const read = readNestedSlot(slot, entry, slotAbout);
			if (read !== null) configs.push(read);
		} else {
			const pre = readPreamble(entry.value, undefined, slot, about);
			configs.push(buildSlot(slot, pre, EMPTY_SLOT_BODY, slotAbout));
		}
	}

	return configs;
}
