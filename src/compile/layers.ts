/**
 * The `@layer` a stylesheet's generated sections are put in, as `@cascade`
 * configures it, for an entry's output and a referencing stylesheet's tokens
 * alike, so a module landing first in a bundle cannot establish a different
 * layer order than the entry would. Every layer wrapper is decided here,
 * preflight's own `base` layer included.
 */

import { printBlock, wrapBlock } from "../css/print.js";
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
	/** The sections ahead of the preflight, each its own, in canonical order. */
	readonly base: readonly string[];
	/** The preflight sheet, unwrapped: the last of the base. */
	readonly preflight: string | null;
	/** The utility rules, joined. */
	readonly utilities: string | null;
}

function wrapInLayer(content: string, layerName: string): string {
	return printBlock(`@layer ${layerName}`, content);
}

/**
 * The preflight in a `base` layer of its own, so everything else on the page
 * outranks a reset whatever its specificity, unless `@cascade` already names
 * the layer the base goes in.
 */
function preflightLayer(preflight: string | null): string[] {
	return preflight !== null ? [wrapBlock("@layer base", preflight)] : [];
}

/**
 * The sections a stylesheet emits, in order: its imports, the layer order
 * statement, then the base and the utilities — each wrapped in its layer where
 * `layer` names one, and each section kept apart where none does, as with no
 * `@cascade` at all (`layer` null). The preflight keeps a `base` layer of its
 * own except inside a named base layer, so in one named layer it nests as
 * `<name>.base`.
 */
export function layeredSections(parts: SectionParts, layer: LayerConfig | null): string[] {
	const sections: string[] = [];
	// @import rules must never be inside @layer blocks (CSS spec).
	if (parts.imports !== null) sections.push(parts.imports);

	if (layer?.mode === "one") {
		sections.push(`@layer ${layer.name};`);
		const joined = [
			...parts.base,
			...preflightLayer(parts.preflight),
			...(parts.utilities !== null ? [parts.utilities] : []),
		].join("\n\n");
		if (joined) sections.push(wrapInLayer(joined, layer.name));
		return sections;
	}

	// The base and the utilities, each in its own layer where one is named.
	if (layer?.order && layer.order.length > 0) {
		sections.push(`@layer ${layer.order.join(", ")};`);
	}
	if (layer?.base) {
		const base = [...parts.base, ...(parts.preflight !== null ? [parts.preflight] : [])];
		if (base.length > 0) sections.push(wrapInLayer(base.join("\n\n"), layer.base));
	} else {
		sections.push(...parts.base, ...preflightLayer(parts.preflight));
	}
	if (parts.utilities !== null) {
		sections.push(
			layer?.utilities ? wrapInLayer(parts.utilities, layer.utilities) : parts.utilities,
		);
	}
	return sections;
}
