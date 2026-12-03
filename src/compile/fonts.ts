/**
 * An entry compile's fonts: the theme's font slots turned into the ones the
 * build emits, resolved while the classes are collected, and the theme that
 * holds them. The pipeline (compile/pipeline.ts), which states the resolver's
 * contract (`FontResolver`, `ResolvedFonts`), starts them and finishes the
 * compile with what they came to.
 */

import { weakMemo } from "../memo.js";
import { collect } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import type { FontResolver, ResolvedFonts } from "./pipeline.js";

/**
 * Start resolving `theme`'s fonts with `resolve`.
 *
 * Started rather than awaited, so a caller does the rest of its work while the
 * fetch runs: a build pays the longer of its scan and the fetch, not their sum.
 * The compile awaits the promise (`compileEntry`), so a rejection surfaces
 * there, and never as an unhandled one before it.
 */
export function startFonts(theme: ResolvedTheme, resolve: FontResolver): Promise<ResolvedFonts> {
	const ready = resolvingFonts(theme.fonts, resolve);
	ready.catch(() => {});
	return ready;
}

async function resolvingFonts(
	declared: ResolvedTheme["fonts"],
	resolve: FontResolver,
): Promise<ResolvedFonts> {
	const heard = collect();
	const fonts = await resolve(declared, heard);
	return { fonts, diagnostics: heard.found };
}

/**
 * The analysis's theme with `fonts` resolved, identity-stable per (theme,
 * fonts): same pre-scan theme and same resolved-fonts identity give the same
 * effective theme object across rebuilds, so the theme-keyed caches (see
 * `analyzeProjectCSSMemo`) survive even when Google metadata narrowed the font
 * defaults. The Google font resolver memoizes its narrowed output per input
 * array once its metadata is loaded, so identity is the content.
 */
const effectiveThemes = weakMemo((theme: ResolvedTheme) =>
	weakMemo((fonts: ResolvedTheme["fonts"]): ResolvedTheme => ({ ...theme, fonts: [...fonts] })),
);

/** `theme` with `fonts` resolved ({@link effectiveThemes}), or `theme` itself when they are its own. */
export function effectiveThemeOf(
	theme: ResolvedTheme,
	fonts: ResolvedTheme["fonts"],
): ResolvedTheme {
	// resolveGoogleFonts returns the same array when there are no google slots —
	// only rebuild the theme (and bust identity-keyed caches) when fonts changed.
	return fonts === theme.fonts ? theme : effectiveThemes(theme)(fonts);
}
