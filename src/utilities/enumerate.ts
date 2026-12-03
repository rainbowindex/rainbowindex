/**
 * Class enumeration — the completion universe for editor tooling.
 *
 * Design: candidates are generated from a deliberately GENEROUS value-space
 * table (which theme namespaces and keyword families to TRY per functional
 * root), then every candidate is probed through the real utility resolver.
 * The resolver is the single authority — an enumerated class is one that
 * actually compiles, so the table can over-approximate freely and can never
 * emit something `validate()` would reject. Coverage is structural: the table
 * derives from ROOT_GROUPS (utilities/roots/), where every row states a ladder
 * or its kinds — adding a root forces deciding its value space in the same row
 * (`kinds: STATICS_ONLY` marks a statics-only root); the CI check in
 * enumerate.test.ts stays on as a regression tripwire.
 *
 * Statics come from each generator's own static-map keys — probed too, for the
 * same guarantee — and from the value spaces of the families that answer a whole
 * name dynamically. Nothing here reads the merge's claim tables: what `ri()`
 * claims for a class must not decide whether the class is in the universe, since
 * the emission/claim parity walk is seeded from this enumeration (see the
 * statics comment in `enumerateClassNames`).
 */

import { compareCodeUnits } from "../text.js";
import { fontSlotNames } from "../fonts/model.js";
import { BARE_SCALE_KEY, FLAT_SCALES } from "../theme/scales.js";
import { REFERENCE_STOPS } from "../theme/ramp.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { INTEGER_RE } from "../vocabulary/value-types.js";
import { SPECIAL_COLORS } from "../vocabulary/colors.js";
import { DISCARD } from "../report.js";
import { BARE_VALUE } from "./result.js";
import { resolveUtility } from "./index.js";
import { parseUtility } from "./parser.js";
import { ROOT_GROUPS } from "./roots/index.js";
import type { OpenSpace, ValueSpaceKind, ValueSpaceSpec } from "./value-space.js";
import {
	DURATION_SAMPLES,
	FRACTION_SAMPLES,
	INT_SAMPLES,
	PERCENT_SAMPLES,
	RADIUS_SAMPLES,
	SPACING_SAMPLES,
	WEIGHT_STEPS,
} from "./samples.js";
import { STATIC_CLASS_NAMES } from "./statics.js";

// ---------------------------------------------------------------------------
// Value spaces
// ---------------------------------------------------------------------------

/** Color stop suffixes: the canonical stops every generative color defines. */
const COLOR_STOPS: readonly string[] = Object.freeze(REFERENCE_STOPS.map(String));

/**
 * A theme scale's names as value parts. {@link BARE_SCALE_KEY} is what the bare
 * class reads (`rounded`, `rounded-t`, `shadow`, `blur`), so it is offered as
 * the empty value — the bare root — and never as `rounded-DEFAULT`, which
 * resolves only because the resolver looks the key up, and which no scanner
 * extracts.
 */
function scaleValues(scale: Readonly<Record<string, unknown>>): string[] {
	return Object.keys(scale).map((key) => (key === BARE_SCALE_KEY ? BARE_VALUE : key));
}

/** A root and a value part joined into a class; an empty value is the bare root. */
function joinClassName(root: string, value: string): string {
	return value === BARE_VALUE ? root : `${root}-${value}`;
}

/** Numbers within every bounded space (a weight is 1 to 1000, an opacity 0 to
 *  100) that no sample list holds, so a hit is the space's and not a sample's. */
const UNSAMPLED_NUMBERS = ["1", "7", "37", "99"];

/** Which open space a root's numbers are: steps of the spacing scale where it is
 *  offered those, or a radius's multiples of them, and otherwise plain numbers. */
const openSpaceOf = ({ kinds }: ValueSpaceSpec): OpenSpace =>
	kinds.includes("spacing") || kinds.includes("rounded") ? "spacing" : "number";

/** Root → value spaces to try, one row per root (utilities/roots/). Every
 *  PREFIX_DISPATCH root is present by construction — both maps are built
 *  from the same rows. */
export const UTILITY_VALUE_SPACES: ReadonlyMap<string, ValueSpaceSpec> = new Map(
	ROOT_GROUPS.flatMap(({ roots, spec }) =>
		roots.map((root): [string, ValueSpaceSpec] => [root, spec]),
	),
);

// ---------------------------------------------------------------------------
// Candidate generation
// ---------------------------------------------------------------------------

