/**
 * What one utility class emits, asked the way the compiler asks it.
 *
 * Every production caller resolves a class by parsing it first and handing the
 * parse to `resolveUtility` — the engine for a class in markup, the
 * `@apply` expansion, the class enumeration. A test that builds the request by
 * hand (`{ utility: "bg-info-200", value: null, negative: false }`) skips the
 * parser, its shorthands and the arbitrary-property and `-physical-` handling,
 * and depends on how the resolver happens to join a request back together. This
 * is the one place a test reaches the resolution entry, so a change to it is a
 * change here.
 */

import type { ResolvedTheme } from "../../src/theme/resolved-theme.js";
import type { CSSDeclaration, UtilityResult } from "../../src/utilities/result.js";
import { type ResolvePolicy, resolveUtility } from "../../src/utilities/index.js";
import { parseUtility } from "../../src/utilities/parser.js";
import { type Heard, heard, quiet } from "./diagnostics.js";
import { defaultTheme } from "./theme.js";
import { collect } from "../../src/report.js";

/** What resolving one utility class gave: its declarations, and every warning it raised. */
export interface ResolvedUtility extends Heard {
	/**
	 * What the class sets, property → value, in the order it sets them; a value
	 * marked `!important` reads `<value> !important`. Null when nothing answers
	 * the class. Covers the top-level declarations only: nested blocks and a
	 * nested selector are on {@link result}. A property set twice keeps its last
	 * value here and both in {@link declarations}.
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
	theme: ResolvedTheme = defaultTheme(),
	policy?: ResolvePolicy,
): ResolvedUtility {
	const parsed = parseUtility(cls);
	if (parsed.variants.length > 0 || parsed.important) {
		throw new Error(
			`resolveClass() reads one utility; "${cls}" carries a variant or "!", which the compiler applies. Use compileClasses().`,
		);
	}
	const warnings = collect();
	const result = resolveUtility(parsed, theme, warnings, policy);
	const declarations = result?.declarations ?? [];
	return {
		decls: result === null ? null : declarationRecord(declarations),
		order: declarations.map((declaration) => declaration.property),
		declarations,
		result,
		...heard(warnings),
	};
}

function declarationRecord(declarations: readonly CSSDeclaration[]): Record<string, string> {
	const record: Record<string, string> = {};
	for (const { property, value, important } of declarations) {
		record[property] = important ? `${value} !important` : value;
	}
	return record;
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
	theme: ResolvedTheme = defaultTheme(),
): Readonly<Record<string, string>> | null {
	const resolved = resolveClass(cls, theme);
	return quiet(`declsOf("${cls}")`, "resolveClass()", resolved, resolved.decls);
}
