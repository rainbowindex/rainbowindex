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
import { colorInto } from "./color.js";
import { overBuiltIn, resolveCustomUtility } from "./custom.js";
import {
	type ClassReading,
	contextAt,
	type UtilityContext,
	type UtilityResolver,
} from "./context.js";
import type { CSSDeclaration, UtilityResult } from "./result.js";
import { ladder } from "./ladder.js";
import type { UtilityRequest } from "./parser.js";
import type { ParsedUtility } from "./result.js";
import { ROOT_GROUPS } from "./roots/index.js";
import { colorOf, PARENT, type RootGroup, type RowReading, STATIC } from "./roots/types.js";
import type { ColorTarget } from "./color.js";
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
	 * a root that takes a modifier with no value (vocabulary/roots.ts).
	 */
	readonly slashed: boolean;
}

/** A row's reading as the dispatch holds it: a ladder or a colour made a resolver. */
type HeldReading = UtilityResolver | typeof STATIC | typeof PARENT;

/**
 * The resolver a row's ladder or colour reading stands for: its ladder,
 * reading an arbitrary value only when it is the row's own value beside its
 * colour, or its colour, written where the row says.
 */
function heldReading(reading: RowReading, color: ColorTarget | null): HeldReading {
	if (typeof reading !== "object") return reading;
	if ("color" in reading) return colorInto(reading.color);
	return ladder(reading.ladder, color?.own);
}

function buildDispatch(
	groups: readonly RootGroup[],
): ReadonlyMap<string, readonly DispatchEntry[]> {
	const own = new Map<string, readonly HeldReading[]>();
	for (const group of groups) {
		const { roots, resolvers } = group;
		// The static lookup is asked first on a root whose row does not place it.
		const list: readonly RowReading[] = resolvers.includes(STATIC)
			? resolvers
			: [STATIC, ...resolvers];
		const color = colorOf(group);
		const held = list.map((reading) => heldReading(reading, color));
		for (const root of roots) own.set(root, held);
	}
	// A row that reads its first segment's row (PARENT) takes that row's own
	// readings at that position, read against the segment. The static lookup is
	// left out of them: it reads the whole name, which the row already asked once.
	// Built once here, so a class never unions two lists.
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
	 * entry per theme (engine/custom-claims.ts, directives/shadow-checks.ts).
	 */
	readonly builtinsOnly?: boolean;
	/**
	 * The custom utilities whose bodies are applying this class, outermost
	 * first: the `@apply` cycle guard (utilities/custom.ts). Empty for a class
	 * nothing applies.
	 */
	readonly applying?: readonly string[];
}

const DEFAULT_POLICY: ResolvePolicy = {};

/**
 * Resolve a class against a theme — the one entry every surface resolves a
 * class through: a class in markup, a stylesheet `@apply`, an `@apply` in a
 * custom utility's body, the compile pipeline and enumeration.
 *
 * An arbitrary property (`[color:red]`) is its own declaration. Any other
 * class is answered by the custom `@utility` that claims it, or the built-in
 * reading. A class written with `-physical-` then has its logical properties
 * written as the physical ones. Null for a class nothing answers.
 *
 * What resolving the class finds — a cut `@apply` cycle, a `full` that is
 * almost never meant, a fluid size with no step below — is reported to
 * `report`, every code the same way.
 *
 * A result nothing here changes is returned as it is, not copied: a custom
 * body's answer is read by identity (utilities/custom.ts, `EMPTIED_BY_A_CUT`).
 */
export function resolveUtility(
	request: ResolveRequest,
	theme: ResolvedTheme,
	report: Report,
	policy: ResolvePolicy = DEFAULT_POLICY,
): UtilityResult | null {
	const arbitrary = request.arbitraryProperty;
	const result: UtilityResult | null = arbitrary
		? { declarations: [{ property: arbitrary.property, value: arbitrary.value }], nested: [] }
		: resolveWith(request, theme, report, policy);
	if (result === null || !request.physical) return result;
	// A result with no logical property to expand comes back as it is, the way
	// a custom body's answer is read (utilities/custom.ts).
	const declarations = expandPhysicalProperties(result.declarations);
	return declarations === result.declarations ? result : { ...result, declarations };
}