function candidateValues(kind: ValueSpaceKind, theme: ResolvedTheme): string[] {
	switch (kind) {
		case "color": {
			// Each theme colour bare and at each stop, then the special colours. The
			// resolver drops a ramp's bare name and an explicit colour's stops.
			const out: string[] = [];
			for (const name of Object.keys(theme.colors)) {
				out.push(name);
				for (const stop of COLOR_STOPS) out.push(`${name}-${stop}`);
			}
			out.push(...Object.keys(SPECIAL_COLORS));
			return out;
		}
		case "spacing":
			return [...SPACING_SAMPLES];
		case "fraction":
			return [...FRACTION_SAMPLES];
		case "text-size":
			return scaleValues(theme.text);
		case "fluid-range":
			return scaleValues(theme.fluidRanges);
		case "font-slot":
			return fontSlotNames(theme.fonts);
		case "weight":
			// Named @weight tokens plus the nine standard numeric steps, so
			// completions offer font-100..font-900 with no theme at all.
			return [...scaleValues(theme.weights), ...WEIGHT_STEPS];
		// Named @rounded radii plus the spacing multiples, the way @weight pairs
		// its tokens with the numeric steps. Without the names, `rounded-roof`
		// compiles but is offered by neither completions nor generated types.
		case "rounded":
			return [...scaleValues(theme.radii), ...RADIUS_SAMPLES];
		case "animation":
			return scaleValues(theme.animations);
		case "duration":
			return [...new Set([...scaleValues(theme.duration), ...DURATION_SAMPLES])];
		case "int":
			return [...INT_SAMPLES];
		case "percent":
			return [...PERCENT_SAMPLES];
		default:
			// Every other kind is a flat scale, named after its directive, and
			// offers the names the theme declares.
			return scaleValues(theme[FLAT_SCALES[kind].field]);
	}
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface EnumeratedClass {
	name: string;
	/** How the class was produced: a static table, a custom @utility, a keyword
	 *  of its root's value space (`spec.keywords`), or the value-space kind that
	 *  filled the functional root. */
	kind: ValueSpaceKind | "static" | "custom" | "keywords";
	/** The functional root, or null for statics/custom statics. */
	root: string | null;
}

export interface ClassTemplate {
	root: string;
	/** The open-ended space: numeric spacing scale, plain numbers, or a
	 *  functional custom utility that accepts any suffix. */
	kind: OpenSpace | "custom";
	example: string;
}

export interface ClassEnumeration {
	/** Every finite concrete class, probed valid, sorted by name. */
	classes: EnumeratedClass[];
	/** Families whose value space is infinite — offer as snippets. */
	templates: ClassTemplate[];
}

/**
 * Enumerate the finite completion universe for a theme. Every returned class
 * has been resolved by the real utility resolver — `validate()` accepts each
 * one by construction. Infinite families (the spacing scale, numeric values,
 * functional custom utilities) come back as templates; a template is emitted
 * only when at least one of its probes resolved.
 */
export function enumerateClassNames(theme: ResolvedTheme): ClassEnumeration {
	const seen = new Set<string>();
	const classes: EnumeratedClass[] = [];
	const templates: ClassTemplate[] = [];

	// Candidates over-approximate, so what a probe finds about one is not news.
	const resolves = (name: string): boolean =>
		resolveUtility(parseUtility(name), theme, DISCARD) !== null;

	/** Whether the class was added: new to the universe, and one that resolves. */
	const emit = (name: string, kind: EnumeratedClass["kind"], root: string | null): boolean => {
		if (seen.has(name)) return false;
		if (!resolves(name)) return false;
		seen.add(name);
		classes.push({ name, kind, root });
		return true;
	};

	// The project's own names come first, because the resolver asks them first: a
	// custom `@utility flex { … }` wins that class (RI-1032 reports the shadow),
	// so `flex` is a custom class here and not a built-in static. Emitting the
	// built-ins first would label it by the name it took rather than by what
	// answers it.
	for (const custom of theme.customUtilities) {
		if (custom.functional) {
			templates.push({ root: custom.name, kind: "custom", example: `${custom.name}-value` });
		} else {
			emit(custom.name, "custom", null);
		}
	}

	// Statics come from the families' own tables and nothing else
	// (utilities/statics.ts), never from the generated `ri()` claim table: the
	// merge parity walk reads this enumeration, so a class listed only for its
	// claim row would drop out of the walk when that row is deleted, rather than
	// fail it.
	// Every name a resolver answers whole is in its root's value space.
	for (const name of STATIC_CLASS_NAMES) emit(name, "static", null);

	for (const { roots, spec } of ROOT_GROUPS) {
		for (const root of roots) {
			// A root offered a number, and that takes every number of its space, is
			// open: a theme with no fluid ramp offers no `p-fluid-${number}`, and a
			// named `@weight` token alone does not make the weights a number.
			let opened = false;
			const offer = (value: string, kind: EnumeratedClass["kind"]) => {
				if (emit(joinClassName(root, value), kind, root) && INTEGER_RE.test(value)) opened = true;
			};
			for (const kind of spec.kinds) {
				for (const value of candidateValues(kind, theme)) offer(value, kind);
			}
			// Joined, not concatenated: the empty keyword (result.ts `BARE_VALUE`) is the
			// bare root, which is how a family whose resolver answers a name with no
			// value at all — `ring`, `grayscale` — lists that form.
			for (const keyword of spec.keywords ?? []) offer(keyword, "keywords");
			if (opened && UNSAMPLED_NUMBERS.every((number) => resolves(`${root}-${number}`))) {
				const kind = openSpaceOf(spec);
				templates.push({ root, kind, example: `${root}-${kind === "spacing" ? 4 : 2}` });
			}
		}
	}

	classes.sort((a, b) => compareCodeUnits(a.name, b.name));
	templates.sort((a, b) => compareCodeUnits(a.root, b.root));
	return { classes, templates };
}
