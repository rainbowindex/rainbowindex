/**
 * What one utility class emits, asked the way the compiler asks it.
 *
 * Every production caller resolves a class by parsing it first and handing the
 * parse to `resolveUtility` — the engine for a class in markup, the
 * `@apply` expansion, the class enumeration. A test that builds the request by
 * hand (`{ utility: "bg-info-200", value: null, negative: false }`) skips the
 * parser, its shorthands and the arbitrary-property and `-physical-` handling,
 * and depends on how the resolver happens to join a request back together. A
 * test whose subject is the request — how the dispatch reads one name split at
 * any dash — resolves the one it built through {@link resolveRequest}, which
 * reads the answer as a parse's is read. This is the one place a test reaches
 * the resolution entry, so a change to it is a change here.
 */

import type { Report } from "../../../src/report.js";
import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { contextAt, type UtilityContext } from "../../../src/utilities/context.js";
import { type ResolvePolicy, resolveUtility } from "../../../src/utilities/index.js";
import { parseUtility } from "../../../src/utilities/parser.js";
import type {
	CSSDeclaration,
	UtilityRequest,
	UtilityResult,
} from "../../../src/utilities/result.js";
import { type Heard, hearing, quiet } from "../kit/diagnostics.js";
import { shippedDefaults } from "./theme.js";

/** One declaration a class emits, `[property, value]`; an important one reads `<value> !important`. */
export type Emitted = readonly [property: string, value: string];

/** `declaration` as {@link Emitted} writes it. */
export const asEmitted = ({ property, value, important }: CSSDeclaration): Emitted => [
	property,
	important ? `${value} !important` : value,
];

/**
 * What resolving one utility class gave: its declarations, and every warning it
 * raised. The declarations are one list, {@link emitted}; the other fields are
 * read off it.
 */
export interface ResolvedUtility extends Heard {
	/**
	 * What the class sets, in the order it sets it, a property set twice listed
	 * twice. Null when nothing answers the class. Covers the top-level
	 * declarations only: nested blocks and a nested selector are on
	 * {@link result}.
	 */
	readonly emitted: readonly Emitted[] | null;
	/**
	 * {@link emitted} as a record, property → value: a property set twice keeps
	 * its last value here. Null when nothing answers the class.
	 */
	readonly decls: Readonly<Record<string, string>> | null;
	/** The properties set, in emission order, repeats kept. Empty when nothing answers. */
	readonly order: readonly string[];
	/** The top-level declarations as the resolver returned them. Empty when nothing answers. */
	readonly declarations: readonly CSSDeclaration[];
	/** The resolver's whole result, or null when nothing answers the class. */
	readonly result: UtilityResult | null;
}

/**
 * Resolve one utility class against `theme`: parsed, then resolved, as the
 * compiler does both. The warnings come back on the result rather than going
 * to the console, so a test sees every one of them.
 *
 * A variant or a trailing `!` is not the utility's to apply — the compiler
 * wraps and marks what the utility returns — so a class carrying either throws
 * here rather than quietly answering for the bare utility: compile it with
 * `compileClasses` (rules.ts) instead.
 *
 * `policy` is the resolver's own (`ResolvePolicy`), for a test of a caller that
 * asks with one — `{ builtinsOnly: true }`, as the custom-utility bodies do —
 * so such a test keeps the parse and the warnings rather than calling
 * `resolveUtility` with a discarding report.
 */
export function resolveClass(
	cls: string,
	theme: ResolvedTheme = shippedDefaults(),
	policy?: ResolvePolicy,
): ResolvedUtility {
	const parsed = parseUtility(cls);
	if (parsed.variants.length > 0 || parsed.important) {
		throw new Error(
			`resolveClass() reads one utility; "${cls}" carries a variant or "!", which the compiler applies. Use compileClasses().`,
		);
	}
	return resolveRequest(parsed, theme, policy);
}

/**
 * Resolve a request built by hand, as {@link resolveClass} resolves a parse:
 * for a test of how the dispatch reads one request whatever the parser would
 * make of the class — the same name split at another dash, say. Every warning
 * is on the result.
 */
export function resolveRequest(
	request: UtilityRequest,
	theme: ResolvedTheme = shippedDefaults(),
	policy?: ResolvePolicy,
): ResolvedUtility {
	const {
		value: result,
		warnings,
		codes,
	} = hearing((report) => resolveUtility(request, theme, report, policy));
	const emitted = result?.declarations.map(asEmitted) ?? null;
	return {
		emitted,
		decls: emitted && Object.fromEntries(emitted),
		order: emitted?.map(([property]) => property) ?? [],
		declarations: result?.declarations ?? [],
		result,
		warnings,
		codes,
	};
}

/**
 * What the dispatch hands a resolver on `root` for `cls`: the class parsed,
 * then cut at `root` (`contextAt`), as the dispatch cuts every class it reads.
 * For a test of one reading on a root no row registers — a ladder on `x`, say.
 * The reading says what it found to `report`: run it through `hearing`.
 */
export function resolverContext(
	cls: string,
	root: string,
	report: Report,
	theme: ResolvedTheme = shippedDefaults(),
): UtilityContext {
	return contextAt(root, { request: parseUtility(cls), theme, report });
}

/**
 * What `cls` sets, property → value (see {@link ResolvedUtility.decls}), or
 * null when nothing answers it. A class that warns throws: assert on the
 * warning through {@link resolveClass}, which returns it.
 *
 *     test.each([
 *     	["bg-info-200", { "background-color": "var(--color-info-200)" }],
 *     	["object-left-top", null],
 *     ])("%s", (cls, expected) => expect(declsOf(cls, theme)).toEqual(expected));
 */
export function declsOf(
	cls: string,
	theme: ResolvedTheme = shippedDefaults(),
): Readonly<Record<string, string>> | null {
	const resolved = resolveClass(cls, theme);
	return quiet(`declsOf("${cls}")`, "resolveClass()", resolved, resolved.decls);
}
