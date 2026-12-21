/**
 * The custom-utility stylesheets two suites ask of — what a class emits under
 * them (resolution.test.ts), and what it claims and what `ri()` merges on the
 * claim (claims.test.ts) — named once, so both read the same sheet and an edit
 * reaches each question at once. A sheet one suite alone reads is written there.
 *
 * A sheet that declares a built-in's name or family shadows it, and RI-1032
 * says so: that is the warning these sheets raise, and the only one.
 * {@link sheetTheme} reads a sheet and holds it to that, so a fixture that
 * turns into another warning (an RI-1035 for a typo) fails where it is read,
 * instead of going through as the theme of a claim nobody checks.
 */

import type { ResolvedTheme } from "../../../src/theme/resolved-theme.js";
import { themeOf } from "../../helpers/engine/theme.js";

/** The sheets both suites read, by what each one is. */
export const SHEETS = {
	/** A static body with nothing at the root over a built-in static: `block` still sets `display`. */
	nestedOnlyBlock: "@utility block { &::before { content: 'x'; } }",
	/** A static body with nothing at the root over a built-in value: `p-4` still sets its padding. */
	nestedOnlyP4: "@utility p-4 { &:hover { padding: 2rem; } }",
	/** A static body with nothing at the root: the built-in `inset-auto` stands under the hover block. */
	nestedOnlyInsetAuto: "@utility inset-auto { &:hover { color: red; } }",
	/** The same static, declaring at the root: it answers `-inset-auto` too. */
	rootInsetAuto: "@utility inset-auto { color: red; }",
	/** A functional root with nothing at the root: the family's built-in rule stands. */
	nestedOnlyFlexFamily: "@utility flex-* { &:hover { gap: var(--value); } }",
	/** A functional root declaring at the root: it owns the family's values. */
	flexFamily: "@utility flex-* { gap: var(--value); }",
	/** A functional root over a negatable family: it never answers the negated class. */
	insetFamily: "@utility inset-* { gap: var(--value); }",
	/** A nested-only static over a name no built-in answers, beside a colour its prefix reads. */
	bgNoise:
		'@color { brand: oklch(0.6 0.2 250); }\n@utility bg-noise { &::before { content: ""; } }',
	/** A nested-only family whose built-in declares on the children, not at the root. */
	nestedOnlySpaceX: "@utility space-x-* { &:hover { gap: var(--value); } }",
	/** A nested-only static under a sibling root that declares a colour. */
	pFamilyBesideNestedP4: "@utility p-* { color: red; }\n@utility p-4 { &:hover { outline: 0; } }",
} as const;

/**
 * The theme a custom-utility sheet declares. Every warning it raises has to be
 * RI-1032 — a shadowed built-in, which is what these sheets are about — so any
 * other warning is a mistake in the fixture, and fails here.
 */
export const sheetTheme = (css: string): ResolvedTheme => themeOf(css, { expecting: ["RI-1032"] });
