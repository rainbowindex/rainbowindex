/**
 * `@theme` blocks → directive entries, and back into the file: each declaration
 * put where its key goes (theme.ts), and each block written back where it was
 * as what it carries through ({@link themeBlockSplices}).
 *
 * `initial` is the removal spelling in both grammars, so a clear mostly lands
 * where its value would have and is printed as written. What is left to decide
 * is everything a migrated file's preset import changes: a namespace clear has
 * to remove what the preset ships (preset-scales.ts), and a clear of something
 * built into this compiler, or shipped as `@utility` blocks, has no removal at
 * all. {@link PLACEMENTS} says it: where each kind of key puts a value, and a
 * clear where it means something else.
 *
 * Most of it is the lookup. What a lookup cannot do — per-token modifiers
 * that land on another entry (modifiers.ts), animations joined to keyframes
 * that may be declared anywhere in the file (keyframes.ts) — runs once every
 * block has been read.
 */

import { topLevelCSSWords } from "../css/top-level.js";
import {
	type Comments,
	type Entry,
	foundOf,
	type HandedBack,
	handBack,
	isClear,
	mergeComments,
	NO_COMMENTS,
	type Reading,
	type Splice,
	type Statement,
	type StepOutput,
	type Theme,
	type ThemeBlock,
	type ThemeDeclaration,
	valueAsWritten,
} from "./model.js";
import { saidOfEntry } from "./oracle.js";
import { BUILT_IN_CLEARS, SHIPPED_SCALES, tokensAClearRemoves } from "./preset-scales.js";
import { printKeyframes } from "./print.js";
import { type ShadowKey, shadowDeclarations } from "./shadows.js";
import { removeStatement } from "./statements.js";
import { type ManualStep, type ManualStepKind, manualStep } from "./steps.js";
import { readThemeBody, type Target, target } from "./theme.js";

/**
 * `declaration` as an entry, after the comments of the `earlier` one it
 * replaces: last wins, and no comment is lost.
 */
function entryOf(declaration: ThemeDeclaration, block: number, earlier: Entry | undefined): Entry {
	const origin = {
		found: foundOf(declaration),
		comments:
			earlier === undefined
				? declaration.comments
				: mergeComments(earlier.comments, declaration.comments),
		block,
	};
	return isClear(declaration)
		? { kind: "removal", value: "initial", nested: null, ...origin }
		: { kind: "defined", value: declaration.value, nested: null, ...origin };
}

/** Set `token` in `bucket` to `declaration`'s entry, after the one it replaces. */
function setEntry(
	bucket: Map<string, Entry>,
	token: string,
	declaration: ThemeDeclaration,
	block: number,
): void {
	bucket.set(token, entryOf(declaration, block, bucket.get(token)));
}

/** The directive's entries in the theme being read, created on first use. */
function bucketFor({ theme }: Reading, directive: string): Map<string, Entry> {
	let bucket = theme.directives.get(directive);
	if (bucket === undefined) {
		bucket = new Map();
		theme.directives.set(directive, bucket);
	}
	return bucket;
}

/** Give a declaration that lands in no entry's comments back to its block, which keeps them where it was. */
function drop(reading: Reading, declaration: ThemeDeclaration, block: number): void {
	reading.handedBack.push(handBack(declaration.comments, block));
}

/**
 * A shadow size, as its `@utility`. A value the family's arbitrary form cannot
 * carry is a utility to write by hand.
 */
function setUtility(
	reading: Reading,
	declaration: ThemeDeclaration,
	{ family, utility }: ShadowKey,
	block: number,
): void {
	const declarations = shadowDeclarations(family, declaration.value);
	if (declarations === null) {
		reading.steps.push(manualStep("theme/shadow-value", foundOf(declaration), family, utility));
		drop(reading, declaration, block);
		return;
	}
	const { utilities } = reading.theme;
	const entry = entryOf(declaration, block, utilities.get(utility)?.entry);
	utilities.set(utility, { family, declarations, entry });
}

