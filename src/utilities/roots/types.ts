/**
 * The registration rows: the roots a row registers, the readings that answer
 * them in probe order, and what it states of them — its value space
 * ({@link RowValues}) and what its roots take ({@link RootFacts}). A row is
 * settled here, once ({@link settleRow}), into what the dispatch asks and the
 * enumeration tries.
 */

import { colorInto, type ColorTarget } from "../color.js";
import type { UtilityResolver } from "../context.js";
import { type Ladder, ladder, type ValueSteps } from "../ladder.js";
import type { SlotRegistration } from "../slots.js";
import type { StaticTable } from "../static-table.js";
import type { SpaceFields, ValueSpaceKind, ValueSpaceSpec } from "../value-space.js";
import { colorOrOwnRoot } from "../../vocabulary/own-value.js";

/**
 * Where a row places the static lookup among its readings. Where a row omits
 * it, the lookup is asked first ({@link settleRow} places it there):
 * `text-center` is the alignment before it is a theme size called `center`. A
 * row that lists it
 * states where a static ranks — the colour-first roots ask their colour first,
 * so `bg-fixed` is a theme colour called `fixed` before it is
 * `background-attachment`.
 *
 * A sentinel rather than the lookup itself, so a row never imports the static
 * table, which is built from every family and reads the rows in turn.
 */
export const STATIC: unique symbol = Symbol("static lookup");

/**
 * Where a row reads its first segment's row, against that segment: on the
 * `ring-offset` row it is the `ring` row read with the value `offset-…`, so a
 * theme colour named `offset-blue` makes `ring-offset-blue` a ring colour, and
 * on the `bg-linear` row, ahead of the gradient, it is the `bg` row, so
 * `bg-linear-500` is that colour's stop before it is a 500° angle. The sign
 * stays the segment's to admit: `-bg-linear-45` reads nothing from `bg`.
 *
 * Only a row that lists it reads its segment. A longer root that fell through
 * to its first segment's readings would run `bg`'s colour a second time on
 * every gradient, and give `border-spacing` a fallback that could only succeed
 * on a theme colour literally named `spacing-4`.
 */
export const PARENT: unique symbol = Symbol("first segment's row");

/**
 * Where a row reads a ladder among its readings, and the ladder: the dispatch
 * reads it as {@link ladder}, so a row that reads its ladder beside another
 * reading — a border width after its colour, a spin after its bare rotation —
 * names the ladder once, as the value space it offers and the reading it
 * answers by. The ladder then has to say where its value lands
 * (`Ladder.property`).
 *
 * On a row with a colour, the ladder reads an arbitrary value only when it is
 * the row's own value ({@link ColorTarget.own}): `border-[3px]` is the width
 * and `border-[red]` is not the ladder's.
 */
export interface LadderReading {
	readonly ladder: Ladder;
}

/**
 * Where a row reads its colour among its readings, and where the colour lands:
 * the colour the value names, written into the row's colour property
 * ({@link colorInto}). Asked first on the colour-first roots
 * (`border-solid` is a theme colour called `solid` before it is the style) and
 * after the family's own readings on the others (`text-lg` is a size first).
 * A row that reads a colour offers the theme's colours: its value space has
 * the `color` kind whether or not it lists it.
 */
export interface ColorReading {
	readonly color: ColorTarget;
}

/** A row's {@link LadderReading} of `steps`. */
export const ladderReading = (steps: Ladder): LadderReading => ({ ladder: steps });

/** A row's {@link ColorReading}, its colour landing where `target` says. */
export const colorReading = (target: ColorTarget): ColorReading => ({ color: target });

/**
 * A colour-or-width root's colour and width, in the order the root's reading
 * asks them ({@link colorOrOwnRoot}, which `ri()` reads too), the colour
 * told from the width by the `own` stated there. The static lookup, where the
 * row has statics, sits after the colour on a colour-first root —
 * `border-solid` is a theme colour named `solid` before it is the style — and
 * before the width on the others: `decoration-solid` is the style.
 */
