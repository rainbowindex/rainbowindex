/**
 * One directive body read on its own, from its text — for the tests that
 * exercise a body grammar without a stylesheet around it. Each reader returns
 * what the body reported beside what it read, so a test asserts the codes it
 * expects rather than collecting them into a list of its own.
 *
 * The resolver reads a body through its registry row: `readDirectiveBody`
 * strips and scans it once by the row's grammar, lifts its utility blocks and
 * takes its removals out, and the row's reader gets the rest. These wrappers
 * read a body through that same function and the same row, so a test reads a
 * body exactly as the resolver does, minus the merge — which is why they live
 * beside the tests rather than in `src/`, where nothing reads a body in
 * isolation.
 *
 * Beside the readers are the forms the `@font` and `@color` suites share: one
 * slot in the nested form ({@link nestedSlot}), one colour of a body
 * ({@link colorOf}), and the two texts a colour value reads into, a name's
 * variable ({@link stop}) and an `/alpha` mix ({@link mixed}).
 */

import { readDirectiveText } from "../../src/css/comments.js";
import { readAnimateBody } from "../../src/directives/animate.js";
import { readColorBody } from "../../src/directives/color.js";
import { finishColors, finishedColors } from "../../src/directives/color-entry-value.js";
import { keyValueEntries } from "../../src/directives/entries/policy.js";
import { readFontBody } from "../../src/directives/font.js";
import {
	type DirectiveSpec,
	isEntriesBody,
	type Removal,
} from "../../src/directives/foundation.js";
import type { DirectiveType } from "../../src/directives/names.js";
import { DIRECTIVES } from "../../src/directives/registry.js";
import type { BodyReport } from "../../src/directives/report.js";
import { readDirectiveBody } from "../../src/directives/body.js";
import { collect } from "../../src/report.js";
import type { ColorDefinition } from "../../src/theme/colors.js";
import type { AnimationDefinition } from "../../src/theme/resolved-theme.js";
import { type Heard, heard } from "./diagnostics.js";
import { type SlotView, view } from "./fonts.js";

/**
 * A body's entries and the names it removes, read as the resolver reads the
 * directive's, and the list what it reports goes into.
 */
function readBody(type: DirectiveType, body: string) {
	const row: DirectiveSpec = DIRECTIVES[type];
	if (!isEntriesBody(row.body)) throw new Error(`@${type}'s body is not entries.`);
	const said = collect();
	const report: BodyReport = { directive: type, keys: row.keys, report: said.report };
	return { report, said, ...readDirectiveBody(row.body, readDirectiveText(body, 0), report) };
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
	const { report, said, entries, removals } = readBody("animate", body);
	const animations = readAnimateBody(entries, report);
	return { animations, removals, ...heard(said) };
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
	const { report, said, entries, removals } = readBody("color", body);
	const palette = { colors: readColorBody(entries, report) };
	finishColors(palette, () => {});
	return { colors: finishedColors(palette.colors), removals, ...heard(said) };
}

/** The colour one `@color` entry reads as, and what reading its body reported. */
export function colorOf(body: string, name: string) {
	const { colors, codes } = parseColorBody(body);
	return { color: colors[name], codes };
}

/** A colour a value names by its stop or its name, as a value reads it: the colour's variable. */
export const stop = (name: string) => `var(--color-${name})`;

/** `color` at `percent` opacity, as a value reads an `/alpha` after it. */
export const mixed = (color: string, percent: number) =>
	`color-mix(in oklab, ${color} ${percent}%, transparent)`;

/**
 * One `@font` body: its slots, and what it reported. A `name: initial` at the
 * top of the body is reported and dropped here as the resolver reports and
 * drops it — a slot is not removed, only redefined — so the reader sees what
 * the resolver hands it.
 */
export function readFontSlots(body: string): { slots: SlotView[] } & Heard {
	const { report, said, entries } = readBody("font", body);
	const slots = readFontBody(entries, report).map(view);
	return { slots, ...heard(said) };
}

/**
 * One `sans` slot in the nested form, and what reading it reported. `family`
 * is the slot's family, and may end in `from google`; `body` is the rest of
 * its declarations.
 */
export function nestedSlot(family: string, body = "") {
	const {
		slots: [slot],
		warnings,
		codes,
	} = readFontSlots(`sans { family: ${family}; ${body} }`);
	return { slot, warnings, codes };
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
	const { report, said, entries, removals } = readBody(directive, body);
	const read = keyValueEntries(entries, report).map(({ key, value }): [string, string] => [
		key,
		value,
	]);
	return { entries: read, removals, ...heard(said) };
}
