/**
 * The shapes a directive's row is built in, for the registry and for a row
 * module that states its own part of one (`@color dark`): a body of options, a
 * scale merged into a theme record, a list appended to, a body read raw, and
 * the merge and the appending each does.
 *
 * Imports no row module and not the registry, so a row module can use these.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import { FLAT_ENTRIES } from "./entries/scan.js";
import type {
	BodyRefused,
	BodySpec,
	DirectiveSpec,
	Finish,
	NamedRecord,
	PreludeSpec,
	Resolve,
	ResolveContext,
	ThemeDraft,
} from "./foundation.js";
import type { DirectiveType } from "./names.js";
import type { ScaleRow } from "./scales.js";

/** A prelude that is the directive's own, which its `resolve` reads. */
export const READS_PRELUDE: PreludeSpec = { otherwise: "read" };

/** No prelude: one that is written is reported (RI-1034), and the body applies. */
export const NO_PRELUDE: PreludeSpec = { otherwise: "refuse" };

/** The body of options: entries a line break ends, no removals, no blocks. */
export const OPTIONS_BODY: BodySpec = {
	grammar: FLAT_ENTRIES,
	removals: false,
	utilityBlocks: null,
};

// ---------------------------------------------------------------------------
// The merge
// ---------------------------------------------------------------------------

/** A copy of a theme record that the merge writes before the theme takes it. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The `resolve` of a row whose names merge into the theme record `field`:
 * `read` gives the overrides the body declares, the resolver's removals come
 * off the record first — a removal of a name the record does not hold is
 * reported (RI-1103) — and the names declared are the overrides' keys.
 */
export function merges<F extends NamedRecord>(
	field: F,
	read: (context: ResolveContext) => ThemeDraft[F],
): Resolve {
	return (context) => {
		const overrides = read(context);
		const { theme, removals, report } = context;
		const merged: Mutable<ThemeDraft[F]> = { ...theme[field] };
		for (const { key, written } of removals) {
			if (!Object.hasOwn(merged, key)) report.report(missingRemoval(written, report.directive));
			delete merged[key];
		}
		theme[field] = Object.assign(merged, overrides);
		return Object.keys(overrides);
	};
}

function missingRemoval(key: string, directive: string) {
	return diagnostic(
		"RI-1103",
		`Invalid removal of "${key}" in @${directive}. It doesn't exist, so there's nothing to remove.`,
	);
}

// ---------------------------------------------------------------------------
// The row shapes
// ---------------------------------------------------------------------------

/** What a row adds to its shape: its prelude, and what runs once every directive has merged. */
interface RowOwn {
	readonly prelude?: PreludeSpec;
	readonly finish?: Finish;
}

/**
 * A scale's row, from its typed row: a flat body of names, merged. A scale of
 * tokens feeds exactly one class family, so it takes utility blocks in it and
 * its names make classes there; a scale of variants does neither.
 */
export function scale<F extends NamedRecord>(
	row: ScaleRow<F>,
	{ prelude = NO_PRELUDE, finish }: RowOwn = {},
): DirectiveSpec {
	const family =
		row.keys === "tokens"
			? {
					utilityBlocks: { prefix: row.family, claims: null },
					classes: { field: row.field, prefix: row.family },
				}
			: { utilityBlocks: null, classes: null };
	return {
		body: { grammar: FLAT_ENTRIES, removals: true, utilityBlocks: family.utilityBlocks },
		keys: row.keys,
		prelude,
		classes: family.classes,
		resolve: merges(row.field, row.read),
		finish,
	};
}

/** A directive whose body is a set of options. */
export const options = (
	resolve: Resolve,
	{ prelude = READS_PRELUDE, finish }: RowOwn = {},
): DirectiveSpec => ({
	body: OPTIONS_BODY,
	keys: "options",
	prelude,
	classes: null,
	resolve,
	finish,
});

/**
 * A directive whose body is not entries: the resolver scans nothing, and the
 * prelude is the row's. The body is the row's to read as text (`"raw"`), or
 * refused, for one whose prelude is the whole of it.
 */
export const raw = (resolve: Resolve, body: "raw" | BodyRefused = "raw"): DirectiveSpec => ({
	body,
	keys: "options",
	prelude: READS_PRELUDE,
	classes: null,
	resolve,
});

/**
 * A list where a name is defined once, the last one winning: `items` with each
 * earlier definition dropped, and `dropped` told the name of each.
 */
function lastDefinitionWins<T>(
	items: readonly T[],
	keyOf: (item: T) => string,
	dropped: (key: string) => void,
): readonly T[] {
	const last = new Map(items.map((item, index) => [keyOf(item), index]));
	return items.filter((item, index) => {
		const kept = last.get(keyOf(item)) === index;
		if (!kept) dropped(keyOf(item));
		return kept;
	});
}

/** A body of options read onto the theme, naming nothing. */
export const settles =
	(read: (context: ResolveContext) => void): Resolve =>
	(context) => {
		read(context);
		return [];
	};

// ---------------------------------------------------------------------------
// The lists
// ---------------------------------------------------------------------------

/**
 * A theme list a directive appends to: how it is read off the theme and
 * written back whole, and what names each item.
 */
export interface ThemeList<T> {
	readonly get: (theme: ThemeDraft) => readonly T[];
	readonly set: (theme: ThemeDraft, items: readonly T[]) => void;
	readonly nameOf: (item: T) => string;
}

/**
 * The `resolve` of a row whose items append to a theme list: `read` gives the
 * body's items, and the names declared are theirs. The list twin of
 * {@link merges}.
 */
export function appends<T>(
	list: ThemeList<T>,
	read: (context: ResolveContext) => readonly T[],
): Resolve {
	return (context) => {
		const items = read(context);
		list.set(context.theme, [...list.get(context.theme), ...items]);
		return items.map(list.nameOf);
	};
}

/**
 * The `finish` of a list where a name is defined once: one defined again — in a
 * later block, or a later file — keeps its last definition, and `redefined` is
 * said of each earlier one, about the entry that declared the name last.
 */
export function definedOnce<T>(
	type: DirectiveType,
	list: ThemeList<T>,
	redefined: (name: string) => Diagnostic,
): Finish {
	return (theme, about) => {
		list.set(
			theme,
			lastDefinitionWins(list.get(theme), list.nameOf, (name) =>
				about(type, name, redefined(name)),
			),
		);
	};
}
