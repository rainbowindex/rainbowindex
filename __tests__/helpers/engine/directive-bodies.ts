/**
 * One directive body read on its own, from its text — for the tests that
 * exercise a body grammar without a stylesheet around it. Each reader returns
 * what the body reported beside what it read, so a test asserts the codes it
 * expects rather than collecting them into a list of its own.
 *
 * A body is read as the resolver reads one: `readDirective` settles the
 * directive against its registry row and reads its body by the row's grammar —
 * scanned once, its utility blocks lifted, its removals taken out — and the
 * row's reader gets the rest. What is left out is the merge into a theme.
 *
 * Beside the readers are the forms the `@font` and `@color` suites share: one
 * slot in the nested form ({@link nestedSlot}), and one colour of a body
 * ({@link colorOf}).
 */

import { readAnimateBody } from "../../../src/directives/animate.js";
import { readColorBody } from "../../../src/directives/color.js";
import { finishColors, finishedColors } from "../../../src/directives/color-entry-value.js";
import { keyValueEntries } from "../../../src/directives/entries/policy.js";
import { readFontBody } from "../../../src/directives/font.js";
import type { Removal } from "../../../src/directives/foundation.js";
import type { DirectiveType } from "../../../src/directives/names.js";
import { type DirectiveReading, readDirective } from "../../../src/directives/reading.js";
import type { FontSlot } from "../../../src/fonts/model.js";
import type { ColorDefinition } from "../../../src/theme/color/colors.js";
import type { AnimationDefinition } from "../../../src/theme/resolved-theme.js";
import { type Heard, type Hearing, hearing, type Said } from "../kit/diagnostics.js";
import { type SlotArm, slotOf } from "./fonts.js";

/** What reading a body gave: what its row's reader made of the entries, and the names it removes. */
interface ReadBody<T> {
	readonly read: T;
	readonly removals: readonly Removal[];
}

/**
 * `body` read as the resolver reads `@type { body }`, handed to `read` as the
 * row's reader takes it, with what both reported.
 */
function readBody<T>(
	type: DirectiveType,
	body: string,
	read: (reading: DirectiveReading) => T,
): Hearing<ReadBody<T>> {
	return hearing((report) => {
		const reading = readDirective({ type, body }, report);
		if (reading === null || reading.spec.body.kind !== "entries") {
			throw new Error(`@${type}'s body is not entries.`);
		}
		return { read: read(reading), removals: reading.removals };
	});
}

/**
 * One `@animate` body: the animations it defines, the names it removes and
 * what it reported. Removals are only recognized at the top level of the body
 * — never inside keyframe blocks, where `!important` must survive — which the
 * scan guarantees by capturing blocks opaquely.
 */
export function parseAnimateBody(
	body: string,
): { animations: Record<string, AnimationDefinition>; removals: readonly Removal[] } & Heard {
	const { value, warnings, codes } = readBody("animate", body, ({ entries, report }) =>
		readAnimateBody(entries, report),
	);
	return { animations: value.read, removals: value.removals, warnings, codes };
}

/**
 * One `@color` body: the colours it defines, the names it removes and what it
 * reported. The colours are finished against the body's own palette, as the
 * resolver finishes them against the theme's (`finishColors`), so a name a
 * value holds reads as the theme writes it; what the finish reports about the
 * palette as a whole is the theme's to say, and is left out.
 */
export function parseColorBody(
	body: string,
): { colors: Record<string, ColorDefinition>; removals: readonly Removal[] } & Heard {
	const { value, warnings, codes } = readBody("color", body, ({ entries, report }) => {
		const palette = { colors: readColorBody(entries, report) };
		finishColors(palette, () => {});
		return finishedColors(palette.colors);
	});
	return { colors: value.read, removals: value.removals, warnings, codes };
}

/** The colour one `@color` entry reads as, and what reading its body reported. */
export function colorOf(body: string, name: string) {
	const { colors, codes } = parseColorBody(body);
	return { color: colors[name], codes };
}

/**
 * One `@font` body: its slots, each the arm the parser built — read one with
 * `slotOf(slot, kind)` (fonts.ts), which fails on the kind, named — and what
 * it reported. A `name: initial` at the top of the body is reported and
 * dropped here as the resolver reports and drops it — a slot is not removed,
 * only redefined — so the reader sees what the resolver hands it.
 */
export function parseFontBody(body: string): { readonly slots: FontSlot[] } & Said {
	const { value, ...said } = readBody("font", body, ({ entries, report }) =>
		readFontBody(entries, report),
	);
	return { slots: value.read, ...said };
}

/**
 * One `sans` slot in the nested form, read as the `kind` arm — failing on the
 * kind, named, when it is another — and what reading it reported. `family` is
 * the slot's family, and may end in `from google`; `body` is the rest of its
 * declarations.
 *
 *     const { slot } = nestedSlot("Inter from google", "weight: 100 900;", "google");
 *     expect(slot.face.weight?.text).toBe("100 900");
 */
export function nestedSlot<K extends FontSlot["kind"]>(
	family: string,
	body: string,
	kind: K,
): { slot: SlotArm<K> } & Heard {
	const {
		slots: [slot],
		warnings,
		codes,
	} = parseFontBody(`sans { family: ${family}; ${body} }`);
	return { slot: slotOf(slot, kind), warnings, codes };
}

/**
 * One flat body of `directive` read on its own, split the way the resolver
 * splits it: the `key: value` entries, the names a `name: initial` removes,
 * and what reading it reported.
 */
export function readKeyValues(
	body: string,
	directive: DirectiveType = "color",
): { entries: Array<[string, string]>; removals: readonly Removal[] } & Heard {
	const { value, warnings, codes } = readBody(directive, body, ({ entries, report }) =>
		keyValueEntries(entries, report).map(({ key, value }): [string, string] => [key, value]),
	);
	return { entries: value.read, removals: value.removals, warnings, codes };
}
