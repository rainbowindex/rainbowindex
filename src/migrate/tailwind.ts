/**
 * Tailwind v4 → Rainbow Index, for the CSS entry.
 *
 * Scope is the whole design here. Tailwind v4 puts its theme in CSS, and so
 * does this project, so the translation is mostly a rename: a `--color-*`
 * custom property becomes a `@color` entry, `--breakpoint-*` becomes
 * `@breakpoint`, and so on. What is *not* mechanical — a plugin, a v3 JS
 * config, a namespace with no counterpart here — is reported rather than
 * guessed at, because a migrator that quietly drops something is worse than
 * one that stops and points.
 *
 * Nothing here writes a file or reads one. It takes text and returns text plus
 * a list of things a person has to decide, which is what lets the whole
 * translation be tested on strings.
 *
 * This module holds the order of the work. The read (`read.ts`) visits each
 * statement in source order and answers one {@link MigrationModel}: each node
 * with its comments, and what the read itself reported and replaced. Nothing
 * after it changes the model. Each step that needs the whole file is then a
 * function of the parts it reads, giving back what it makes — the `@utility`
 * bodies (`utility.ts`), the theme with its per-token modifiers on
 * (`modifiers.ts`) and its animations joined to their keyframes, and where each
 * keyframes goes (`keyframes.ts`), each `@theme` block as what it carries
 * through (`theme-place.ts`), the custom variants a built-in answers
 * (`variants.ts`) — so the order they run in is the order their arguments are
 * made in, and `assemble.ts` puts the result together, printed by `print.ts`.
 * `detect.ts` says whether a stylesheet is Tailwind's, `steps.ts` holds what
 * every manual step says, and `oracle.ts` asks the engine every question the
 * translation has of it. CSS is read as written by `../css/lexer.ts`, the reader
 * the directive parser shares, and at-rule names as Tailwind reads them, as
 * written.
 */

import type { DarkVariantStrategy } from "../theme/dark-mode.js";
import { printMigration } from "./assemble.js";
import { presetCommentSplices } from "./imports.js";
import { joinAnimations, settleKeyframes } from "./keyframes.js";
import { foldOutputs } from "./model.js";
import { applyModifiers } from "./modifiers.js";
import { readTailwindEntry } from "./read.js";
import type { ManualStep } from "./steps.js";
import { reportFontFamilies, themeBlockSplices } from "./theme-place.js";
import { settleUtilities } from "./utility.js";
import { settleCustomVariants } from "./variants.js";

// ---------------------------------------------------------------------------
// Result shapes
// ---------------------------------------------------------------------------

export interface MigrationOptions {
	/**
	 * The entry's path from the project root, `/`-separated: `src/app.css`.
	 * Tailwind resolves `@source` from the stylesheet and Rainbow Index from the
	 * project root, so this is what lets a pattern be rebased. Without it each
	 * `@source` path is carried through as written, and reported.
	 */
	entry?: string;
	/**
	 * Does anything outside this entry animate with `name`?
	 *
	 * `@animate` keeps an animation in one entry and emits its `@keyframes` only
	 * where `animate-<name>` is used, so keyframes that went into an entry are
	 * taken out of the carried-through CSS — unless a rule still names them. This
	 * translation reads one string, so it can answer that for the entry and for
	 * nothing else: a `.ticker { animation: marquee 20s }` in a stylesheet the
	 * entry imports is a rule it cannot see. Without this option it says so,
	 * conservatively, as a manual step per keyframes; with it, a caller that has
	 * the files — the CLI does — answers instead, and the keyframes stay where
	 * they are when the answer is yes.
	 *
	 * Optional, and asked nothing when it is absent: passing it is the only thing
	 * that makes this module depend on anything but its input.
	 */
	usesKeyframesElsewhere?: (name: string) => boolean;
}

export interface MigrationResult {
	/** The translated CSS entry. */
	css: string;
	/** Directive blocks produced, in emission order, for the summary. */
	translated: Array<{ directive: string; entries: number }>;
	/** Everything a person still has to do. */
	readonly manual: readonly ManualStep[];
	/** What a `dark` custom variant was rewritten to, or null when none was. */
	dark: DarkVariantStrategy | null;
}

// ---------------------------------------------------------------------------
// The translation
// ---------------------------------------------------------------------------

/**
 * Translate a Tailwind v4 CSS entry into a Rainbow Index one.
 *
 * The output is a complete stylesheet, not a patch: the activation import, the
 * preset (so the familiar class names keep resolving), the translated theme,
 * and whatever the file had that is not theme — rules, `@utility`, `@source`,
 * comments — carried through in source order, as written.
 *
 * A comment directly above a statement belongs to it (see `commentsAbove`), so
 * it goes where the statement goes: above the directive block or the `@custom`
 * a variant becomes, into the entry for a `@theme` block's first token, up with
 * an import, and out with a statement that has no translation. A statement
 * replaced where it stands keeps the comments above it where they are.
 */
export function migrateTailwindCSS(input: string, options: MigrationOptions = {}): MigrationResult {
	const model = readTailwindEntry(input, options.entry);

	// Every statement is read, so each step below sees the whole file, and reads
	// only what it is handed. A step that changes the theme gives back its own,
	// for the steps after it.
	const modified = applyModifiers(model.theme);
	const animations = joinAnimations(modified.theme, model.keyframes);
	const { theme } = animations;
	const sofar = foldOutputs(
		model,
		{ splices: presetCommentSplices(input) },
		settleUtilities(model),
		modified,
		reportFontFamilies(modified.theme),
		animations,
	);
	const keyframes = settleKeyframes(
		model,
		sofar,
		animations.joined,
		options.usesKeyframesElsewhere,
	);
	const blocks = {
		splices: themeBlockSplices(model.themeBlocks, sofar.handedBack, keyframes.stays),
	};
	const variants = settleCustomVariants(model.variants, theme, model.dark);
	const { steps: manual, splices } = foldOutputs(sofar, blocks, keyframes, variants);

	const customs = variants.settled.filter(({ isCustom }) => isCustom).length;
	return {
		css: printMigration(model, { theme, splices, variants: variants.settled }),
		translated: [
			...[...theme.directives].map(([directive, bucket]) => ({
				directive: `@${directive}`,
				entries: bucket.size,
			})),
			...(customs > 0 ? [{ directive: "@custom", entries: customs }] : []),
			...(theme.utilities.size > 0
				? [{ directive: "@utility", entries: theme.utilities.size }]
				: []),
		],
		manual,
		dark: model.dark?.strategy ?? null,
	};
}
