/**
 * Claim resolution for ri(): class name → the CSS properties it sets, under a
 * snapshot it takes as an argument. This file owns resolvePropsWith() and the
 * readings a root's value is claimed by; index.ts owns the merge algorithm.
 *
 * The claims themselves are data generated from the engine: static-props.generated.ts per
 * whole class name, prefix-props.generated.ts per root and reading
 * (scripts/generate-claims.mjs). What is
 * written here by hand is only the part that has to run in the browser against
 * a class the engine never saw: which reading a value is — a colour or a width,
 * a size or a colour — decided from the value and the published theme. Whether
 * an arbitrary value is a root's colour or its own value is not decided here:
 * it is the vocabulary's `arbitraryRole` (vocabulary/own-value.ts), the answer
 * the engine's readings of the same root give, asked of the same own value.
 */

import { CC_HYPHEN, CC_SLASH } from "../chars.js";
import { cutUtility } from "../vocabulary/class-parts.js";
import { beforeModifier } from "../vocabulary/grammar.js";
import {
	acceptsBareModifier,
	acceptsNegative,
	acceptsValueModifier,
	longestRoot,
	MASK_STOP_ROOTS,
	takesHint,
} from "../vocabulary/roots.js";
import {
	type ArbitraryParts,
	arbitraryParts,
	headOf,
	isUnreadable,
} from "../vocabulary/arbitrary.js";
import { isColorValue } from "../vocabulary/colors.js";
import {
	arbitraryRole,
	COLOR_OR_OWN_ROOTS,
	type ColorOrOwnRoot,
	namedColorOrOwn,
} from "../vocabulary/own-value.js";
import { NON_COLOR_TYPES } from "../vocabulary/value-types.js";
import {
	isFontFamilyValue,
	isGradientPositionValue,
	isImageValue,
	isMaskRadialSizeValue,
	isMaskStopPositionValue,
} from "../vocabulary/family-values.js";
import type { CompilationSnapshot, UtilityClaim } from "./snapshot.js";
import { BUILTIN_STATIC_PROPS, NAMES_WITH_NO_NEGATIVE, PREFIX_CLAIMS } from "./claim-tables.js";
import type { PREFIX_READINGS } from "./prefix-props.generated.js";

/**
 * What a table says about a name: the project's claim, or none at all — the
 * name is not the project's, and the built-ins answer for it.
 */
type Claim = UtilityClaim | { readonly kind: "none" };

/** The claim of a class that claims nothing: it compiles to no rule, or nothing answers it. */
const NO_PROPS: readonly string[] = Object.freeze([]);

// ---------------------------------------------------------------------------
// Readings
// ---------------------------------------------------------------------------

/**
 * The readings a root's value can be. `bare` and `slash` are every root's —
 * the root alone, and the root with a `/modifier` and no value — and the rest
 * are what a value is to the root that reads it: a colour or a width, a size
 * or a colour. The union is the generated table's own list (prefix-props.generated.ts,
 * `PREFIX_READINGS`): every reading `readingOf` gave one of the generator's
 * probes. A value that compiles to no rule has no reading (null), which
 * claims nothing; a misspelt reading is a type error rather than a silent empty
 * claim; and a reading no probe reaches is a type error until `pnpm gen claims`
 * has seen it, because a reading the generator never sees is a claim it cannot
 * derive.
 */
export type Reading = (typeof PREFIX_READINGS)[number];

/**
 * Which of a root's readings a value is, or null when it is none of them —
 * the class compiles to no rule. The claim each reading makes is generated
 * (prefix-props.generated.ts) by resolving the engine's own probes and asking this table
 * which reading each probe is, so a reading and its claim cannot drift.
 * `parts` is the value's arbitrary split (vocabulary/arbitrary.ts), taken once
 * in `readingOf`; null for a named value.
 */
type ValueReading = (
	value: string,
	snapshot: CompilationSnapshot,
	parts: ArbitraryParts | null,
) => Reading | null;

