/**
 * The merge-side knowledge a theme carries — custom text sizes, font slots,
 * color names, the properties each custom `@utility` claims, the `@custom`
 * variants that move the rule — as the
 * CompilationSnapshot `ri()` and `analyzeMerge()` read.
 *
 * It is a function of the theme alone: compiling classes adds nothing to it, and
 * a compile does not read it. It is built once per theme object, when something
 * asks: a compiler's `createRi()`, a generated snapshot, or the editor, which
 * pairs it with `createRi()` for theme-accurate merge semantics without compiling
 * anything. Resolved themes are frozen, and nothing writes to a snapshot once it
 * is built, so the shared object cannot go stale.
 */

import { fontSlotNames } from "../fonts/model.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import {
	type CompilationSnapshot,
	DEFER,
	makeSnapshot,
	type UtilityClaim,
} from "../merge/snapshot.js";
import { movingCustomVariants } from "../cascade/variants.js";
import { weakMemo } from "../memo.js";
import { WHOLE_NAMES } from "../vocabulary/whole-names.js";
import { customClaims } from "./custom-claims.js";

/**
 * Build a CompilationSnapshot straight from a resolved theme — no compile
 * pass: the merge-side knowledge (custom text sizes, font slots, color names,
 * custom utility property claims) that makes ri()/analyzeMerge() resolve
 * theme-defined classes correctly. Editor tooling pairs this with
 * analyzeMerge()/createRi() for theme-accurate merge semantics; the compiler
 * hands the same object to the `createRi()` of the compiler that compiled
 * against the theme.
 *
 * Built once per theme object and shared (see `keptThemeAnalysis` for the
 * contract): treat it as read-only.
 */
export const createThemeSnapshot: (theme: ResolvedTheme) => CompilationSnapshot = weakMemo(
	(theme) => {
		const names = {
			textSizes: Object.keys(theme.text),
			fontFamilies: fontSlotNames(theme.fonts),
			colorNames: Object.keys(theme.colors),
			movingVariants: movingCustomVariants(theme),
		};
		const claimOf = customClaims(
			theme,
			makeSnapshot({ customStaticProps: {}, customFunctionalProps: [], ...names }),
		);
		const customStaticProps: Record<string, UtilityClaim> = {};
		const customFunctionalProps: Record<string, UtilityClaim> = {};
		for (const cu of theme.customUtilities) {
			(cu.functional ? customFunctionalProps : customStaticProps)[cu.name] = claimOf(cu);
		}
		// A functional root cannot take a name the parser reads whole: under
		// `@utility w-*`, `w-full` is still the built-in and emits `width`. The
		// merge gives every name without a static row to the functional root, so
		// each whole name under the root is registered as a deferring static,
		// which ranks above the root and falls through to the built-in claim. A
		// static `@utility` of the same name keeps its own claim.
		for (const cu of theme.customUtilities) {
			if (!cu.functional) continue;
			const prefix = `${cu.name}-`;
			for (const name of WHOLE_NAMES) {
				if (name.startsWith(prefix) && !Object.hasOwn(customStaticProps, name)) {
					customStaticProps[name] = DEFER;
				}
			}
		}
		return makeSnapshot({
			customStaticProps,
			customFunctionalProps: Object.entries(customFunctionalProps),
			...names,
		});
	},
);