export function colorOrWidthReadings(
	root: string,
	color: Omit<ColorTarget, "own">,
	width: Ladder,
	statics: boolean,
): RowReading[] {
	const spec = colorOrOwnRoot(root);
	const colour = colorReading({ ...color, own: spec.own });
	const own = ladderReading(width);
	const lookup: RowReading[] = statics ? [STATIC] : [];
	return spec.first === "color" ? [colour, ...lookup, own] : [...lookup, own, colour];
}

/** One reading on a row: a resolver, the static lookup or the first segment's
 *  row placed among them, or a ladder or a colour the row reads. */
export type RowReading =
	| UtilityResolver
	| typeof STATIC
	| typeof PARENT
	| LadderReading
	| ColorReading;

export const isLadderReading = (reading: RowReading): reading is LadderReading =>
	typeof reading === "object" && "ladder" in reading;

const isColorReading = (reading: RowReading): reading is ColorReading =>
	typeof reading === "object" && "color" in reading;

/**
 * What a row states of its value space: what its steps can state too
 * ({@link SpaceFields}), and the names its root claims besides its ladder's
 * keywords — a keyword whose reading depends on the theme, which a fixed claim
 * row cannot follow: `ring-inset` is a ring colour where the theme names a
 * colour `inset`.
 */
export interface RowValues extends SpaceFields {
	readonly claims?: readonly string[];
}

/**
 * What a row says its roots take, which the vocabulary reads through the root
 * lists generated from the rows: `ri()`, which runs in the browser, and the
 * dispatch read one set, so neither admits a spelling the other refuses.
 */
export interface RootFacts {
	/**
	 * Whether a leading `-` negates a root read by no ladder: the fluid forms and
	 * the gradient angles. A ladder says so itself (`ValueSteps.negate`). Every
	 * other root refuses a negative class: `-flex`, `-bg-red-500` and `-w-4` have
	 * no negative meaning.
	 *
	 * It only admits the sign. Each value form still decides for itself, so
	 * `-m-auto`, `-z-auto` and `-bg-linear-to-r` resolve to nothing.
	 */
	readonly negates?: boolean;
	/**
	 * Whether `<root>/<modifier>`, with no value between them, is a class. Two
	 * kinds of root have one:
	 *
	 * - a bare form a modifier changes: `shadow/20` is the `@shadow` DEFAULT at
	 *   20% alpha, which Tailwind compiles too, and `bg-conic/oklab` names a
	 *   gradient's interpolation method. The sibling families have no bare form —
	 *   `inset-shadow`, `text-shadow` and `bg-linear` name no value — and
	 *   `rounded`, `blur` and `ring` have one that a length takes no alpha on;
	 * - a value spelled after the `/`, because the name it takes is a CSS custom
	 *   ident: `@container/main` is `container-name: main`.
	 *
	 * On every other root the `/` form is no class: the root ends the name at the
	 * `/`, so the class has a modifier and no value, and both layers answer
	 * nothing — `gap-x/20` does not fall through to the shorter `gap` and claim
	 * it, which would drop the `gap-4` beside a class that compiles to nothing.
	 */
	readonly bareModifier?: boolean;
	/**
	 * Whether `<root>-<value>/<modifier>` reads the modifier as something of its
	 * own, where every other family reads one as the alpha of a colour: a
	 * gradient direction's interpolation method — `bg-linear-[to_r]/oklab`,
	 * `bg-conic-[from_90deg]/srgb`. `text` has such a modifier too
	 * (`text-[3px]/7`), and answers for it in its own reading, because it has
	 * more than one.
	 */
	readonly valueModifier?: boolean;
}

/**
 * What a row states besides its roots and readings: its value space, what its
 * roots take, and, where no ladder of its readings is it, the steps a resolver
 * of its own reads (`size-*`, the space-between axes, a spacing family's
 * reader), which are only the value space.
 */
export type RowSpace = RowValues &
	RootFacts & {
		readonly space?: ValueSteps;
	};