/**
 * A root's own reading, unless an arbitrary value carries a `/modifier`.
 *
 * A `/modifier` past an arbitrary value is an alpha, and an alpha lands on a
 * color — `border-[#fff]/50` is a translucent border color, and
 * `border-[length:1px]/7` is a width with an alpha, which is no declaration at
 * all and is what the engine emits for it. So a family's own reading claims
 * nothing for such a value while its color reading claims the color.
 */
function own(reading: Reading, parts: ArbitraryParts | null): Reading | null {
	return parts !== null && parts.modifier !== null ? null : reading;
}

/** A test of a named value. */
type ValueTest = (value: string, snapshot: CompilationSnapshot) => boolean;

const isNamedColor: ValueTest = (value, snapshot) => isColorValue(value, null, snapshot.colorNames);

/**
 * A colour-or-width root — border and its sides, outline, stroke, decoration,
 * the rings — read as its row reads it (vocabulary/own-value.ts): an
 * arbitrary value is the colour or the root's own as `arbitraryRole` tells them
 * apart, and a named value is asked the colour and the ladder's step in the
 * row's order, and guessed when it is neither (`otherwise`): with no theme,
 * `border-accent` is a width.
 */
function colorOrOwn(spec: ColorOrOwnRoot): ValueReading {
	return (value, snapshot, parts) => {
		const role =
			parts === null
				? namedColorOrOwn(spec, value, (named) => isNamedColor(named, snapshot))
				: arbitraryRole(parts, spec.own);
		if (role === "color") return "color";
		return role === "own" ? own(spec.reading, parts) : null;
	};
}

/**
 * A family whose arbitrary value is only ever a color, with no value of its
 * own (`none`, vocabulary/own-value.ts). A value that is not a color is not a value it has —
 * `accent-[50%]` and `bg-[3px]` compile to nothing — and `arbitraryRole` is the
 * resolvers' own gate, so the claim follows the emitted rule by construction.
 */
const colorOnly: ValueReading = (_value, _snapshot, parts) =>
	parts === null || arbitraryRole(parts, "none") === "color" ? "color" : null;

/**
 * The shadow families: a whole shadow, or its color. A shadow has no arbitrary
 * value type to infer, so the split is "does this read as a color"
 * (`any`, vocabulary/own-value.ts) — `shadow-[red]` is the color and `shadow-[0_0_2px_red]`
 * the shadow, where Tailwind 4.3.3 draws the same line. A named value is the
 * colour when it names one. Their own value takes an alpha, because it has a
 * color of its own for the alpha to reach.
 *
 * `hasInitial` opts a family into `*-initial`, which resets the color var and
 * nothing else — on exactly box, inset and text shadow. Adding `initial` to the
 * colour names instead would invent `ring-initial` and `bg-initial`.
 */
function colorOrShadow(hasInitial: boolean): ValueReading {
	return (value, snapshot, parts) => {
		const color =
			parts === null
				? (hasInitial && value === "initial") || isNamedColor(value, snapshot)
				: arbitraryRole(parts, "any") === "color";
		return color ? "color" : "value";
	};
}

/**
 * A mask gradient stop: a position, or the stop's color. A stop position takes
 * no alpha, and the resolver refuses every value that carries a `/modifier`
 * (utilities/effects/masks.ts): the class is the stop's color at that alpha, or
 * nothing when the value does not read as a color. A custom property is the
 * position's, as Tailwind reads it, so `mask-linear-from-(--x)/50` is nothing:
 * a value that reads as a colour is the stop's colour, and anything else is the
 * stop's own (`any`, vocabulary/own-value.ts), as the engine's colour target
 * reads it.
 */
const maskStop: ValueReading = (value, _snapshot, parts) => {
	if (parts !== null && parts.modifier !== null) {
		return arbitraryRole(parts, "any") === "color" ? "color" : null;
	}
	return isMaskStopPositionValue(value, parts) ? "position" : "color";
};

