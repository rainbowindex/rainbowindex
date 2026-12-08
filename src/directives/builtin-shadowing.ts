/**
 * Whether a name the project declared took a class the built-ins answer:
 * RI-1032 for a custom `@utility`, RI-1124 for a scale entry.
 *
 * Both are probes — they ask the utility engine what a class emits with and
 * without the declaration — so both run on the finished theme, once every
 * directive has merged: whether a name was the built-ins' is a question only
 * the whole theme can answer (`p-4` is a built-in class, `p-zzz` is not). This
 * is the one module of the directive layer that reaches the utility engine.
 */

import { diagnostic } from "../diagnostics.js";
import { DISCARD } from "../report.js";
import type { CustomUtility, ResolvedTheme, WritableTheme } from "../theme/resolved-theme.js";
import { resolveUtility } from "../utilities/index.js";
import { parseUtility } from "../utilities/parser.js";
import type { UtilityResult } from "../utilities/result.js";
import { customUtilitySpellings } from "../utilities/custom-probes.js";
import type { DeclaredName, DirectiveClasses, DirectiveSpec, ReportAbout } from "./foundation.js";
import type { DirectiveType } from "./names.js";
import { DIRECTIVES } from "./registry.js";

/**
 * Whether two utility results emit the same rule: the same declarations, in
 * order, under the same nested selector. A custom body's nested blocks do not
 * enter into it — a body that declares nothing at the root replaces nothing
 * there, whatever it nests, and no built-in has any.
 */
function sameDeclarations(a: UtilityResult, b: UtilityResult): boolean {
	if (a.nestedSelector !== b.nestedSelector) return false;
	if (a.declarations.length !== b.declarations.length) return false;
	return a.declarations.every((declaration, i) => {
		const other = b.declarations[i];
		return (
			declaration.property === other.property &&
			declaration.value === other.value &&
			declaration.important === other.important
		);
	});
}

/**
 * Who answers `cls`: null when no built-in does under `builtins`, and otherwise
 * whether the built-in rule is what `theme` still emits. What a probe finds is
 * discarded: the class is compiled for real elsewhere if the markup uses it.
 */
function contest(
	cls: string,
	builtins: ResolvedTheme,
	theme: ResolvedTheme,
): { readonly builtinWon: boolean } | null {
	const parsed = parseUtility(cls);
	const builtin = resolveUtility(parsed, builtins, DISCARD, { builtinsOnly: true });
	if (builtin === null) return null;
	const actual = resolveUtility(parsed, theme, DISCARD);
	return { builtinWon: actual !== null && sameDeclarations(actual, builtin) };
}

/**
 * RI-1032: a custom `@utility` took a class the built-ins would have answered.
 * Informational — the custom utility wins, which is the documented model — but
 * it is worth one line, because from the symptom (`m-2` setting a colour and no
 * margin) nothing points back at the definition.
 *
 * Every name a project declares is kept, built-in or not: a project owns the
 * name it declares, which is the rule `resolveUtility` and `resolvePropsWith`
 * both already follow for every other name.
 *
 * One question, asked of every class a utility owns: does it still emit the
 * built-in rule it had? A static owns its one name. A functional root owns no
 * exact name — `flex`, `flex-row` and `flex-col` stay the statics they were — so
 * it is asked of the value spaces instead, and it answers yes for the root that
 * takes a whole built-in family: `@utility p-* { color: red }` leaves `p-4`,
 * `p-8` and `p-[3px]` setting a colour and no padding.
 *
 * Two shapes stay silent, because in each the built-in survives:
 *
 * - A body that declares nothing at the root (`@utility p-4 { &:hover { … } }`,
 *   `@utility flex-* { &:hover { … } }`). It replaces nothing at the root, so
 *   the built-in's declarations stand under its nested blocks — which is exactly
 *   what the comparison below reads.
 * - A name, or a family, the built-ins never answered (`card`, `min-h`,
 *   `p-zzz`, `@utility glow-*`). So is a body that emits what the built-in
 *   emitted: `@utility tab-* { tab-size: var(--value) }` shadows nothing.
 *
 * Which side actually won is asked, not assumed — the same way RI-1124 asks.
 */
