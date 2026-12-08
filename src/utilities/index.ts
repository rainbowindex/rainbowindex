/**
 * The dispatch: a class resolved against a theme — by the custom `@utility`
 * that claims it, or by the readings its registration row lists for its root —
 * and the entries that resolve one from outside the `@apply` graph.
 */

import { CC_SLASH } from "../chars.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import {
	acceptsBareModifier,
	firstSegment,
	longestRoot,
	negates,
	takesHint,
} from "../vocabulary/roots.js";
import { headOf, isUnreadable } from "../vocabulary/arbitrary.js";
import { LOGICAL_TO_PHYSICAL } from "../vocabulary/properties.js";
import type { Report } from "../report.js";
import {
	APPLY_ROOT,
	type ApplyPath,
	EMPTIED,
	type Outcome,
	overBuiltIn,
	resolveCustomUtility,
	settle,
} from "./custom.js";
import {
	type ClassReading,
	contextAt,
	type UtilityContext,
	type UtilityResolver,
} from "./context.js";
import {
	type CSSDeclaration,
	type ParsedUtility,
	single,
	type UtilityRequest,
	type UtilityResult,
} from "./result.js";
import { ROOT_GROUPS } from "./roots/index.js";
import { PARENT, type RootGroup, type SettledReading, STATIC } from "./roots/types.js";
import { lookupStatic } from "./statics.js";

/**
 * One reading on a root's list, settled when the dispatch is built: the
 * resolver, the root it reads its value against — its own, or its first
 * segment's where the row reads that segment's row — and whether it may see a
 * class at all, so the loop asks one question per entry.
 */
interface DispatchEntry {
	readonly read: UtilityResolver;
	readonly at: string;
	/**
	 * Whether it reads a class written with a leading `-`: when the root negates,
	 * and the segment it reads against does too — `-bg-linear` reads nothing of
	 * `bg` — and never for the static lookup, since no static carries a sign.
	 */
	readonly signed: boolean;
	/**
	 * Whether it reads `<root>/<modifier>` with no value between: a first
	 * segment's reading always does, reading the rest as a value of its own
	 * (`bg-linear/20` is the colour `linear` at 20%), and the root's own only on
	 * a root that takes a modifier with no value.
	 */
	readonly slashed: boolean;
}

/**
 * Every root's entries, in the order its row lists its readings. A row that
 * reads its first segment's row ({@link PARENT}) takes that row's own readings
 * at that position, read against the segment. The static lookup is left out of
 * them: it reads the whole name, which the row already asked once. Built once
 * here, so a class never unions two lists.
 */
function buildDispatch(
	groups: readonly RootGroup[],
): ReadonlyMap<string, readonly DispatchEntry[]> {
	const own = new Map<string, readonly SettledReading[]>();
	for (const { roots, readings } of groups) {
		for (const root of roots) own.set(root, readings);
	}
	const dispatch = new Map<string, readonly DispatchEntry[]>();
	for (const [root, readings] of own) {
		const signed = negates(root);
		const slashed = acceptsBareModifier(root);
		const entries: DispatchEntry[] = [];
		for (const reading of readings) {
			if (reading === STATIC) {
				entries.push({ read: lookupStatic, at: root, signed: false, slashed });
			} else if (reading === PARENT) {
				const segment = firstSegment(root);
				const parent = segment === root ? undefined : own.get(segment);
				if (parent === undefined) throw new Error(`"${root}" reads a first segment with no row.`);
				for (const inherited of parent) {
					if (inherited === STATIC || inherited === PARENT) continue;
					entries.push({
						read: inherited,
						at: segment,
						signed: signed && negates(segment),
						slashed: true,
					});
				}
			} else {
				entries.push({ read: reading, at: root, signed, slashed });
			}
		}
		dispatch.set(root, entries);
	}
	return dispatch;
}

/**
 * What a name no root registers reads: the static lookup alone, against no
 * root — `items-center` and `not-italic` are statics or nothing.
 */
const ROOTLESS: readonly DispatchEntry[] = [
	{ read: lookupStatic, at: "", signed: false, slashed: true },
];

