/**
 * An entry compile's fonts: the resolver's contract, the theme's font slots
 * turned into the ones the build emits while the classes are collected, and the
 * theme that holds them. The effective theme is identity-stable per (theme,
 * fonts), so the theme-keyed caches survive a rebuild.
 */

import type { Diagnostic } from "../diagnostics.js";
import { weakMemo } from "../memo.js";
import { collect, type Report } from "../report.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";

/**
 * Turns the theme's font slots into the ones the build emits. A diagnostic
 * reported to `report` joins the build's own, so `ri-disable` and every
 * surface's reporting reach it: the public `resolveFonts` callback, and the
 * Google resolver, which is one.
 */
export type FontResolver = (
	fonts: ResolvedTheme["fonts"],
	report: Report,
) => Promise<ResolvedTheme["fonts"]> | ResolvedTheme["fonts"];

/**
 * A theme's fonts as the build emits them, and what resolving them reported —
 * heard while the compile collected its classes, and said by its finish, before
 * the render's.
 */
export interface ResolvedFonts {
	readonly fonts: ResolvedTheme["fonts"];
	readonly diagnostics: readonly Diagnostic[];
}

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
 * `keptThemeAnalysis`, compile/analyze.ts) survive even when Google metadata narrowed the font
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
