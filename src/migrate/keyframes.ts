/**
 * Where each `@keyframes` of the entry ends up: joined to the `@animate`
 * entries whose animations name them ({@link joinAnimations}), and then taken
 * out of the carried-through CSS or left in it ({@link settleKeyframes}).
 */

import { CSS_WHITESPACE_CLASS } from "../chars.js";
import { withoutComments } from "../css/comments.js";
import { STYLESHEET } from "../css/lexer.js";
import { topLevelCSSWordSpans } from "../css/top-level.js";
import {
	type Entry,
	type HandedBack,
	handBack,
	type Keyframes,
	type MigrationModel,
	type Reading,
	type Statement,
	type StepOutput,
	type Theme,
} from "./model.js";
import { printKeyframes } from "./print.js";
import { splice } from "./statements.js";
import { type ManualStep, manualStep } from "./steps.js";
import { themeBlockSplices } from "./theme-place.js";

/**
 * A run of what no name holds, in the widest reading: `-`, `\w` and every code
 * unit from U+0080 up, wider than css/names.ts' `CSS_NAME_CHARS` on purpose. It is for a
 * reader asking whether text names something, where a false yes keeps a rule and
 * a false no deletes one.
 */
const NOT_NAME_CHARS_WIDE_RE = /[^-\w\u0080-\uFFFF]+/;

/** The words of an animation shorthand: `,` separates its layers. */
const ANIMATION_WORDS = { separators: "," };

/** `value` with each of its words that is `from` written `to`, and all else as it was. */
function renameWord(value: string, from: string, to: string): string {
	let out = "";
	let at = 0;
	for (const [start, end] of topLevelCSSWordSpans(value, ANIMATION_WORDS)) {
		if (value.slice(start, end) !== from) continue;
		out += value.slice(at, start) + to;
		at = end;
	}
	return out + value.slice(at);
}

/** Read one top-level `@keyframes`, which stays where it is unless an entry takes it. */
export function readKeyframes(reading: Reading, { rule, withComments }: Statement): void {
	const { prelude: name, body, end } = rule;
	if (name === "" || body === null) return;
	reading.keyframes.set(name, { name, body });
	reading.topLevelKeyframes.push({ name, start: withComments, end });
}

/** What {@link joinAnimations} made of the theme's animations. */
export interface JoinedAnimations extends StepOutput {
	/** The theme with each animation joined to its keyframes, and those with none taken out. */
	readonly theme: Theme;
	/** The names of the keyframes that went into an `@animate` entry. */
	readonly joined: ReadonlySet<string>;
}

/**
 * Join each `--animate-*` token to its keyframes: Tailwind keeps an animation in
 * two places, and `@animate` keeps it in one entry.
 *
 * The keyframes are the ones a word of the shorthand names, or failing that the
 * ones named after the token. A removal is no animation, and has no keyframes to
 * look for: it stays in the bucket to print as what it is.
 */
export function joinAnimations(
	theme: Theme,
	keyframes: ReadonlyMap<string, Keyframes>,
): JoinedAnimations {
	const joined = new Set<string>();
	const bucket = theme.directives.get("animate");
	if (bucket === undefined) return { theme, joined };
	const steps: ManualStep[] = [];
	const handedBack: HandedBack[] = [];
	const animate = new Map<string, Entry>();
	for (const [name, entry] of bucket) {
		if (entry.kind === "removal") {
			animate.set(name, entry);
			continue;
		}
		const { value } = entry;
		const frames =
			topLevelCSSWordSpans(value, ANIMATION_WORDS)
				.map(([start, end]) => keyframes.get(value.slice(start, end)))
				.find((k) => k !== undefined) ?? keyframes.get(name);
		if (frames === undefined) {
			steps.push(manualStep("animate/no-keyframes", entry.found));
			handedBack.push(handBack(entry.comments, entry.block));
			continue;
		}
		joined.add(frames.name);
		// The emitted keyframes are named after the entry, so the shorthand has
		// to name the entry too: `fadeIn 0.5s` under `fade-in` becomes
		// `fade-in 0.5s`, or `animate-fade-in` would never run them.
		animate.set(name, {
			...entry,
			value: renameWord(value, frames.name, name),
			nested: { key: "animation", lines: [printKeyframes({ name, body: frames.body })] },
		});
	}
	const directives = new Map(theme.directives);
	if (animate.size === 0) directives.delete("animate");
	else directives.set("animate", animate);
	return { theme: { ...theme, directives }, joined, steps, handedBack };
}