/** Every registered root and the resolvers that read it, in probe order. */
export const PREFIX_DISPATCH: ReadonlyMap<string, readonly DispatchEntry[]> =
	buildDispatch(ROOT_GROUPS);

/** The entries `root` is read by. Every root the vocabulary finds has a row. */
function entriesOf(root: string): readonly DispatchEntry[] {
	const entries = PREFIX_DISPATCH.get(root);
	if (entries === undefined) {
		throw new Error(`"${root}" is a root the vocabulary lists and no row registers.`);
	}
	return entries;
}

/**
 * What resolving a class reads of it: the utility, value, sign and value's
 * split the parser made, the arbitrary property it states, and the `-physical-`
 * infix. A ParsedUtility is one ({@link UtilityRequest}).
 */
export type ResolveRequest = UtilityRequest & Pick<ParsedUtility, "arbitraryProperty" | "physical">;

/** How a class is resolved, past the class itself. */
export interface ResolvePolicy {
	/**
	 * Ask the built-ins alone, as if the theme declared no custom utility: what
	 * the built-ins answer for a class, asked of the theme the classes compile
	 * against, so every cache the resolvers key by the theme object holds one
	 * entry per theme.
	 */
	readonly builtinsOnly?: boolean;
}

const DEFAULT_POLICY: ResolvePolicy = {};

/** Where a class is resolved from: the built-ins alone ({@link ResolvePolicy.builtinsOnly}). */
const BUILTINS_ONLY: unique symbol = Symbol("built-ins only");

/**
 * Resolve a class against a theme — the entry every surface resolves a class
 * through: a class in markup, a stylesheet `@apply`, the compile pipeline and
 * enumeration. A class a custom utility's body applies is resolved inside the
 * `@apply` graph instead, through the same dispatch.
 *
 * An arbitrary property (`[color:red]`) is its own declaration. Any other
 * class is answered by the custom `@utility` that claims it, or the built-in
 * reading. A class written with `-physical-` then has its logical properties
 * written as the physical ones. Null for a class nothing answers.
 *
 * What resolving the class finds — a cut `@apply` cycle, a `full` that is
 * almost never meant, a fluid size with no step below — is reported to
 * `report`, every code the same way.
 */
export function resolveUtility(
	request: ResolveRequest,
	theme: ResolvedTheme,
	report: Report,
	policy: ResolvePolicy = DEFAULT_POLICY,
): UtilityResult | null {
	const from = policy.builtinsOnly === true ? BUILTINS_ONLY : APPLY_ROOT;
	return settle(resolveAt(request, theme, report, from));
}

/** {@link resolveUtility} at a point of the `@apply` graph, or from the built-ins alone. */
function resolveAt(
	request: ResolveRequest,
	theme: ResolvedTheme,
	report: Report,
	from: ApplyPath | typeof BUILTINS_ONLY,
): Outcome {
	const arbitrary = request.arbitraryProperty;
	const outcome = arbitrary
		? single(arbitrary.property, arbitrary.value)
		: resolveWith(request, theme, report, from);
	if (outcome === null || outcome === EMPTIED || !request.physical) return outcome;
	return { ...outcome, declarations: physicalDeclarations(outcome.declarations) };
}

