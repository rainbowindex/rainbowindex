/**
 * Tailwind's per-token modifiers — `--text-lg--line-height` — put on the entry
 * they modify once every `@theme` block is read, or reported where they have
 * no place: the entry a modifier lands on can be declared after it.
 */

import {
	type DefinedEntry,
	type Entry,
	foundOf,
	type HandedBack,
	handBack,
	isClear,
	mergeComments,
	type StepOutput,
	type Theme,
} from "./model.js";
import { type ManualStep, manualStep } from "./steps.js";

/** How a modifier with a place on its entry lands there, and what to write when that entry is missing. */
interface Placed {
	/** The entry with the modifier's value on it. */
	readonly land: (entry: DefinedEntry, value: string) => DefinedEntry;
	/** What to write instead, given the token and the modifier's value: the `modifier/no-entry` step's action. */
	readonly missing: (token: string, value: string) => string;
}

/** `entry` as the nested rule it becomes once a modifier adds `line` to it. */
function nestLine(entry: DefinedEntry, key: string, line: string): DefinedEntry {
	return {
		...entry,
		nested: { key: entry.nested?.key ?? key, lines: [...(entry.nested?.lines ?? []), line] },
	};
}

/**
 * The modifiers that have a place on the entry they modify, keyed
 * `<directive>--<modifier>`. One that is not here (`--text-lg--font-weight`)
 * has no single-entry equivalent.
 */
const PLACED = {
	// The directive takes a size and its line height in one entry.
	"text--line-height": {
		land: (entry, leading) => ({ ...entry, value: `${entry.value}, ${leading}` }),
		missing: (token, leading) =>
			`Give the size its line height in \`@text\`: \`${token}: <size>, ${leading};\`.`,
	},
	"font--font-feature-settings": {
		land: (entry, value) => nestLine(entry, "family", `features: ${value};`),
		missing: (token, value) => `Add \`features: ${value};\` to the \`${token}\` slot in \`@font\`.`,
	},
	"font--font-variation-settings": {
		land: (entry, value) => nestLine(entry, "family", `variation: ${value};`),
		missing: (token, value) =>
			`Add \`variation: ${value};\` to the \`${token}\` slot in \`@font\`.`,
	},
} satisfies Readonly<Record<string, Placed>>;

/** Whether `<directive>--<modifier>` has a place on the entry it modifies. */
function isPlaced(key: string): key is keyof typeof PLACED {
	return Object.hasOwn(PLACED, key);
}

/** What {@link applyModifiers} made of a theme. */
export interface ModifiedTheme extends StepOutput {
	/** The theme with each modifier on the entry it modifies. */
	readonly theme: Theme;
}

/**
 * Put each modifier of `theme` on the entry it modifies, or report why it
 * cannot go there: the theme that makes, and what they said and handed back.
 * An entry that removes its token is not one to land on: the file does not
 * define that token.
 *
 * Last wins per key, as CSS resolves two `@theme` blocks setting one custom
 * property. A superseded declaration still hands over its comments, and
 * reports nothing of its own, because the declaration that overrode it speaks
 * for the token.
 */
export function applyModifiers(theme: Theme): ModifiedTheme {
	const directives = new Map(
		[...theme.directives].map(([directive, bucket]) => [directive, new Map<string, Entry>(bucket)]),
	);
	const steps: ManualStep[] = [];
	const handedBack: HandedBack[] = [];
	const last = new Map(
		theme.modifiers.map(({ declaration }, index) => [declaration.property, index]),
	);
	for (const [index, current] of theme.modifiers.entries()) {
		const { directive, token, modifier, modifies, declaration, block } = current;
		const found = foundOf(declaration);
		const wins = last.get(declaration.property) === index;
		// A modifier cleared on its own has no removal: `@text` carries the size and
		// its line height in one entry, and `@font` its features in the family's
		// block, so there is no half of an entry to remove.
		if (isClear(declaration)) {
			if (wins) steps.push(manualStep("modifier/cleared", found, directive, token, modifier));
			handedBack.push(handBack(declaration.comments, block));
			continue;
		}
		const key = `${directive}--${modifier}`;
		const placed = isPlaced(key) ? PLACED[key] : undefined;
		const bucket = directives.get(directive);
		const entry = bucket?.get(token);
		if (placed !== undefined && bucket !== undefined && entry?.kind === "defined") {
			const landed = wins ? placed.land(entry, declaration.value) : entry;
			bucket.set(token, {
				...landed,
				comments: mergeComments(entry.comments, declaration.comments),
			});
			continue;
		}
		if (wins) {
			steps.push(
				placed === undefined
					? manualStep("modifier/no-equivalent", found, directive, modifier)
					: manualStep(
							"modifier/no-entry",
							found,
							modifies,
							placed.missing(token, declaration.value),
						),
			);
		}
		handedBack.push(handBack(declaration.comments, block));
	}
	return { theme: { ...theme, directives }, steps, handedBack };
}
