/**
 * The shape of a registration row: the roots it registers, the readings that
 * answer them in probe order, and the value space the enumeration tries for
 * them — stated in value-space.ts' terms, which the ladders and the
 * enumeration read too.
 */

import type { UtilityResolver } from "../context.js";
import { type Ladder, ladderKeywords, specOf, type ValueSteps } from "../ladder.js";
import type { ColorTarget } from "../color.js";
import type { StaticTable } from "../static-table.js";
import type { RowValues, ValueSpaceKind, ValueSpaceSpec } from "../value-space.js";
import { colorOrOwnRoot } from "../../vocabulary/root-readings.js";

/**
 * Where a row places the static lookup (utilities/statics.ts) among its
 * readings. A row that omits it is read after it: `text-center` is the
 * alignment before it is a theme size called `center`. A row that lists it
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
 * reads it as `ladder(steps)` (utilities/ladder.ts), so a row that reads its
 * ladder beside another reading — a border width after its colour, a spin after
 * its bare rotation — names the ladder once, as the value space it offers and
 * the reading it answers by. The ladder then has to say where its value lands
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
 * (utilities/color.ts, `colorInto`). Asked first on the colour-first roots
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
 * asks them (vocabulary/root-readings.ts, which `ri()` reads too), the colour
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

const isLadderReading = (reading: RowReading): reading is LadderReading =>
	typeof reading === "object" && "ladder" in reading;

const isColorReading = (reading: RowReading): reading is ColorReading =>
	typeof reading === "object" && "color" in reading;

/**
 * One registration row: roots sharing both their readings and their value
 * space. A root has exactly one row (`__tests__/utilities/roots.test.ts`), so
 * the order its readings are tried in is the order written here, and nowhere
 * else.
 *
 * A row reads its value space off its steps — the ladder it reads, or the
 * steps a resolver of its own reads — or states its kinds, and may do both: the
 * kinds stated are tried in place of the steps'. A row whose classes are all
 * statics or all arbitrary states {@link STATICS_ONLY}.
 */
export type RootRow = RowSpace & {
	readonly roots: readonly string[];
	readonly resolvers: readonly RowReading[];
};

/**
 * What a row states besides its roots and readings: its value space and, where
 * no ladder of its readings is it, the steps a resolver of its own reads
 * (`size-*`, the space-between axes, a spacing family's reader), which are only
 * the value space.
 */
export type RowSpace = RowValues & {
	readonly space?: ValueSteps;
};

/**
 * One family module's registration, whole: its rows, in the order the
 * enumeration walks their roots, and its static classes
 * (utilities/static-table.ts). The registry (roots/index.ts) and the static
 * lookup (utilities/statics.ts) both read the one list of families, so a
 * family is added by its own module and one entry there.
 */
export interface Family {
	readonly rows: readonly RootRow[];
	readonly statics?: StaticTable;
}

/**
 * A row as the registry holds it (utilities/roots/index.ts), its keywords
 * placed and its value space stated whole: every {@link RowValues} field
 * settled, beside what the dispatch and the enumeration read.
 */
export interface RootGroup extends Required<Omit<RowValues, "kinds" | "claims">> {
	readonly roots: readonly string[];
	readonly resolvers: readonly RowReading[];
	/**
	 * What the enumeration tries: the row's kinds, and every keyword it offers —
	 * the whole names, the samples, the ladder's keywords, the claimed names.
	 */
	readonly spec: ValueSpaceSpec;
	/** The names the root claims: its ladder's keywords that are not `whole`, then {@link RowValues.claims}. */
	readonly wholeByRoot: readonly string[];
	/**
	 * Whether the row reads a colour: whether its value space offers the theme's
	 * colours. A `color` hint forces that reading, so a root that has none
	 * refuses it (vocabulary/roots.ts, `takesHint`): `p-[color:var(--x)]` and
	 * `rounded-[color:var(--x)]` are no class.
	 */
	readonly readsColor: boolean;
}

/** `values` once each, in first-seen order. */
const unique = (values: readonly string[]): string[] => [...new Set(values)];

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
 * The colour a row reads, if it reads one: what its ladder reads as its own
 * value beside it (utilities/index.ts builds the dispatch with it).
 */
export function colorOf(row: Pick<RootRow, "roots" | "resolvers">): ColorTarget | null {
	return onlyOne(row, isColorReading, "a colour")?.color ?? null;
}

/**
 * A row with its keywords placed and its value space stated: the kinds it
 * lists, else its steps', with the colours where it reads a colour; and every
 * keyword it offers, the whole names first, then the samples, the steps'
 * keywords and the claimed names. A whole name or a sample is the steps' and
 * the row's both, each stated where it belongs, and the sign is the steps'
 * where the row has steps. Throws on what the parser could only read one
 * way — a name placed twice, two ladders, a ladder beside other steps — and on
 * a row with no value space at all.
 */
export function settleRow(row: RootRow): RootGroup {
	const { roots, resolvers, claims = [] } = row;
	const read = onlyOne(row, isLadderReading, "a ladder");
	const color = onlyOne(row, isColorReading, "a colour");
	if (read !== undefined && row.space !== undefined) {
		throw new Error(`"${roots[0]}" reads a ladder and states other steps.`);
	}
	const steps = read?.ladder ?? row.space;
	if (steps === undefined && row.kinds === undefined && color === undefined) {
		throw new Error(
			`"${roots[0]}" states no value space: no ladder, no steps, no colour, no kinds.`,
		);
	}
	if (steps !== undefined && row.negates !== undefined) {
		throw new Error(`"${roots[0]}" states its sign beside steps that state it.`);
	}
	const whole = unique([...(steps?.whole ?? []), ...(row.whole ?? [])]);
	const samples = unique([...(steps?.samples ?? []), ...(row.samples ?? [])]);
	const kept = new Set(whole);
	const ladderNames = steps === undefined ? [] : ladderKeywords(steps);
	const wholeByRoot = unique([...ladderNames.filter((name) => !kept.has(name)), ...claims]);
	const twice =
		claims.find((name) => kept.has(name)) ??
		samples.find((name) => kept.has(name) || wholeByRoot.includes(name));
	if (twice !== undefined) throw new Error(`"${roots[0]}" places "${twice}" twice.`);
	const stated = row.kinds ?? (steps === undefined ? [] : specOf(steps).kinds);
	const kinds: readonly ValueSpaceKind[] =
		color !== undefined && !stated.includes("color") ? [...stated, "color"] : stated;
	const keywords = unique([...whole, ...samples, ...ladderNames, ...claims]);
	return {
		roots,
		resolvers,
		spec: keywords.length > 0 ? { kinds, keywords } : { kinds },
		whole,
		wholeByRoot,
		samples,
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
 * One row per root, each answered by the reading bound to it, every one with
 * the value space `space` states: a family whose roots differ only in the data
 * a reading is bound to — the side a slide starts from, the layers a mask stop
 * draws, the corners a radius rounds — binds each root's reading once, where
 * the family is built, so no reading works out again which root it was called
 * for. `place` puts the bound reading among the row's others.
 */
export function resolverRows(
	readings: Readonly<Record<string, UtilityResolver>>,
	space: RowSpace,
	place: (reading: UtilityResolver) => readonly RowReading[] = (reading) => [reading],
): RootRow[] {
	return Object.entries(readings).map(([root, reading]) => ({
		...space,
		roots: [root],
		resolvers: place(reading),
	}));
}
