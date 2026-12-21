/**
 * "This variant writes this selector or at-rule", as a table: each row a class
 * and a piece of the one rule it compiles to, run the way `merges()` runs a
 * merge table (helpers/engine/merge.ts).
 *
 * Each row is a test named `cls writes text`. A class listed twice under one
 * theme, in one family or across two, fails the suite as it is collected: the
 * second row tests nothing the first does not. So a suite makes one call, its
 * themed families in it, or the check sees only part of the suite.
 */

import { describe, expect } from "vitest";
import { rows } from "../helpers/kit/rows.js";
import { compiledRuleText } from "../helpers/engine/rules.js";
import type { ThemeSource } from "../helpers/engine/theme.js";

/** A class, and text the one rule it compiles to holds: a selector, an at-rule, or a piece of either. */
export type Writes = readonly [cls: string, text: string];

/**
 * A family of rows: compiled under the theme {@link writes} is handed, or under
 * a theme of its own — the CSS that declares it, `""` for none.
 */
export type WritesFamily =
	| readonly Writes[]
	| { readonly theme: ThemeSource; readonly rows: readonly Writes[] };

/**
 * One test per row of `families`, each family a block of its own: the one rule
 * the row's class compiles to under the family's theme, or `theme`, holds the
 * row's text. A class that warns or compiles to no rule fails
 * (`compiledRuleText`).
 */
export function writes(
	families: Readonly<Record<string, WritesFamily>>,
	theme: ThemeSource = "",
): void {
	const runs = Object.entries(families).map(([family, entry]) =>
		"rows" in entry
			? { family, theme: entry.theme, table: entry.rows }
			: { family, theme, table: entry },
	);
	const listed = new Map<ThemeSource, Map<string, string>>();
	const twice: string[] = [];
	for (const { family, theme: under, table } of runs) {
		const listedIn = listed.get(under) ?? new Map<string, string>();
		listed.set(under, listedIn);
		for (const [cls] of table) {
			const first = listedIn.get(cls);
			if (first === undefined) listedIn.set(cls, family);
			else twice.push(`${cls} in ${first} and ${family}`);
		}
	}
	if (twice.length > 0) {
		throw new Error(`a writes table lists ${twice.join("; ")}: one row per class`);
	}
	for (const { family, theme: under, table } of runs) {
		describe(family, () => {
			rows(
				table.map(([cls, text]) => [`${cls} writes ${text}`, [cls, text]] as const),
				(_name, [cls, text]) => expect(compiledRuleText(cls, under)).toContain(text),
			);
		});
	}
}