/** What {@link settleKeyframes} decided. */
export interface SettledKeyframes extends StepOutput {
	/** Whether the keyframes of a name stay in the carried-through CSS. */
	readonly stays: (name: string) => boolean;
}

/**
 * Which keyframes stay in the carried-through CSS, the steps that calls for,
 * and the splices that take out each top-level keyframes an entry took: what
 * the read and the steps before this one wrote, `sofar`, settled with the
 * keyframes `joined` took.
 *
 * Keyframes an `@animate` entry took leave the carried-through CSS — unless
 * that CSS names them itself. `.ticker { animation: marquee 20s }` needs its
 * keyframes whatever becomes of `--animate-marquee`, and `@animate` emits its
 * copy only where the token is used. Keyframes that stay but sat inside a
 * `@theme` block are written out where the block was (theme-place.ts
 * `themeBlockSplices`).
 *
 * "Names them itself" is all the entry can answer: one that imports another
 * stylesheet may have the `animation:` over there, and the translation reads
 * no second file. So each removal under an import is reported rather than made
 * quietly — the migration is allowed not to know, not allowed to lose a rule
 * without saying so — unless `usesElsewhere` answers for those files.
 */
export function settleKeyframes(
	{ input, themeBlocks, topLevelKeyframes, projectImports }: MigrationModel,
	sofar: Required<StepOutput>,
	joined: ReadonlySet<string>,
	usesElsewhere: ((name: string) => boolean) | undefined,
): SettledKeyframes {
	const taken = topLevelKeyframes.filter((frames) => joined.has(frames.name));
	const carried = splice(input, [
		...sofar.splices,
		...themeBlockSplices(themeBlocks, sofar.handedBack, () => false),
		...taken.map(({ start, end }) => ({ start, end, text: "" })),
	]);
	// Any word of this CSS counts, not only an `animation` value, because a custom
	// property can hold the name (`--enter: marquee 1s`). {@link animatedNames}
	// can't read this widely: its text still holds each `@keyframes`, whose own
	// name would always answer yes.
	const named = new Set(withoutComments(carried, STYLESHEET).split(NOT_NAME_CHARS_WIDE_RE));
	const stays = (name: string) =>
		!joined.has(name) || named.has(name) || (usesElsewhere?.(name) ?? false);

	const steps: ManualStep[] = [];
	const reported = new Set<string>();
	// With a resolver there is nothing to report: a name it claims keeps its
	// keyframes, and a name it does not is one nothing else animates with.
	const report = (name: string): void => {
		if (
			usesElsewhere !== undefined ||
			projectImports.length === 0 ||
			stays(name) ||
			reported.has(name)
		) {
			return;
		}
		reported.add(name);
		steps.push(
			manualStep("keyframes/imported-elsewhere", `@keyframes ${name}`, name, projectImports),
		);
	};
	for (const { keyframes } of themeBlocks) for (const frames of keyframes) report(frames.name);
	for (const frames of taken) report(frames.name);

	return {
		stays,
		splices: taken
			.filter((frames) => !stays(frames.name))
			.map(({ start, end }) => ({ start, end, text: "" })),
		steps,
	};
}

/** `animation` / `animation-name`, at any depth, with the value it was given. */
const ANIMATION_VALUE_RE = new RegExp(
	`(?:^|[;{}])${CSS_WHITESPACE_CLASS}*animation(?:-name)?${CSS_WHITESPACE_CLASS}*:${CSS_WHITESPACE_CLASS}*([^;}]*)`,
	"g",
);

/**
 * Every word that an `animation` or `animation-name` of `css` names, at any
 * depth: every word of a shorthand counts, not only the position a name would
 * sit in, because a false yes keeps some keyframes and a false no deletes a
 * rule's animation, and only one of those is recoverable.
 */
export function animatedNames(css: string): Set<string> {
	const names = new Set<string>();
	for (const match of withoutComments(css, STYLESHEET).matchAll(ANIMATION_VALUE_RE)) {
		for (const word of match[1].split(NOT_NAME_CHARS_WIDE_RE)) if (word !== "") names.add(word);
	}
	return names;
}