function resolveWith(
	request: UtilityRequest,
	theme: ResolvedTheme,
	report: Report,
	policy: ResolvePolicy,
): UtilityResult | null {
	const { name: full, value, negative, parts } = request;
	const head = parts ?? headOf(value ?? "");
	const reading: ClassReading = { full, negative, theme, report, split: { value, parts } };
	// A value no family has a reading for is decided once, here, for every family:
	// a hint naming no type has asked for a reading nothing has, and an empty
	// arbitrary value names nothing to read. So no family passes a bad hint to its
	// own slot unchecked — `border-[foo:bar]` and `p-[foo:bar]` are nothing, not
	// `border-width: foo:bar` and `padding: foo:bar`. `ri()` reads the same answer
	// from the same place (merge/resolve.ts), so nothing is claimed for a class
	// nothing emits.
	if (isUnreadable(head)) return null;
	// The sign is decided once, here, for every built-in reading: a root with no
	// negative meaning refuses the class here, so no generator has to remember
	// to. `-flex`, `-bg-red-500` and `-w-4` are nothing, and so is every built-in
	// reading under them.
	//
	// A project can also write the sign into the name it declares — `@utility
	// -mt-4` names the class `-mt-4`, as Tailwind reads it — and that name is not
	// a negation of anything. Which spellings of a signed class a custom utility
	// may answer is the custom index's to say (custom-index.ts), in one place.
	const builtIn = () => resolveBuiltIn(reading, head.hint);
	// A custom `@utility` is asked first, so a project owns the family it
	// declares: `@utility flex-* { gap: var(--value) }` answers `flex-2`, and
	// `@utility flex-2` answers that one class. This is the order the merge
	// layer ranks the same tables in (merge/resolve.ts), and the two must not
	// disagree — `ri()` dropping a class over a property the emitted rule does
	// not set is a wrong answer nothing downstream can correct.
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
		policy.builtinsOnly === true || theme.customUtilities.length === 0
			? null
			: resolveCustomUtility(request, {
					theme,
					applying: policy.applying ?? [],
					resolve: resolveUtility,
					report,
				});
	return custom === null ? builtIn() : overBuiltIn(custom, builtIn);
}

/**
 * The built-in reading of a class — the answer for a name no custom `@utility`
 * claims, and the base a nested-only custom body stacks onto.
 *
 * The resolvers registered for the longest root the name begins with are asked
 * in order (vocabulary/roots.ts, utilities/roots/). The name decides the root,
 * not where a caller split it into utility and value, so a request for the
 * utility `text` with the value `shadow-sm` reaches text-shadow the way the
 * parser's own split does. A name with no root reads the static lookup
 * alone ({@link ROOTLESS}).
 */
function resolveBuiltIn(reading: ClassReading, hint: string | null): UtilityResult | null {
	const { full, negative } = reading;
	const root = longestRoot(full);
	const rooted = root === null ? undefined : PREFIX_DISPATCH.get(root);
	// A hint asks for one of the root's readings, and a root that has no such
	// reading answers nothing — decided here, from its row, for every family
	// (vocabulary/roots.ts). `ri()` reads the same answer.
	if (root !== null && rooted !== undefined && !takesHint(root, hint)) return null;
	const entries = rooted ?? ROOTLESS;
	// Whether a class reaches a reading — its sign, a `<root>/<modifier>` with
	// no value — is settled per entry when the dispatch is built.
	const slash = root !== null && full.charCodeAt(root.length) === CC_SLASH;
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

/** Expand logical CSS properties to their physical equivalents — the `-physical-` infix. */
function expandPhysicalProperties(declarations: CSSDeclaration[]): CSSDeclaration[] {
	const expanded: CSSDeclaration[] = [];
	let changed = false;
	for (const decl of declarations) {
		const physical = LOGICAL_TO_PHYSICAL[decl.property];
		if (!physical) {
			expanded.push(decl);
			continue;
		}
		changed = true;
		for (const property of physical) expanded.push({ ...decl, property });
	}
	return changed ? expanded : declarations;
}
