/**
 * What a module publishes of its own, read with the compiler's own parser and
 * the one classifier of export forms (`exportBindings`,
 * scripts/lib/ts-module.mjs), for the guards that ask which of a module's names
 * anything reads.
 */

import { exportBindings, parseModule } from "../../scripts/lib/ts-module.mjs";

/** What a module exports, values apart from types. */
export interface Exports {
	readonly values: string[];
	readonly types: string[];
}

/**
 * The names a module publishes of its own, each once, in source order, values
 * apart from types: its exported declarations, its `export { … }` lists with no
 * `from` (an imported binding passed on included), and `default`. What it
 * re-exports `from` another module is that module's, and left to it. `source`
 * is the module's path; its extension picks TS or TSX.
 */
export function localExports(text: string, source = "module.ts"): Exports {
	const values = new Set<string>();
	const types = new Set<string>();
	for (const { form, exported, typeOnly } of parseModule(text, source).statements.flatMap(
		exportBindings,
	)) {
		if (form === "declared" || form === "list" || form === "default") {
			(typeOnly ? types : values).add(exported);
		}
	}
	return { values: [...values], types: [...types] };
}