/**
 * One registration row: roots sharing both their readings and their value
 * space. A root has exactly one row, so the order its readings are tried in is
 * the order written here, and nowhere else.
 *
 * A row reads its value space off its steps — the ladder it reads, or the
 * steps a resolver of its own reads — and states what they do not: each list
 * is the union of the two, and the kinds are stated in one place or derived
 * from the steps. A row whose classes are all statics or all arbitrary states
 * `kinds: STATICS_ONLY`.
 */
export type RootRow = RowSpace & {
	readonly roots: readonly string[];
	readonly resolvers: readonly RowReading[];
};

/**
 * The order the stylesheet emits the families' support rows in, which keeps its
 * byte layout: each row names its place here, and the engine sorts by it. A
 * row's slots and its test are the family's own.
 */
export const SUPPORT_ORDER = [
	"gradient",
	"mask",
	"shadow",
	"filter",
	"backdrop",
	"outline",
	"transform-axis",
	"transform",
	"font-variant-numeric",
] as const;

/** A support row's name, and its place in {@link SUPPORT_ORDER}. */
export type SupportId = (typeof SUPPORT_ORDER)[number];

/**
 * Slots a family's classes write that the stylesheet registers, one
 * `@property` rule each, and when a rule's CSS wants them.
 */
export interface SupportRow {
	/** Which row it is, and so where the stylesheet emits it ({@link SUPPORT_ORDER}). */
	readonly id: SupportId;
	readonly registrations: readonly SlotRegistration[];
	/** When the row is wanted. Absent: whenever the CSS names a slot it registers. */
	readonly test?: (css: string) => boolean;
}

/**
 * One family module's registration, whole: its rows, in the order the
 * enumeration walks their roots, its static classes, and the slots its classes
 * write that the stylesheet registers. The registry and the static lookup both
 * read the one list of families, so a family is added by its own module and one
 * entry there.
 */
export interface Family {
	readonly rows: readonly RootRow[];
	readonly statics?: StaticTable;
	/** The family's {@link SupportRow}s, in the order they are emitted. */
	readonly support?: readonly SupportRow[];
}

/**
 * One reading as the dispatch asks it: a resolver — a ladder and a colour
 * already made one — or where the static lookup or the first segment's row is
 * read among them.
 */
export type SettledReading = UtilityResolver | typeof STATIC | typeof PARENT;

/**
 * How a row places a keyword it offers, each keyword once:
 *
 * - `whole` — a name a resolver answers whole, with a claim row of its own
 *   ({@link SpaceFields.whole}, the steps' and the row's);
 * - `sample` — one value of an open space, which the parser splits
 *   ({@link SpaceFields.samples});
 * - `byRoot` — a ladder keyword the row does not list as whole, which its root
 *   claims;
 * - `claim` — a name the row claims for its root besides ({@link RowValues.claims}).
 *
 * The parser keeps a `whole`, `byRoot` or `claim` name whole, and splits a
 * sample.
 */
export type Placement = "whole" | "byRoot" | "sample" | "claim";

/** One keyword a row offers, and how it is placed ({@link Placement}). */
export interface PlacedKeyword {
	readonly keyword: string;
	readonly as: Placement;
}

/**
 * A row as the registry holds it, its readings settled, its keywords placed and
 * its value space stated whole.
 */
export interface RootGroup extends Required<RootFacts> {
	readonly roots: readonly string[];
	/** The readings as the row writes them. */
	readonly resolvers: readonly RowReading[];
	/**
	 * What the dispatch asks, in order: the row's readings with the static lookup
	 * placed — first, where the row does not place it — and each ladder and
	 * colour made a resolver, the ladder reading a bracket only when it is the
	 * row's own value beside its colour.
	 */
	readonly readings: readonly SettledReading[];
	/** The colour the row reads, if it reads one. */
	readonly color: ColorTarget | null;
	/**
	 * Every keyword the row offers, once each, and how it is placed: the whole
	 * names, then the samples, the ladder's keywords its root claims and the
	 * claimed names. The one statement of them — {@link placedAs} reads each
	 * kind off it, and {@link spec}'s keywords are its keywords in this order.
	 */
	readonly placements: readonly PlacedKeyword[];
	/**
	 * What the enumeration tries: the row's kinds, and every keyword it offers,
	 * in {@link placements} order.
	 */
	readonly spec: ValueSpaceSpec;
	/**
	 * Whether the row reads a colour: whether its value space offers the theme's
	 * colours. A `color` hint forces that reading, so a root that has none
	 * refuses it: `p-[color:var(--x)]` and `rounded-[color:var(--x)]` are no
	 * class.
	 */
	readonly readsColor: boolean;
}

