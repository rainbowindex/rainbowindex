/**
 * The shapes a directive's row is built in, and the builders that write the
 * theme for it: a body of options, a scale merged into a theme record, a list
 * appended to, a body read raw, and a field settled whole. A row's reader reads
 * and returns; these write what it returns.
 *
 * Imports no row module and not the registry, so a row module can use these.
 */

import { type Diagnostic, diagnostic } from "../diagnostics.js";
import type { FontSlot } from "../fonts/model.js";
import type { PropertyRegistration } from "../css/print.js";
import type { CustomUtility, CustomVariant, SourceDirective } from "../theme/resolved-theme.js";
import { FLAT_ENTRIES } from "./entries/scan.js";
import type {
	BodyRefused,
	BodySpec,
	DirectiveSpec,
	Finish,
	NamedRecord,
	PreludeSpec,
	RawBody,
	Resolve,
	ResolveContext,
	ScaleRow,
	ThemeDraft,
} from "./foundation.js";
import type { DirectiveType } from "./names.js";
import { type OptionSchema, readBodyOptions } from "./options.js";
import type { BodyReport } from "./report.js";

/** A prelude that is the directive's own, which its `resolve` reads. */
export const READS_PRELUDE: PreludeSpec = { otherwise: { kind: "read" } };

/** No prelude: one that is written is reported (RI-1034), and the body applies. */
export const NO_PRELUDE: PreludeSpec = { otherwise: { kind: "refuse" } };

/** The body of options: entries a line break ends, no removals, no blocks. */
export const OPTIONS_BODY: BodySpec = {
	kind: "entries",
	grammar: FLAT_ENTRIES,
	removals: false,
	utilityBlocks: null,
};

/** A body the row reads as text. */
export const RAW_BODY: RawBody = { kind: "raw" };

// ---------------------------------------------------------------------------
// The merge
// ---------------------------------------------------------------------------

/** A copy of a theme record that the merge writes before the theme takes it. */
type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/**
 * The `record` and `resolve` of a row whose names merge into the theme record
 * `field`: `read` gives the overrides the body declares, the resolver's
 * removals come off the record first — a removal of a name the record does not
 * hold is reported (RI-1103) — and the names declared are the overrides' keys.
 */