/**
 * A declaration carried into `:root`, where it stays a real custom property: the
 * one place `!important` means here what it meant under Tailwind.
 */
function setRoot(reading: Reading, declaration: ThemeDeclaration, block: number): void {
	const { property, comments } = declaration;
	setEntry(
		reading.theme.root,
		property,
		{ property, value: valueAsWritten(declaration), comments },
		block,
	);
}

/**
 * The step `declaration` reports when it clears something this compiler builds
 * in rather than takes from the preset ({@link BUILT_IN_CLEARS}), which no
 * removal expresses; undefined for any other declaration.
 */
function builtInClear(declaration: ThemeDeclaration): ManualStepKind | undefined {
	return isClear(declaration) ? BUILT_IN_CLEARS.get(declaration.property) : undefined;
}

/** Who ships the scale a namespace clear removes, as its note says it, by whether the preset and Rainbow Index each do. */
const SHIPPED_BY = {
	preset: "The preset above ships it",
	own: "Rainbow Index ships it",
	both: "The preset above ships it, and so does Rainbow Index",
} as const;

/**
 * The removals one `--<namespace>-*: initial` becomes.
 *
 * Tailwind clears a namespace with one line; the only spelling here is one
 * removal per token, so the tokens the preset ships, and those Rainbow Index
 * ships itself, are written out with `initial`, under a note, because a wall of
 * removals with nothing to explain it reads like a generator that lost its mind
 * rather than like the clear it is. The clear asked for the scale to hold
 * nothing the file doesn't declare, whoever ships the rest. A token the file
 * goes on to declare overwrites its own removal, the same last wins the rest of
 * this translation relies on.
 *
 * A clear of something built in is reported first, and then clears what the
 * preset ships in the namespace, so both halves are said. A namespace nothing
 * ships is already clear, and writes nothing. A shadow family's clear needs
 * saying, because the preset ships those as `@utility` blocks — and
 * `--drop-shadow-md: initial` and `--drop-shadow-*: initial` have the same
 * answer, because the thing they clear is the same thing.
 */
function clearNamespace(
	reading: Reading,
	declaration: ThemeDeclaration,
	{ directive, family }: TargetOf<"namespace">,
	block: number,
): void {
	const builtIn = builtInClear(declaration);
	if (builtIn !== undefined) reading.steps.push(manualStep(builtIn, foundOf(declaration)));
	if (family !== null) {
		reading.steps.push(manualStep("clear/shadow-family", foundOf(declaration), family));
	}
	const { preset, shipped } = tokensAClearRemoves(directive);
	if (directive === null || preset.length + shipped.length === 0) {
		drop(reading, declaration, block);
		return;
	}
	const by = SHIPPED_BY[shipped.length === 0 ? "preset" : preset.length === 0 ? "own" : "both"];
	const note = `/* \`${declaration.property}: initial\` cleared this scale. ${by}, so each of its tokens is removed again. */`;
	writeRemovals(reading, directive, [...preset, ...shipped], declaration.comments, note, block);
}

/**
 * `--*: initial`: reported, because what it cleared is the preset import, and
 * written as the removals of what Rainbow Index ships itself
 * ({@link SHIPPED_SCALES}), which deleting that import leaves standing.
 */
function clearAll(
	reading: Reading,
	declaration: ThemeDeclaration,
	_: unknown,
	block: number,
): void {
	reading.steps.push(manualStep("clear/all", foundOf(declaration), [...SHIPPED_SCALES.keys()]));
	const note = `/* \`${declaration.property}: initial\` cleared the whole theme. Rainbow Index ships this scale, so each of its tokens is removed. */`;
	for (const [directive, tokens] of SHIPPED_SCALES) {
		writeRemovals(reading, directive, tokens, NO_COMMENTS, note, block);
	}
	drop(reading, declaration, block);
}

/**
 * `token: initial` for each of `tokens`, in `directive`'s block: the first
 * carries `comments` and the note that says why they are there, so the run of
 * removals reads as the clear it is.
 */