function resolveWith(
	request: UtilityRequest,
	theme: ResolvedTheme,
	report: Report,
	from: ApplyPath | typeof BUILTINS_ONLY,
): Outcome {
	const head = request.parts ?? headOf(request.value ?? "");
	// A value no family has a reading for is decided once, here, for every family:
	// a hint naming no type has asked for a reading nothing has, and an empty
	// arbitrary value names nothing to read. So no family passes a bad hint to its
	// own slot unchecked — `border-[foo:bar]` and `p-[foo:bar]` are nothing, not
	// `border-width: foo:bar` and `padding: foo:bar`. `ri()` reads the same answer
	// from the same place, so nothing is claimed for a class nothing emits.
	if (isUnreadable(head)) return null;
	// The sign is decided once, here, for every built-in reading: a root with no
	// negative meaning refuses the class here, so no generator has to remember
	// to. `-flex`, `-bg-red-500` and `-w-4` are nothing, and so is every built-in
	// reading under them.
	//
	// A project can also write the sign into the name it declares — `@utility
	// -mt-4` names the class `-mt-4`, as Tailwind reads it — and that name is not
	// a negation of anything. Which spellings of a signed class a custom utility
	// may answer is the custom index's to say, in one place.
	const builtIn = () => resolveBuiltIn({ request, theme, report }, head.hint);
	// A custom `@utility` is asked first, so a project owns the family it
	// declares: `@utility flex-* { gap: var(--value) }` answers `flex-2`, and
	// `@utility flex-2` answers that one class. This is the order the merge
	// layer ranks the same tables in, and the two must not disagree — `ri()`
	// dropping a class over a property the emitted rule does not set is a wrong
	// answer nothing downstream can correct.
	//
	// The override is uniform: a custom *static* wins its exact name the same way
	// a custom *functional root* wins its family, so `@utility flex { gap: 1rem }`
	// answers `flex` just as `@utility p-4 { color: red }` answers `p-4`; RI-1032
	// reports the shadow. A functional root still cannot swallow a static of its
	// family: `parseUtility` keeps a static whole (`flex-row` is the utility, with
	// no value) and a functional root matches only a `root-<value>` split, so
	// `@utility flex-*` owns `flex-2` while `flex`, `flex-row` and `flex-col` stay
	// built-in.
	const custom =
		from === BUILTINS_ONLY || theme.customUtilities.length === 0
			? null
			: resolveCustomUtility(request, { theme, path: from, resolve: resolveAt, report });
	return custom === null ? builtIn() : overBuiltIn(custom, builtIn);
}

/**
 * The built-in reading of a class — the answer for a name no custom `@utility`
 * claims, and the base a nested-only custom body stacks onto.
 *
 * The resolvers registered for the longest root the name begins with are asked
 * in order. The name decides the root, not where a caller split it into
 * utility and value, so a request for the utility `text` with the value
 * `shadow-sm` reaches text-shadow the way the parser's own split does. A name
 * with no root reads the static lookup alone ({@link ROOTLESS}).
 */
function resolveBuiltIn(reading: ClassReading, hint: string | null): UtilityResult | null {
	const { name, negative } = reading.request;
	const root = longestRoot(name);
	// A hint asks for one of the root's readings, and a root that has no such
	// reading answers nothing — decided here, from its row, for every family.
	// `ri()` reads the same answer.
	if (root !== null && !takesHint(root, hint)) return null;
	const entries = root === null ? ROOTLESS : entriesOf(root);
	// Whether a class reaches a reading — its sign, a `/` straight after the
	// root — is settled per entry when the dispatch is built. Any `/` there,
	// modifier or not, as `ri()` gates it: a root that takes no modifier with no
	// value owns the name, so `fluid/` is no class rather than a value `/` its
	// reading reports on. Whether the cut value is a bare modifier, once a
	// reading sees it, is the context's (`contextAt`).
	const slash = root !== null && name.charCodeAt(root.length) === CC_SLASH;
	// Two roots at most read a class — its own and its first segment's — so the
	// value is cut once for each.
	const cut = new Map<string, UtilityContext>();
	for (const { read, at, signed, slashed } of entries) {
		if ((negative && !signed) || (slash && !slashed)) continue;
		let ctx = cut.get(at);
		if (ctx === undefined) {
			ctx = contextAt(at, reading);
			cut.set(at, ctx);
		}
		const result = read(ctx);
		if (result) return result;
	}
	return null;
}

/** Logical CSS properties written as their physical equivalents — the `-physical-` infix. */
function physicalDeclarations(declarations: readonly CSSDeclaration[]): CSSDeclaration[] {
	return declarations.flatMap((decl) => {
		const physical = LOGICAL_TO_PHYSICAL[decl.property];
		return physical ? physical.map((property) => ({ ...decl, property })) : [decl];
	});
}
