/**
 * The check two directives run on their aliases once every directive has
 * merged — `@color { accent: brand; }`, `@shadow { soft: shadow-md; }`: the
 * name an alias reads has to be defined, and the chain it starts must end.
 * Each directive keeps its own codes and sentences; the order of the two
 * questions, and that an alias failing the first is not asked the second, is
 * this one function's.
 */

import type { Diagnostic } from "../diagnostics.js";

/** What an alias check asks of a theme, and what it says when the answer is no. */
export interface AliasCheck {
	/** Whether the name an alias reads is defined. */
	readonly defined: (target: string) => boolean;
	/** Whether the chain the alias `name` starts never ends. */
	readonly circular: (name: string) => boolean;
	readonly missing: (name: string, target: string) => Diagnostic;
	readonly cycle: (name: string, target: string) => Diagnostic;
}

/**
 * Check every alias, `name → target`, in order, saying what is wrong with one
 * through `report`, under its name. Returns the aliases that resolve: those a
 * finish may write out.
 */
export function checkAliases(
	aliases: Iterable<readonly [name: string, target: string]>,
	check: AliasCheck,
	report: (name: string, found: Diagnostic) => void,
): Array<readonly [name: string, target: string]> {
	const resolved: Array<readonly [string, string]> = [];
	for (const [name, target] of aliases) {
		if (!check.defined(target)) report(name, check.missing(name, target));
		else if (check.circular(name)) report(name, check.cycle(name, target));
		else resolved.push([name, target]);
	}
	return resolved;
}
