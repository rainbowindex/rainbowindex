/**
 * The `@layer` a stylesheet's generated sections are put in, as `@cascade`
 * configures it, for an entry's output and a referencing stylesheet's tokens
 * alike, so a module landing first in a bundle cannot establish a different
 * layer order than the entry would. Every layer wrapper is decided here,
 * preflight's own `base` layer included.
 */

import { printBlock, wrapBlock } from "../css/print.js";
import type { LayerConfig } from "../theme/resolved-theme.js";

/** What a section of the base ahead of the preflight writes, each in canonical order. */
export type BaseSectionKind =
	| "properties"
	| "font-faces"
	| "tokens"
	| "theme-overrides"
	| "corner-shape"
	| "keyframes";

/**
 * What a generated section is: its font `@import`s, the layer order statement,
 * a base section of its own ({@link BaseSectionKind}), the preflight, the
 * utilities — or, where `@cascade` wraps them in a layer together, the base
 * layer (`base-layer`) or the one layer that holds everything (`layer`).
 */
export type SectionKind =
	| "imports"
	| "layer-order"
	| BaseSectionKind
	| "preflight"
	| "utilities"
	| "base-layer"
	| "layer";

/** A generated section, and what it is, so a reader finds a section by its kind rather than by its CSS. */
export interface Section<Kind extends SectionKind = SectionKind> {
	readonly kind: Kind;
	readonly css: string;
}

/** The text of each of `sections`, in order: what a stylesheet emits of them. */
export function sectionTexts(sections: readonly Section[]): string[] {
	return sections.map(({ css }) => css);
}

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
	readonly base: readonly Section<BaseSectionKind>[];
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
 * The sections a stylesheet emits, in order, each with its kind: its imports,
 * the layer order statement, then the base and the utilities — each wrapped in
 * its layer where `layer` names one, and each section kept apart where none
 * does, as with no `@cascade` at all (`layer` null). The preflight keeps a
 * `base` layer of its own except inside a named base layer, so in one named
 * layer it nests as `<name>.base`.
 */
export function layeredSections(parts: SectionParts, layer: LayerConfig | null): Section[] {
	const sections: Section[] = [];
	// @import rules must never be inside @layer blocks (CSS spec).
	if (parts.imports !== null) sections.push({ kind: "imports", css: parts.imports });
	const base = sectionTexts(parts.base);

	if (layer?.mode === "one") {
		sections.push({ kind: "layer-order", css: `@layer ${layer.name};` });
		const joined = [
			...base,
			...preflightLayer(parts.preflight),
			...(parts.utilities !== null ? [parts.utilities] : []),
		].join("\n\n");
		if (joined) sections.push({ kind: "layer", css: wrapInLayer(joined, layer.name) });
		return sections;
	}

	// The base and the utilities, each in its own layer where one is named.
	if (layer?.order && layer.order.length > 0) {
		sections.push({ kind: "layer-order", css: `@layer ${layer.order.join(", ")};` });
	}
	if (layer?.base) {
		const layered = [...base, ...(parts.preflight !== null ? [parts.preflight] : [])];
		if (layered.length > 0) {
			sections.push({ kind: "base-layer", css: wrapInLayer(layered.join("\n\n"), layer.base) });
		}
	} else {
		sections.push(
			...parts.base,
			...preflightLayer(parts.preflight).map((css) => ({ kind: "preflight" as const, css })),
		);
	}
	if (parts.utilities !== null) {
		const css = layer?.utilities ? wrapInLayer(parts.utilities, layer.utilities) : parts.utilities;
		sections.push({ kind: "utilities", css });
	}
	return sections;
}
