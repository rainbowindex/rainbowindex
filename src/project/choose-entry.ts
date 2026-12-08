/**
 * Which of the stylesheets a lookup found is the project's entry: the set-level
 * half of the entry model, over the relations project/entry-kind.ts reads per
 * stylesheet, so the lookup and a host asking over its own files choose by one
 * rule (docs/cli.md#css-input-auto-detection). IO-free.
 */

import { showsATheme, themeCoveredBy } from "./entry-kind.js";
import type { EntryRelation } from "./stylesheet.js";

/** Which of a set of stylesheets is the entry, and which others are entries too. */
export interface RankedEntries {
	/** The entry, or `null` for an empty set. */
	readonly entry: string | null;
	/** RI-1619's subject, where the set shows a theme: empty for a project with one entry. */
	readonly others: readonly string[];
}

/**
 * The entry among `found` — every stylesheet that {@link reachesATheme}, in the
 * caller's preference order. Order decides only between unrelated files; first a
 * **consumer** (covered by a stand-alone stylesheet it imports,
 * {@link themeCoveredBy}) and a **partial** (imported by a non-consumer) are
 * excluded. The consumer pass runs first and the partial pass ignores its
 * members, or the two cancel out on `a-card.css` importing `zz-theme.css`.
 *
 * The consumed file has to stand alone (rules, or `@import "rainbowindex"`)
 * because its own rules are emitted where its `@import` stands, above the
 * importer's generated block: a file with rules is only right as the entry, or
 * its `h1` lands before the preflight that resets it. A bag of tokens loses to
 * its importer — the file an app links, and under Vite the only one compiled.
 * So a rule added to a token file off the candidate paths makes it the entry;
 * `__tests__/project/entry/model.test.ts` holds both shapes.
 *
 * Candidates importing in a circle leave no survivor (RI-1042's subject), and
 * two survivors are two entries: either way the first is answered, and the rest
 * are `others`. A guess (an `@import` nothing opened) is chosen from only when no
 * stylesheet of `found` shows a theme; whether the lookup may stop at one is
 * {@link settlesProjectEntry}'s to say. Pure.
 */
export function rankEntries(found: ReadonlyMap<string, EntryRelation>): RankedEntries {
	const facts = [...found].filter(([, sheet]) => showsATheme(sheet));
	const set = facts.length > 0 ? new Map(facts) : found;
	const { consumers, entries } = survivors(set);
	const paths = [...set.keys()];
	return {
		entry: entries[0] ?? paths.find((path) => !consumers.has(path)) ?? paths[0] ?? null,
		others: facts.length > 0 ? entries.slice(1) : [],
	};
}

/** {@link rankEntries}' exclusions over one set: its consumers, and the entries left. */
function survivors(set: ReadonlyMap<string, EntryRelation>): {
	consumers: ReadonlySet<string>;
	entries: string[];
} {
	const consumers = new Set<string>();
	for (const [path, sheet] of set) {
		for (const other of sheet.imported) {
			const holder = other === path ? undefined : set.get(other);
			if (holder === undefined || !holder.standsAlone) continue;
			if (themeCoveredBy(path, sheet, { path: other, imported: holder.imported })) {
				consumers.add(path);
				break;
			}
		}
	}
	const assembled = new Set<string>();
	for (const [path, sheet] of set) {
		if (consumers.has(path)) continue;
		for (const other of sheet.imported) if (other !== path) assembled.add(other);
	}
	const entries = [...set.keys()].filter((path) => !consumers.has(path) && !assembled.has(path));
	return { consumers, entries };
}

/**
 * RI-1619's subject beside a named entry (`--css`, `css`): the entries of
 * `found` in their own right — neither partial nor consumer — holding something
 * `named` does not cover ({@link themeCoveredBy}). A stylesheet that shows no
 * theme, and `named` itself, are always covered. The shape: an entry naming
 * `@/styles/tokens.css` through an undeclared alias, whose token file is one
 * more entry that only this reports.
 */
export function entriesBeside(
	named: string,
	imported: readonly string[],
	found: ReadonlyMap<string, EntryRelation>,
): string[] {
	const scope = { path: named, imported };
	return survivors(found).entries.filter((path) => {
		const sheet = found.get(path);
		return sheet !== undefined && !themeCoveredBy(path, sheet, scope);
	});
}