/** A gradient stop: its position, or its color. */
const gradientStop: ValueReading = (value, _snapshot, parts) =>
	isGradientPositionValue(value, parts) ? own("position", parts) : "color";

/** The outer ring as every colour-or-width root reads, before its `inset` keyword. */
const ringReading = colorOrOwn(COLOR_OR_OWN_ROOTS.ring);

/** The roots with more than one reading, and how each tells them apart. */
const READINGS: Readonly<Record<string, ValueReading>> = {
	...Object.fromEntries(MASK_STOP_ROOTS.map((root) => [root, maskStop])),
	// mask-radial-[<size>] sets the size var; mask-radial-[<value>] is a full image.
	"mask-radial": (_value, _snapshot, parts) =>
		own(isMaskRadialSizeValue(parts) ? "size" : "image", parts),
	// A theme size is a size and its leading; an arbitrary length is a size, and
	// its leading too only when a `/line-height` modifier gives one. Anything else
	// is the colour, which takes an alpha.
	text: (value, snapshot, parts) => {
		const base = beforeModifier(value);
		if (parts === null && snapshot.textSizes.has(base)) return "size";
		if (parts === null || arbitraryRole(parts, NON_COLOR_TYPES.text) === "color") return "color";
		return base === value ? "font-size" : "size";
	},
	// Font-stack-shaped arbitraries (font-[Georgia,_serif]) are the family,
	// everything else a weight; neither takes a `/modifier`.
	font: (value, snapshot, parts) =>
		own(
			(parts === null ? snapshot.fontFamilies.has(value) : isFontFamilyValue(parts))
				? "family"
				: "weight",
			parts,
		),
	...Object.fromEntries(
		Object.entries(COLOR_OR_OWN_ROOTS).map(([root, spec]) => [root, colorOrOwn(spec)]),
	),
	// Image-first: an image-shaped value is never a colour (`bg-[url(#x)]` has a
	// `#` in it).
	bg: (value, snapshot, parts) =>
		isImageValue(parts) ? "image" : colorOnly(value, snapshot, parts),
	shadow: colorOrShadow(true),
	"inset-shadow": colorOrShadow(true),
	"text-shadow": colorOrShadow(true),
	"drop-shadow": colorOrShadow(false),
	// `ring-inset` is the outer ring's flag, asked only after the colour, so a
	// project's `@color { inset: … }` keeps it a colour.
	ring: (value, snapshot, parts) => {
		const reading = ringReading(value, snapshot, parts);
		return reading === "width" && parts === null && value === "inset" ? "inset" : reading;
	},
	accent: colorOnly,
	caret: colorOnly,
	fill: colorOnly,
	placeholder: colorOnly,
	divide: colorOnly,
	"scrollbar-thumb": colorOnly,
	"scrollbar-track": colorOnly,
	from: gradientStop,
	via: gradientStop,
	to: gradientStop,
};

/**
 * The reading of `name` under its root, or null for no reading. The bare root
 * and a `<root>/<modifier>` have a reading of their own on every root, because
 * what they emit is not what a value does: `ring` is a 1px ring, `shadow/20` the
 * theme's default shadow at 20%. Everything else is the root's own reading — or,
 * where a `/modifier` is the interpolation method rather than an alpha, its value
 * reading whatever it carries.
 */
export function readingOf(
	name: string,
	root: string,
	snapshot: CompilationSnapshot,
): Reading | null {
	if (name.length === root.length) return "bare";
	if (name.charCodeAt(root.length) === CC_SLASH) return "slash";
	const value = name.slice(root.length + 1);
	if (value === "") return "bare";
	const reading = READINGS[root];
	const parts = arbitraryParts(value);
	if (reading !== undefined) return reading(value, snapshot, parts);
	return acceptsValueModifier(root) ? "value" : own("value", parts);
}

// ---------------------------------------------------------------------------
// Claims
// ---------------------------------------------------------------------------

/** The answer for a name no table holds: the tables store the other two. */
const NONE: Claim = Object.freeze({ kind: "none" });

