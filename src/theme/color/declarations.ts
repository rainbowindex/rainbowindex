/**
 * What the theme writes into the token layer of its own accord: the
 * `--color-*` variables a build writes to `:root`, and the `[data-theme]`
 * blocks that re-point the `theme` palette. A value that follows
 * `color-scheme` is printed by {@link lightDark}.
 */

import {
	type ColorDefinition,
	colorProperty,
	colorToken,
	colorVariable,
	colorVariables,
	POLES,
} from "./colors.js";
import { stopsByRamp } from "../../vocabulary/colors.js";
import type { DarkModeConfig } from "../dark-mode.js";
import { appearances, type ColorSides } from "./appearances.js";
import { printBlock, printDeclaration, type TokenDeclaration } from "../../css/print.js";

/** A value that is `light` in light mode and `dark` in dark mode, following `color-scheme`. */
export function lightDark(light: string, dark: string): string {
	return `light-dark(${light}, ${dark})`;
}

/**
 * The value a color's variable holds: `light-dark()` over its two appearances,
 * or its light value alone where the stylesheet writes no dark one. Which sides
 * a color writes is {@link appearances}' to say, and every measurement of a
 * color reads the same answer, so what it shows is what this prints.
 */
function printSides({ light, dark }: ColorSides): string {
	return dark === null ? light : lightDark(light, dark);
}

/** {@link printSides} of a color that has sides of its own to write. */
function printColor(def: ColorDefinition, stop: number | null, darkConfig: DarkModeConfig): string {
	const sides = appearances(def, stop, darkConfig);
	if (sides === null) throw new Error(`a ${def.type} color has no value of its own to print`);
	return printSides(sides);
}

/**
 * The `--color-*` declarations a build writes: the poles, then each entry the
 * stylesheet reads.
 *
 * What an entry writes is its {@link colorVariables} shape: one variable per
 * stop read and one variable of its own when its name is read, both from the
 * colour names read (`usedColorNames`, a stop split off by {@link stopsByRamp}),
 * or nothing. Every reader of a colour variable checks the same shape, so a
 * variable a class or a function refers to is a variable this writes.
 * `usedColorNames` is the demand closed over the whole stylesheet, so an entry
 * kept alive only by another entry's value survives.
 *
 * Each variable is written once, by what {@link colorToken} says holds it. A
 * pole's entry takes the pole's place, and is written read or not, as the pole
 * is. A stop gives way to an entry of its whole name (`red-500` beside `red`),
 * which is what `--color-red-500` then holds whichever came first.
 */
export function colorDeclarations(
	colors: Readonly<Record<string, ColorDefinition>>,
	darkConfig: DarkModeConfig,
	usedColorNames: ReadonlySet<string>,
): TokenDeclaration[] {
	const declarations: TokenDeclaration[] = [];
	const stopsRead = stopsByRamp(usedColorNames);
	for (const [name, pole] of Object.entries(POLES)) {
		if (colorToken(colors, name)?.kind !== "pole") continue;
		declarations.push([colorProperty(name), printColor(pole, null, darkConfig)]);
	}

	for (const [name, def] of Object.entries(colors)) {
		const written = colorVariables(colors, name);
		if (written === null || written.shape === "inline") continue;
		const source = def.type === "alias" ? def.source : null;
		if (written.shape === "stops") {
			for (const stop of stopsRead.get(name) ?? []) {
				if (colorToken(colors, `${name}-${stop}`)?.kind !== "stop") continue;
				declarations.push([
					colorProperty(`${name}-${stop}`),
					// The var() names the alias's immediate source, so the emitted CSS
					// mirrors the chain the author wrote.
					source === null
						? printColor(written.target, stop, darkConfig)
						: colorVariable(`${source}-${stop}`),
				]);
			}
			continue;
		}
		if (!usedColorNames.has(name) && !Object.hasOwn(POLES, name)) continue;
		const { target } = written;
		let value: string;
		if (target.type === "keyword") {
			// A keyword has no variable to name, so an alias onto one holds its value.
			value = target.value;
		} else if (source !== null) {
			value = colorVariable(source);
		} else {
			value = printColor(target, null, darkConfig);
		}
		declarations.push([colorProperty(name), value]);
	}

	return declarations;
}

/**
 * Generate `[data-theme]` override blocks for the "theme" color.
 *
 * When a color named "theme" is defined, this generates CSS rule blocks
 * that allow switching the theme palette via `data-theme` attribute on
 * the HTML element:
 *
 *   `<html data-theme="blue">` → `--color-theme-*` maps to `--color-blue-*`
 *
 * Only a generative color that asks for it (`data-theme: true`) gets a block,
 * and only the suffixes actually used for "theme" are aliased. The name is
 * written as it stands: `@color` refuses a key that could leave the attribute
 * selector (RI-1035).
 */
export function generateThemeOverrides(
	colors: Record<string, ColorDefinition>,
	usedColorNames: ReadonlySet<string>,
): string[] {
	// Only generate if "theme" is defined as a color
	if (!Object.hasOwn(colors, "theme")) return [];
	const sorted = stopsByRamp(usedColorNames).get("theme") ?? [];
	if (sorted.length === 0) return [];

	const blocks: string[] = [];

	for (const [name, def] of Object.entries(colors)) {
		if (name === "theme" || def.type !== "generative" || !def.themeable) continue;
		const vars = sorted.map((suffix) =>
			printDeclaration(colorProperty(`theme-${suffix}`), colorVariable(`${name}-${suffix}`)),
		);
		blocks.push(printBlock(`[data-theme="${name}"]`, vars));
	}

	return blocks;
}
