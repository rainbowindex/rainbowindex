/**
 * CSS section assembly: the stylesheet a compilation and its theme make, in
 * canonical order —
 *   @import → @property → @font-face → :root → [data-theme] → corner-shape → @keyframes → preflight → utilities
 * — each part in the `@layer` `@cascade` gives it.
 */

import { compileCSSFunctions } from "../theme/tokens/functions.js";
import { preflightModules, printPreflight } from "../theme/preflight.js";
import {
	createTokenUsage,
	mergeTokenUsage,
	type ReadonlyTokenUsage,
	type TokenUsage,
} from "../theme/tokens/token-refs.js";
import type { CompiledClasses } from "../engine/index.js";
import { fontOutputOf } from "../fonts/emit.js";
import { missingMetrics, slotMetrics } from "../fonts/metrics.js";
import { type FontSlot, loadsFont, themeSlots } from "../fonts/model.js";
import { checkPaletteContrast } from "../theme/color/contrast.js";
import { cornerShapeBlock } from "../theme/corner-shape.js";
import { generateThemeOverrides } from "../theme/color/declarations.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { SlotRegistration } from "../utilities/slots.js";
import {
	type PropertyRegistration,
	printBlock,
	printTokenBlock,
	propertyBlock,
} from "../css/print.js";
import { type Report, replay } from "../report.js";
import { type BaseSectionKind, layeredSections, type Section, sectionTexts } from "./layers.js";
import { staged } from "./stages.js";
import { closeDemand, tokenDeclarations } from "./token-layer.js";

/** What assembly reads from a compile: the tokens its rules read, and the engine's own blocks. */
type AssemblyInput = ReadonlyTokenUsage & {
	readonly registrations: readonly SlotRegistration[];
	readonly keyframes: readonly string[];
};

/** Everything the stylesheet writes ahead of its utilities. */
interface BaseOutput {
	/** Font `@import` rules, which CSS reads only ahead of every other rule. */
	imports: string[];
	/**
	 * The sections that are not empty, each with its kind, in canonical order:
	 * `@property`, `@font-face`, `:root`, `[data-theme]`, corner shape,
	 * `@keyframes`.
	 */
	sections: Section<BaseSectionKind>[];
	/** The preflight sheet, its layer left to compile/layers.ts; null for no module. */
	preflight: string | null;
	/**
	 * The font slots written: known once the demand is closed, so what is said
	 * about them is said by the caller then, and only for the base that closed it.
	 */
	fonts: readonly FontSlot[];
}

/**
 * The base of the stylesheet, closed over what it reads ({@link closeDemand}):
 * rendered, read like any other stylesheet, and rendered again until reading
 * it adds nothing. A token reaches `:root` because something reads its
 * variable, and the base reads variables of its own — so this is the least
 * fixed point of demand rather than a sequence of per-family passes.
 *
 * CSS functions in what the theme wrote are compiled before the base is read,
 * so a `--theme(--duration-base)` in a token's value is demand for
 * `--duration-base` like the `var()` it becomes. Their problems go to
 * `report`, each render's alike.
 */
function closeBase(input: AssemblyInput, theme: ResolvedTheme, report: Report): BaseOutput {
	const demand = createTokenUsage();
	mergeTokenUsage(demand, input);
	return closeDemand(
		demand,
		(read) => renderBase(input, theme, read, report),
		(base) => [...sectionTexts(base.sections), base.preflight ?? ""].join("\n"),
	);
}

/**
 * The base for one demand. The sections carrying text the theme wrote —
 * `@register` initial values, token values, `@font` face descriptors,
 * keyframes bodies — have their CSS functions compiled; the rest is generated
 * and carries none.
 */
function renderBase(
	input: AssemblyInput,
	theme: ResolvedTheme,
	demand: TokenUsage,
	report: Report,
): BaseOutput {
	const compile = (css: string) => compileCSSFunctions(css, theme, report);
	const slots = themeSlots(theme.fonts).filter(({ slot }) => demand.usedFonts.has(slot));
	const fonts = slots.map(fontOutputOf);
	const sections: Section<BaseSectionKind>[] = [
		{
			kind: "properties",
			css: compile(propertyBlocks(theme.registeredProperties, input.registrations).join("\n\n")),
		},
		{ kind: "font-faces", css: compile(fonts.flatMap((font) => font.fontFaces).join("\n\n")) },
		{ kind: "tokens", css: compile(printTokenBlock(":root", tokenDeclarations(theme, demand))) },
		{
			kind: "theme-overrides",
			css: generateThemeOverrides(theme.colors, demand.usedColorNames).join("\n\n"),
		},
		{ kind: "corner-shape", css: cornerShapeBlock(theme) ?? "" },
		{
			kind: "keyframes",
			css: compile([...input.keyframes, ...themeKeyframes(theme, demand)].join("\n\n")),
		},
	];
	const preflight = printPreflight(preflightModules(theme.preflight));
	return {
		imports: fonts.flatMap((font) => font.imports),
		sections: sections.filter(({ css }) => css !== ""),
		preflight: preflight !== "" ? preflight : null,
		fonts: slots,
	};
}