/**
 * The project's claim for the static `@utility` named exactly `name`, or for the
 * name a `/modifier` was written past: `inset-shadow-sm/50`, the preset's shadow
 * size at 50% alpha, resolves the utility and changes what it emits, not which
 * properties, so the two conflict.
 *
 * `Object.hasOwn` rather than a bare lookup: the table is built from user keys on
 * a normal prototype, so `constructor` and `__proto__` would otherwise match.
 */
function customStaticClaim(name: string, snapshot: CompilationSnapshot): Claim {
	const table = snapshot.customStaticProps;
	if (Object.hasOwn(table, name)) return table[name];
	const base = beforeModifier(name);
	return Object.hasOwn(table, base) ? table[base] : NONE;
}

/**
 * The project's claim for `name` under its functional roots (`@utility
 * name-*`), longest root first — the longest root owns the name in the engine
 * too, so a shorter custom root never gets to answer for it: a deferring root
 * is the answer, not a reason to try the next one.
 */
function customFunctionalClaim(name: string, snapshot: CompilationSnapshot): Claim {
	for (const [root, claim] of snapshot.customFunctionalProps) {
		if (name.length <= root.length) continue;
		if (!name.startsWith(root) || name.charCodeAt(root.length) !== CC_HYPHEN) continue;
		return claim;
	}
	return NONE;
}

/**
 * The built-in root's claim for `name`: the longest root the name begins with,
 * which is the root the engine dispatches it to (vocabulary/roots.ts), and the
 * reading its value is. `[]` for a class the root compiles to no rule, and when
 * no root answers. A `/` straight after a root that takes no modifier with no
 * value in front of it is no class: the root owns the name, so `gap-x/20` claims
 * nothing rather than being handed to `gap`. A value `hint`ed with a reading the
 * root does not have compiles to no rule, as it does in the engine.
 */
function builtinRootClaim(
	name: string,
	hint: string | null,
	snapshot: CompilationSnapshot,
): readonly string[] {
	const root = longestRoot(name);
	if (root === null) return NO_PROPS;
	if (name.charCodeAt(root.length) === CC_SLASH && !acceptsBareModifier(root)) return NO_PROPS;
	if (!takesHint(root, hint)) return NO_PROPS;
	const claims = PREFIX_CLAIMS[root];
	if (claims === undefined) return NO_PROPS;
	const reading = readingOf(name, root, snapshot);
	return (reading === null ? undefined : claims[reading]) ?? NO_PROPS;
}

// ---------------------------------------------------------------------------
// Resolution
// ---------------------------------------------------------------------------

/**
 * The CSS properties a class (without its variants or `!`) sets under
 * `snapshot`: `[]` when it sets none, because it compiles to no rule or nothing
 * answers the name. `ri()` passes such a class through either way.
 *
 * The tables are asked in the order the engine asks its resolvers: the
 * project's static names, the built-in static names, the project's functional
 * roots, the built-in roots. A custom root ranks below every exact name so a
 * functional `text-*` cannot claim `text-center`, and above the built-in roots
 * so it wins the family it declares. The sign is read once, here: a negative
 * class (`-mt-4`) claims the same properties as its positive form, so the two
 * conflict, but it walks a ladder of its own ({@link negativeClaim}).
 */
export function resolvePropsWith(
	written: string,
	snapshot: CompilationSnapshot,
): readonly string[] {
	// Cut as the parser cuts it (vocabulary/class-parts.ts). An arbitrary property
	// claims the property it names, and a physical class what its logical spelling
	// claims: the engine reads the name with the infix taken out, and only expands
	// what it emits.
	const cut = cutUtility(written);
	if (cut.kind === "property") return [cut.property];
	const { name, negative } = cut;

	// An arbitrary value no family has a reading for — hinted with a type that does
	// not exist (`border-[foo:bar]`) or closing over no value at all (`text-[]`) —
	// resolves to no rule in the engine (utilities/index.ts), so nothing is claimed
	// for it here either. Asked before the custom tables, because the engine asks
	// it before any `@utility` too.
	const head = headOf(negative ? `-${name}` : name);
	if (isUnreadable(head)) return NO_PROPS;

	return negative
		? negativeClaim(name, head.hint, snapshot)
		: positiveClaim(name, head.hint, snapshot);
}