function writeRemovals(
	reading: Reading,
	directive: string,
	tokens: readonly string[],
	comments: Comments,
	note: string,
	block: number,
): void {
	const bucket = bucketFor(reading, directive);
	for (const [index, token] of tokens.entries()) {
		const said =
			index === 0 ? { before: [...comments.before, note], after: comments.after } : NO_COMMENTS;
		setEntry(bucket, token, { property: token, value: "initial", comments: said }, block);
	}
}

/** A value in a namespace with no counterpart: kept in `:root` where its table says, or dropped. */
function keepOrDrop(
	reading: Reading,
	declaration: ThemeDeclaration,
	{ keep }: TargetOf<"unsupported">,
	block: number,
): void {
	if (keep) setRoot(reading, declaration, block);
	else drop(reading, declaration, block);
}

/** The {@link Target} of one kind. */
type TargetOf<K extends Target["kind"]> = Extract<Target, { readonly kind: K }>;

/** Put one declaration whose key's target is `target` into the reading. */
type Placer<K extends Target["kind"]> = (
	reading: Reading,
	declaration: ThemeDeclaration,
	target: TargetOf<K>,
	block: number,
) => void;

/**
 * Where a key of one kind puts its declaration: `home` for a value, and
 * `onClear` for a clear (`initial`) where a clear means something other than a
 * value put in the same place.
 */
interface Placement<K extends Target["kind"]> {
	readonly home: Placer<K>;
	readonly onClear?: Placer<K>;
}

/**
 * Where each kind of key puts its declaration.
 *
 * `initial` is the removal spelling in both grammars, so a clear is placed as
 * a value is, except where a kind says otherwise:
 *
 * - A token of a directive's: a clear of something this compiler builds in
 *   rather than takes from the preset has no removal, and is reported.
 * - A shadow size: its family is shipped as `@utility` blocks, which no removal
 *   reaches.
 * - A namespace with no counterpart: the opposite request from a value in it,
 *   "stop shipping this", not "ship it another way" — and there is nothing to
 *   stop. One whose values are kept in `:root` keeps the clear there too.
 * - `--*` and `--<namespace>-*`: the whole default theme, and one namespace of
 *   it. With any other value the key names no token, and Tailwind emits nothing
 *   for it.
 */
const PLACEMENTS: { readonly [K in Target["kind"]]: Placement<K> } = {
	entry: {
		home: (reading, declaration, { directive, token }, block) =>
			setEntry(bucketFor(reading, directive), token, declaration, block),
		onClear: (reading, declaration, target, block) => {
			const builtIn = builtInClear(declaration);
			if (builtIn === undefined) {
				PLACEMENTS.entry.home(reading, declaration, target, block);
				return;
			}
			reading.steps.push(manualStep(builtIn, foundOf(declaration)));
			drop(reading, declaration, block);
		},
	},
	root: { home: (reading, declaration, _, block) => setRoot(reading, declaration, block) },
	modifier: {
		home: (reading, declaration, target, block) =>
			reading.theme.modifiers.push({ ...target, declaration, block }),
	},
	utility: {
		home: setUtility,
		onClear: (reading, declaration, { family }, block) => {
			reading.steps.push(manualStep("clear/shadow-family", foundOf(declaration), family));
			drop(reading, declaration, block);
		},
	},
	unsupported: {
		home: (reading, declaration, target, block) => {
			reading.steps.push(manualStep(target.step, foundOf(declaration), target.prefix));
			keepOrDrop(reading, declaration, target, block);
		},
		onClear: (reading, declaration, target, block) => {
			reading.steps.push(manualStep("clear/no-counterpart", foundOf(declaration), target.prefix));
			keepOrDrop(reading, declaration, target, block);
		},
	},
	all: {
		home: (reading, declaration, _, block) => drop(reading, declaration, block),
		onClear: clearAll,
	},
	namespace: {
		home: (reading, declaration, _, block) => drop(reading, declaration, block),
		onClear: clearNamespace,
	},
};

