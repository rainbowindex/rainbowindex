/**
 * The `@layer` a stylesheet's generated sections are put in, as `@cascade`
 * configures it, for the entry's output (compile/assembly.ts) and a referencing
 * stylesheet's tokens (compile/reference-tokens.ts) alike, so a module landing
 * first in a bundle cannot establish a different layer order than the entry would.
 */

import { printBlock } from "../css/print.js";
import type { LayerConfig } from "../theme/resolved-theme.js";

/**
 * A stylesheet's generated output with its parts kept apart: imports stay
 * outside any `@layer` block (CSS spec), and the base and the utilities may each
 * be wrapped in a layer of their own, so the arrangement is handed the named
 * parts instead of inferring them positionally from a flat section list.
 */
export interface SectionParts {
	/** Font `@import` rules, which CSS reads only ahead of every other rule. */
	readonly imports: string | null;
	/** The sections ahead of the utilities, each its own, in canonical order. */
	readonly base: readonly string[];
	/** The utility rules, joined. */
	readonly utilities: string | null;
}

function wrapInLayer(content: string, layerName: string): string {
	return printBlock(`@layer ${layerName}`, content);
}

/**
 * The sections a stylesheet emits, in order: its imports, the layer order
 * statement, then the base and the utilities — each wrapped in its layer where
 * `layer` names one, and each section kept apart where none does, as with no
 * `@cascade` at all (`layer` null).
 */
export function layeredSections(parts: SectionParts, layer: LayerConfig | null): string[] {
	const sections: string[] = [];
	// @import rules must never be inside @layer blocks (CSS spec).
	if (parts.imports !== null) sections.push(parts.imports);

	if (layer?.mode === "one") {
		sections.push(`@layer ${layer.name};`);
		const joined = [...parts.base, ...(parts.utilities !== null ? [parts.utilities] : [])].join(
			"\n\n",
		);
		if (joined) sections.push(wrapInLayer(joined, layer.name));
		return sections;
	}

	// The base and the utilities, each in its own layer where one is named.
	if (layer?.order && layer.order.length > 0) {
		sections.push(`@layer ${layer.order.join(", ")};`);
	}
	if (parts.base.length > 0) {
		if (layer?.base) sections.push(wrapInLayer(parts.base.join("\n\n"), layer.base));
		else sections.push(...parts.base);
	}
	if (parts.utilities !== null) {
		sections.push(
			layer?.utilities ? wrapInLayer(parts.utilities, layer.utilities) : parts.utilities,
		);
	}
	return sections;
}