/** The keywords `group` places as one of `as`, in placement order. */
export function placedAs(group: Pick<RootGroup, "placements">, ...as: Placement[]): string[] {
	return group.placements.filter((placed) => as.includes(placed.as)).map(({ keyword }) => keyword);
}

/** The one reading of a kind a row lists, if it lists one; a second throws. */
function onlyOne<R extends RowReading>(
	row: Pick<RootRow, "roots" | "resolvers">,
	is: (reading: RowReading) => reading is R,
	what: string,
): R | undefined {
	const found = row.resolvers.filter(is);
	if (found.length > 1) throw new Error(`"${row.roots[0]}" reads ${what} twice.`);
	return found[0];
}

/**
 * The names a ladder reads by name rather than as a value: its keywords, then
 * the ones that negate. Each is a whole class with its root (`w-full`,
 * `m-auto`), which the enumeration offers and the parser keeps whole.
 */
function ladderKeywords(steps: ValueSteps): string[] {
	return [...Object.keys(steps.keywords ?? {}), ...Object.keys(steps.negatable ?? {})];
}

/**
 * The kinds of value a ladder's steps are offered: the kinds it states, else
 * what its steps read — the scale by name, an integer or a decimal as the
 * integers, a spacing step as the spacing samples, a fraction as the fractions
 * — each once, in step order.
 *
 * Read off the steps rather than written beside them, so a step a ladder gains
 * is a value the enumeration offers. A ladder whose integers are a percentage,
 * a duration, or a sampled open space states what it offers itself.
 */
function kindsOf(steps: ValueSteps): readonly ValueSpaceKind[] {
	if (steps.kinds !== undefined) return steps.kinds;
	const kinds = new Set<ValueSpaceKind>();
	if (steps.scale !== undefined) kinds.add(steps.scale);
	if (steps.int !== undefined || steps.decimal !== undefined) kinds.add("int");
	if (steps.spacing) kinds.add("spacing");
	if (steps.fraction) kinds.add("fraction");
	return [...kinds];
}

/**
 * The readings the dispatch asks ({@link RootGroup.readings}): the static
 * lookup first where the row does not place it, each ladder and colour made a
 * resolver.
 */
function settledReadings(
	resolvers: readonly RowReading[],
	color: ColorTarget | null,
): readonly SettledReading[] {
	const placed: readonly RowReading[] = resolvers.includes(STATIC)
		? resolvers
		: [STATIC, ...resolvers];
	return placed.map((reading) => {
		if (typeof reading !== "object") return reading;
		return isColorReading(reading) ? colorInto(reading.color) : ladder(reading.ladder, color?.own);
	});
}

/**
 * Each keyword a row offers, placed ({@link RootGroup.placements}): the whole
 * names its steps and the row state, the samples likewise, its ladder's
 * keywords not listed whole, and its claimed names. A ladder keyword the row
 * lists as whole is placed whole, the one keyword a row may name twice; any
 * other keyword placed twice throws, since the parser could only read it one
 * way.
 */