export function merges<F extends NamedRecord>(
	field: F,
	read: (context: ResolveContext) => ThemeDraft[F],
): { readonly record: F; readonly resolve: Resolve } {
	return {
		record: field,
		resolve: (context) => {
			const overrides = read(context);
			const { theme, removals, report } = context;
			const merged: Mutable<ThemeDraft[F]> = { ...theme[field] };
			for (const { key, written } of removals) {
				if (!Object.hasOwn(merged, key)) report.report(missingRemoval(written, report.directive));
				delete merged[key];
			}
			theme[field] = Object.assign(merged, overrides);
			return Object.keys(overrides);
		},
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
		body: {
			kind: "entries",
			grammar: FLAT_ENTRIES,
			removals: true,
			utilityBlocks: family.utilityBlocks,
		},
		keys: row.keys,
		prelude,
		classes: family.classes,
		...merges(row.field, row.read),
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
 * A directive whose body is not entries: nothing is scanned, and the prelude
 * is the row's. The body is the row's to read as text ({@link RAW_BODY}), or
 * refused, for one whose prelude is the whole of it.
 */
export const raw = (
	resolve: Resolve,
	{
		body = RAW_BODY,
		...own
	}: Pick<DirectiveSpec, "preludeName" | "settled"> & {
		readonly body?: RawBody | BodyRefused;
	} = {},
): DirectiveSpec => ({
	body,
	keys: "options",
	prelude: READS_PRELUDE,
	classes: null,
	resolve,
	...own,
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

// ---------------------------------------------------------------------------
// The settled fields
// ---------------------------------------------------------------------------

/**
 * The `resolve` of a row that settles one theme field whole, naming nothing:
 * `read` gives the field's value, and this writes it.
 */
export const settles =
	<F extends keyof ThemeDraft>(
		field: F,
		read: (context: ResolveContext) => ThemeDraft[F],
	): Resolve =>
	(context) => {
		context.theme[field] = read(context);
		return [];
	};

/** A theme value a body of options settles: read off the theme, and written back whole. */
export interface ThemeSlot<T extends object> {
	readonly get: (theme: ThemeDraft) => T | undefined;
	readonly set: (theme: ThemeDraft, value: T) => void;
}

/** The theme fields that hold a record of their own. */
type RecordField = {
	[F in keyof ThemeDraft]: ThemeDraft[F] extends object ? F : never;
}[keyof ThemeDraft];

/** The theme field `field` as a {@link ThemeSlot}. */
export function fieldSlot<F extends RecordField>(field: F): ThemeSlot<ThemeDraft[F]> {
	return {
		get: (theme) => theme[field],
		set: (theme, value) => {
			theme[field] = value;
		},
	};
}

/** How {@link configures} names its body and checks what it read. */
export interface Configures<O extends object> {
	/** What the body's warnings name it by, where the directive is not enough: `@fluid text`. */
	readonly about?: string;
	/** A check of what the body stated, said where it is written; returns the names the body declares. */
	readonly check?: (
		read: Partial<O>,
		report: BodyReport,
		about: string,
	) => readonly string[] | undefined;
}

/**
 * The `resolve` of a body of options: the options `schema` reads from the
 * body, over what `slot` held, the last one winning — the options twin of
 * {@link merges}. A copy, so no record a later directive or finish writes is
 * shared.
 */
export function configures<T extends object, O extends Partial<T> = Partial<T>>(
	slot: ThemeSlot<T>,
	schema: OptionSchema<O>,
	{ about: named, check }: Configures<O> = {},
): Resolve {
	return ({ theme, entries, report }) => {
		const about = named ?? report.directive;
		const read = readBodyOptions(schema, entries, report, about);
		const names = check?.(read, report, about) ?? [];
		// What the body states over what the slot held: the schema reads only the
		// slot's own fields, and every one its type requires is held already.
		slot.set(theme, { ...slot.get(theme), ...read } as T);
		return names;
	};
}

// ---------------------------------------------------------------------------
// The lists
// ---------------------------------------------------------------------------

/**
 * A theme list a directive appends to: how it is read off the theme and
 * written back whole, and what names each item — null for a list whose items
 * name nothing (`@source`).
 */
export interface ThemeList<T> {
	readonly get: (theme: ThemeDraft) => readonly T[];
	readonly set: (theme: ThemeDraft, items: readonly T[]) => void;
	readonly nameOf: ((item: T) => string) | null;
}

/** The theme fields that hold a list. */
type ListField = {
	[F in keyof ThemeDraft]: ThemeDraft[F] extends readonly unknown[] ? F : never;
}[keyof ThemeDraft];

/** A theme list whose items each name something, which a later definition can redefine. */
export interface NamedList<T> extends ThemeList<T> {
	readonly nameOf: (item: T) => string;
}

/** The theme list `field`, its items named by `nameOf`. */
function themeList<F extends ListField, T>(field: F, nameOf: (item: T) => string): NamedList<T>;
function themeList<F extends ListField, T>(field: F, nameOf: null): ThemeList<T>;
function themeList<F extends ListField, T>(
	field: F,
	nameOf: ((item: T) => string) | null,
): ThemeList<T> {
	return {
		// `ThemeDraft[F]` is `readonly T[]` for each list below, which TypeScript
		// cannot see through the index.
		get: (theme) => theme[field] as readonly T[],
		set: (theme, items) => {
			theme[field] = items as ThemeDraft[F];
		},
		nameOf,
	};
}

/** The `@font` slots. */
export const FONTS = themeList<"fonts", FontSlot>("fonts", (slot) => slot.slot);

/** The `@register` registrations. */
export const REGISTRATIONS = themeList<"registeredProperties", PropertyRegistration>(
	"registeredProperties",
	(registration) => registration.name,
);

/** The `@custom` variants. */
export const CUSTOM_VARIANTS = themeList<"customVariants", CustomVariant>(
	"customVariants",
	(variant) => variant.name,
);

/** The custom utilities: a named `@utility`'s, and each block a body lifts. */
export const CUSTOM_UTILITIES = themeList<"customUtilities", CustomUtility>(
	"customUtilities",
	(utility) => utility.name,
);

/** The `@source` globs and inline lists, which name nothing. */
export const SOURCES = themeList<"sources", SourceDirective>("sources", null);

/** Append `items` to `list` on `theme`, and give the names they declare. */
export function append<T>(
	list: ThemeList<T>,
	theme: ThemeDraft,
	items: readonly T[],
): readonly string[] {
	list.set(theme, [...list.get(theme), ...items]);
	const { nameOf } = list;
	return nameOf === null ? [] : items.map(nameOf);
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
	return (context) => append(list, context.theme, read(context));
}

/** The one item `item` is, or none: what a reader that reads one item or refuses it appends. */
export const optional = <T>(item: T | null): readonly T[] => (item === null ? [] : [item]);

/**
 * The `finish` of a list where a name is defined once: one defined again — in a
 * later block, or a later file — keeps its last definition, and `redefined` is
 * said of each earlier one, about the entry that declared the name last.
 */
export function definedOnce<T>(
	type: DirectiveType,
	list: NamedList<T>,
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