/**
 * The targets that take no `!important`: a directive entry, a modifier of one,
 * and an `@utility`. None takes one, and a token is a value: under Tailwind the
 * flag made the custom property win its own cascade, and a class reading it
 * never saw it. `:root` keeps it, as written. A clear of something built in is
 * reported as that alone.
 */
const TAKES_NO_IMPORTANT: ReadonlySet<Target["kind"]> = new Set(["entry", "modifier", "utility"]);

/**
 * Put one `@theme` declaration where its key's `target` says
 * ({@link PLACEMENTS}). `block` is the block it is read from, which keeps the
 * comments of one that lands in no entry.
 */
function place<K extends Target["kind"]>(
	reading: Reading,
	declaration: ThemeDeclaration,
	target: TargetOf<K>,
	block: number,
): void {
	const kind: K = target.kind;
	if (
		declaration.important === true &&
		TAKES_NO_IMPORTANT.has(kind) &&
		builtInClear(declaration) === undefined
	) {
		reading.steps.push(manualStep("theme/important", foundOf(declaration)));
	}
	const { home, onClear }: Placement<K> = PLACEMENTS[kind];
	((isClear(declaration) && onClear) || home)(reading, declaration, target, block);
}

/**
 * Read one `@theme` block into the reading: each declaration placed, and the
 * block kept with what its body holds that has no translation, which is
 * carried through where the block was ({@link themeBlockSplices}).
 *
 * The comments above the block describe what it declares, so they go with its
 * first token, or stay where the block was when it declares none. The comments
 * its body closes with stay there too, after those of what it dropped.
 */
export function translateTheme(reading: Reading, statement: Statement): void {
	const { rule, comments } = statement;
	if (rule.body === null) {
		removeStatement(reading, statement);
		return;
	}
	if (topLevelCSSWords(rule.prelude).includes("inline")) {
		reading.steps.push(manualStep("theme/inline", `@theme ${rule.prelude}`));
	}
	const body = readThemeBody(rule.body);
	const [first, ...rest] = body.declarations;
	const declarations =
		first === undefined
			? []
			: [
					{ ...first, comments: mergeComments({ before: comments, after: [] }, first.comments) },
					...rest,
				];
	const block = reading.themeBlocks.length;
	for (const declaration of declarations) {
		place(reading, declaration, target(declaration.property), block);
	}
	reading.handedBack.push({ block, comments: body.closing });
	for (const frames of body.keyframes) reading.keyframes.set(frames.name, frames);
	reading.themeBlocks.push({
		start: statement.withComments,
		end: rule.end,
		carried: first === undefined ? [...comments, ...body.carried] : body.carried,
		keyframes: body.keyframes,
	});
}

/**
 * Each `@theme` block's replacement where it stood: what it carries through,
 * the comments `handedBack` to it, in the order they were, and the keyframes
 * it held that `stays` keeps there.
 */
export function themeBlockSplices(
	blocks: readonly ThemeBlock[],
	handedBack: readonly HandedBack[],
	stays: (name: string) => boolean,
): Splice[] {
	return blocks.map(({ start, end, carried, keyframes }, block) => ({
		start,
		end,
		text: [
			...carried,
			...handedBack.filter((given) => given.block === block).flatMap(({ comments }) => comments),
			...keyframes.filter(({ name }) => stays(name)).map(printKeyframes),
		].join("\n"),
	}));
}

/**
 * Report each `@font` entry of `theme` the compiler reads as something other
 * than what is written: a family name holding a character a family name can't,
 * say, which it reduces to a family nobody has. The entry is written all the
 * same, for the build to report as well: what it should name is a person's to
 * say.
 */
export function reportFontFamilies(theme: Theme): StepOutput {
	const steps: ManualStep[] = [];
	for (const [slot, entry] of theme.directives.get("font") ?? []) {
		if (entry.kind === "removal") continue;
		for (const diagnostic of saidOfEntry("font", slot, entry)) {
			steps.push(manualStep("theme/font-reads-differently", entry.found, diagnostic.message));
		}
	}
	return { steps };
}