/**
 * The keyframes of every animation whose variable is read. They are what that
 * variable names, so they follow it, not a scanned class spelled
 * `animate-<name>`: the important spelling of the class, a custom utility,
 * `--theme()` and the project's own CSS all read the variable too.
 */
function themeKeyframes(theme: ResolvedTheme, demand: TokenUsage): string[] {
	const blocks: string[] = [];
	for (const [name, { keyframes }] of Object.entries(theme.animations)) {
		if (!keyframes || !demand.usedAnimations.has(name)) continue;
		// The directive parser dedents the body it stores, so it is indented
		// here to the emitter's own style.
		blocks.push(printBlock(`@keyframes ${name}`, keyframes));
	}
	return blocks;
}

// ---------------------------------------------------------------------------
// @property registration emission
// ---------------------------------------------------------------------------

/**
 * The user's `@register` rules and the engine's built-in `@property` blocks,
 * one per property name. User registrations come first so that on a name
 * collision the explicitly-authored rule wins over an engine default.
 */
function propertyBlocks(
	registered: readonly PropertyRegistration[],
	engine: readonly SlotRegistration[],
): string[] {
	const named = new Set<string>();
	const blocks: string[] = [];
	for (const registration of [...registered, ...engine]) {
		if (named.has(registration.name)) continue;
		named.add(registration.name);
		blocks.push(propertyBlock(registration));
	}
	return blocks;
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

/** The utilities section's text: a compilation's rules, in the order it holds them, a blank line apart. */
export function utilitiesCSS(compilation: Pick<CompiledClasses, "rules">): string {
	return compilation.rules.map((rule) => rule.css).join("\n\n");
}

/**
 * The generated sections a compilation and its theme make, each with its kind,
 * in canonical order and in the layers `@cascade` names: what every surface
 * emits ahead of the project's own CSS. Their problems go to `report` in the
 * assembly's order (COMPILE_ORDER, compile/stages.ts), the order the
 * stylesheet reads: the fonts written, the CSS functions in what the theme
 * wrote, then the contrast check.
 */
export function assembleStylesheet(
	compilation: CompiledClasses,
	theme: ResolvedTheme,
	report: Report,
): Section[] {
	const stages = staged("assembly");
	// Which fonts the base writes is known once its demand is closed.
	const base = closeBase(compilation, theme, stages.at("functions"));
	// RI-1220: a slot written whose fallback metrics the author asked for and
	// the table cannot give. A slot no class reads is not written, and earns none.
	const fonts = stages.at("fonts");
	for (const slot of base.fonts) {
		if (!loadsFont(slot)) continue;
		const metrics = slotMetrics(slot);
		if (metrics.kind === "missing") fonts.report(missingMetrics(slot, metrics));
	}

	// APCA contrast — for a color the compile writes as text and that fails the
	// medium-text threshold against both --color-paper and --color-ink. The
	// compile's own reading of its CSS is the whole input: which stops it read,
	// and which colors a `color:` declaration read. The dark mode goes with it
	// because it decides what is written: `mode: off` emits a pair's light value
	// only, and a side this section drops is a side to say nothing about.
	replay(
		checkPaletteContrast(theme.colors, compilation, { darkConfig: theme.darkConfig }),
		stages.at("contrast"),
	);
	stages.sayTo(report);

	// The utility rules, already in cascade order. Their `@property` and
	// `@keyframes` blocks are the base's, placed among the other sections above.
	const utilities = utilitiesCSS(compilation);
	return layeredSections(
		{
			imports: base.imports.length > 0 ? base.imports.join("\n") : null,
			base: base.sections,
			preflight: base.preflight,
			utilities: utilities !== "" ? utilities : null,
		},
		theme.layer,
	);
}