/** What an unsigned class `name` claims: the four tables, top to bottom. */
function positiveClaim(
	name: string,
	hint: string | null,
	snapshot: CompilationSnapshot,
): readonly string[] {
	// The project's own static names.
	const custom = customStaticClaim(name, snapshot);
	if (custom.kind === "props") return custom.props;

	// Built-in static match (null-prototype table — bare lookup is safe).
	const builtin = BUILTIN_STATIC_PROPS[name];
	if (builtin !== undefined) return builtin;

	// The project's functional roots, unless the class has an `@utility` static
	// of its own that deferred: an exact static beats every root in the engine's
	// matcher (utilities/custom.ts), so what stands under it is the built-in, not
	// another project root. A deferring root declares nothing at the root either,
	// so the class keeps the built-in family's claim.
	if (custom.kind === "none") {
		const functional = customFunctionalClaim(name, snapshot);
		if (functional.kind === "props") return functional.props;
	}

	return builtinRootClaim(name, hint, snapshot);
}

/**
 * What the negative class `-name` claims. It never reaches the project's
 * functional roots: the engine's matcher refuses a negated class a functional
 * root outright (utilities/custom.ts), so `@utility inset-* { gap: var(--value) }`
 * leaves `-inset-4` to the built-in negative inset.
 */
function negativeClaim(
	name: string,
	hint: string | null,
	snapshot: CompilationSnapshot,
): readonly string[] {
	// The project's own static names in the signed spelling first. A project can
	// write the sign into the name it declares — `@utility -mt-4` names the class
	// `-mt-4`, which the engine's custom index matches whatever the sign table
	// says (utilities/custom-index.ts) — so that spelling is read before the sign
	// is read at all, and nothing below speaks for a name it answers: it is not a
	// negation of anything.
	const signed = customStaticClaim(`-${name}`, snapshot);
	if (signed.kind === "props") return signed.props;
	if (signed.kind === "none") {
		// The sign is decided by the same table the engine reads before any
		// resolver is consulted (vocabulary/roots.ts): a root with no negative
		// meaning rejects the class, so nothing is emitted and the merge claims
		// nothing, and `ri("w-4 -w-4")` keeps the class that styles the element. It
		// decides the unsigned name a project's own `@utility` could answer under
		// too, so `@utility absolute { outline: 0 }` claims nothing for `-absolute`.
		if (!acceptsNegative(name)) return NO_PROPS;
		// The same names without the sign, which is how `@utility inset-auto`
		// answers `-inset-auto` in the engine too.
		const unsigned = customStaticClaim(name, snapshot);
		if (unsigned.kind === "props") return unsigned.props;
	}

	// A negative spelling the built-in resolvers refuse: the root negates, so the
	// sign table admitted the class, but this value form has no negative and
	// compiles to no rule — `-inset-auto`, `-order-first`, `-zoom-in`. Which value
	// forms those are is the resolvers' answer, and the resolvers do not ship to
	// the browser, so it is carried in the generated table beside the claims.
	//
	// Asked after the project's own static names, so a `@utility inset-auto` that
	// does emit still claims what it declares, and before the built-ins, because
	// `zoom-in` is a built-in static and `-inset-auto` a built-in root form. A
	// static that defers (a body with nothing at the root, so the built-in rule
	// stands under it) falls through to here — the built-ins have no rule under
	// `-inset-auto`, so the claim that follows the sign is nothing, not `inset`.
	if (NAMES_WITH_NO_NEGATIVE.has(name)) return NO_PROPS;

	// Built-in static match (null-prototype table — bare lookup is safe).
	return BUILTIN_STATIC_PROPS[name] ?? builtinRootClaim(name, hint, snapshot);
}