export function warnShadowedCustomUtilities(theme: WritableTheme, about: ReportAbout): void {
	if (theme.customUtilities.length === 0) return;
	const reported = new Set<string>();
	for (const util of theme.customUtilities) {
		// A static and a functional root can share a name (`@utility glow` beside
		// `@utility glow-*`) and are two declarations, so the spelling keys the set.
		const spelled = util.functional ? `${util.name}-*` : util.name;
		if (reported.has(spelled)) continue;
		reported.add(spelled);
		if (!shadowsABuiltIn(util, theme)) continue;
		about(
			"utility",
			util.name,
			diagnostic(
				"RI-1032",
				util.functional
					? `@utility "${spelled}" shadows the built-in "${spelled}" family: every "${util.name}-<value>" class now emits your body instead. Rename the custom utility if you didn't mean to replace the family.`
					: `@utility "${spelled}" shadows the built-in "${spelled}" utility. That class now emits your body instead. Rename the custom utility if you didn't mean to replace it.`,
			),
		);
	}
}

/**
 * Whether any class `util` owns stopped emitting the built-in rule it had.
 *
 * The built-ins alone answer what the class emitted — a custom utility must not
 * be asked whether it shadows itself — asked of the theme itself, so every cache
 * the resolvers key by the theme object stays at one entry per theme. Every
 * other field is the finished theme's, so a name that resolves only through a
 * project scale (`p-gutter` under `@spacing`) is read as the built-in class it is.
 */
function shadowsABuiltIn(util: CustomUtility, theme: ResolvedTheme): boolean {
	return customUtilitySpellings(util.name, util.functional).some((cls) => {
		const contested = contest(cls, theme, theme);
		return contested !== null && !contested.builtinWon;
	});
}

/** A row whose names make classes: its directive, and the classes they make. */
interface NamedScale extends DirectiveClasses {
	readonly directive: DirectiveType;
}

/** The rows whose names make classes, in registry order: the order RI-1124 reports in. */
const NAMED_SCALES: readonly NamedScale[] = (
	Object.entries(DIRECTIVES) as Array<[DirectiveType, DirectiveSpec]>
).flatMap(([directive, { classes }]) => (classes === null ? [] : [{ directive, ...classes }]));

/**
 * RI-1124: warn when a named scale entry takes over a built-in class name —
 * `@rounded { full: 30px; }` replaces `rounded-full`. The consumer's value wins
 * (every named scale resolves theme-first), so this is a heads-up, not a
 * rejection: the risk is replacing a built-in you did not know was there.
 *
 * The built-in list is not hard-coded. The registries that describe parts of
 * it are not complete — WHOLE_NAMES misses `blur-none` — so one more would
 * drift the first time a generator gains a keyword. Instead this asks the generators
 * themselves: empty the scale under test, and anything that still resolves came
 * from a built-in rather than from the consumer. Overriding a *default token*
 * (`@color { red: … }`, `@blur { sm: … }`) stays quiet, because emptying the
 * scale removes those too.
 *
 * `declared` holds, per directive type, the names the consumer wrote: the
 * resolved scale also holds the shipped colours, and warning about those would
 * fire on every build for entries nobody typed. Filed about the name, the
 * warning spans the entry that declared it last (the resolver's `ReportAbout`),
 * so a `ri-disable-next-line` above that entry silences it.
 */
export function warnBuiltinShadows(
	theme: WritableTheme,
	declared: ReadonlyMap<DirectiveType, ReadonlyMap<string, DeclaredName>>,
	about: ReportAbout,
): void {
	for (const { field, directive, prefix, ownToken } of NAMED_SCALES) {
		const names = declared.get(directive);
		if (names === undefined || names.size === 0) continue;
		// A shadow theme: only a copy can hold an emptied scale.
		const builtins: ResolvedTheme = { ...theme, [field]: {} };
		for (const name of names.keys()) {
			if (!Object.hasOwn(theme[field], name) || ownToken?.(name)) continue;
			const contested = contest(`${prefix}-${name}`, builtins, theme);
			if (contested === null) continue;
			// Within a family the entry wins, because every named scale resolves
			// theme-first. Across families it does not: `blur-in` is an enter-animation
			// utility that merely shares the `blur-` prefix, and `@blur { in: … }`
			// cannot take it. A warning that misreports who won is worse than none.
			about(
				directive,
				name,
				diagnostic(
					"RI-1124",
					contested.builtinWon
						? `@${directive} "${name}" is shadowed by the built-in "${prefix}-${name}" utility, which belongs to another family and still wins, so your value never applies. Rename the entry.`
						: `@${directive} "${name}" replaces the built-in "${prefix}-${name}" utility. That class now uses your value. Rename the entry if you didn't mean to replace it.`,
				),
			);
		}
	}
}