function placementsOf(
	root: string,
	steps: ValueSteps | undefined,
	row: RowValues,
): readonly PlacedKeyword[] {
	const whole = [...(steps?.whole ?? []), ...(row.whole ?? [])];
	const kept = new Set(whole);
	const ladderNames = steps === undefined ? [] : ladderKeywords(steps);
	const placed =
		(as: Placement) =>
		(keyword: string): PlacedKeyword => ({ keyword, as });
	const placements = [
		...whole.map(placed("whole")),
		...[...(steps?.samples ?? []), ...(row.samples ?? [])].map(placed("sample")),
		...ladderNames.filter((name) => !kept.has(name)).map(placed("byRoot")),
		...(row.claims ?? []).map(placed("claim")),
	];
	const seen = new Set<string>();
	for (const { keyword } of placements) {
		if (seen.has(keyword)) throw new Error(`"${root}" places "${keyword}" twice.`);
		seen.add(keyword);
	}
	return placements;
}

/**
 * A row settled: its readings as the dispatch asks them, and its keywords
 * placed and its value space stated — the kinds it states, else its steps',
 * with the colours where it reads a colour; and every keyword it offers, the
 * whole names first, then the samples, the steps' keywords and the claimed
 * names. A whole name or a sample is the union of what the steps and the row
 * state, and the kinds and the sign are stated in one place. Throws on what the
 * parser could only read one way — a name placed twice, two ladders, a ladder
 * beside other steps, the kinds or the sign stated twice — and on a row with no
 * value space at all.
 */
export function settleRow(row: RootRow): RootGroup {
	const { roots, resolvers } = row;
	const read = onlyOne(row, isLadderReading, "a ladder");
	const color = onlyOne(row, isColorReading, "a colour")?.color ?? null;
	if (read !== undefined && row.space !== undefined) {
		throw new Error(`"${roots[0]}" reads a ladder and states other steps.`);
	}
	const steps = read?.ladder ?? row.space;
	if (steps === undefined && row.kinds === undefined && color === null) {
		throw new Error(
			`"${roots[0]}" states no value space: no ladder, no steps, no colour, no kinds.`,
		);
	}
	if (steps !== undefined && row.negates !== undefined) {
		throw new Error(`"${roots[0]}" states its sign beside steps that state it.`);
	}
	if (steps?.kinds !== undefined && row.kinds !== undefined) {
		throw new Error(`"${roots[0]}" states its kinds beside steps that state them.`);
	}
	const placements = placementsOf(roots[0], steps, row);
	const stated = row.kinds ?? (steps === undefined ? [] : kindsOf(steps));
	const kinds: readonly ValueSpaceKind[] =
		color !== null && !stated.includes("color") ? [...stated, "color"] : [...stated];
	const keywords = placements.map(({ keyword }) => keyword);
	return {
		roots,
		resolvers,
		readings: settledReadings(resolvers, color),
		color,
		placements,
		spec: keywords.length > 0 ? { kinds, keywords } : { kinds },
		negates: steps === undefined ? row.negates === true : steps.negate !== undefined,
		bareModifier: row.bareModifier === true,
		valueModifier: row.valueModifier === true,
		readsColor: kinds.includes("color"),
	};
}

/**
 * One row per ladder, each root read by its own ladder alone, its value space
 * what the ladder states. So `@utility m-*` cannot take `m-auto` any more than
 * `@utility w-*` can take `w-full`: every ladder's keywords are names its root
 * claims.
 */
export function ladderRows(ladders: Readonly<Record<string, Ladder>>): RootRow[] {
	return Object.entries(ladders).map(([root, steps]) => ({
		roots: [root],
		resolvers: [ladderReading(steps)],
	}));
}

/**
 * One row per root, each answered by the reading bound to it alone, every one
 * with the value space `space` states: a family whose roots differ only in the
 * data a reading is bound to — the side a slide starts from, the corners a
 * radius rounds, the property a name is written into — binds each root's
 * reading once, where the family is built, so no reading works out again which
 * root it was called for.
 */
export function resolverRows(
	readings: Readonly<Record<string, UtilityResolver>>,
	space: RowSpace,
): RootRow[] {
	return Object.entries(readings).map(([root, reading]) => ({
		...space,
		roots: [root],
		resolvers: [reading],
	}));
}
