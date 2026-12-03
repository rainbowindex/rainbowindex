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
 * all. {@link place} says it, in the arms where a clear differs from a value.
 *
 * Most of it is the lookup. What a lookup cannot do — per-token modifiers
 * that land on another entry (modifiers.ts), animations joined to keyframes
 * that may be declared anywhere in the file (keyframes.ts) — runs once every
 * block has been read.
 */

import { topLevelCSSWords } from "../css/top-level.js";
import {
	type Declaration,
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
	writtenValue,
} from "./model.js";
import { saidOfEntry } from "./oracle.js";
import { BUILT_IN_CLEARS, PRESET_SCALES } from "./preset-scales.js";
import { printKeyframes } from "./print.js";
import { type ShadowKey, shadowDeclarations } from "./shadows.js";
import { removeStatement } from "./statements.js";
import { type ManualStep, manualStep } from "./steps.js";
import { readThemeBody, type Target, target } from "./theme.js";

/**
 * `declaration` as an entry, after the comments of the `earlier` one it
 * replaces: last wins, and no comment is lost.
 */
function entryOf(declaration: Declaration, block: number, earlier: Entry | undefined): Entry {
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
	declaration: Declaration,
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
function drop(reading: Reading, declaration: Declaration, block: number): void {
	reading.handedBack.push(handBack(declaration.comments, block));
}

/**
 * A shadow size, as its `@utility`. A value the family's arbitrary form cannot
 * carry is a utility to write by hand.
 */
function setUtility(
	reading: Reading,
	{ family, utility }: ShadowKey,
	declaration: Declaration,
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
function setRoot(reading: Reading, declaration: Declaration, block: number): void {
	const { property, comments } = declaration;
	setEntry(
		reading.theme.root,
		property,
		{ property, value: writtenValue(declaration), comments },
		block,
	);
}

/**
 * The removals one `--<namespace>-*: initial` becomes.
 *
 * Tailwind clears a namespace with one line; the only spelling here is one
 * removal per token, so the tokens the preset ships are written out with
 * `initial`, under a note, because a wall of removals with nothing to explain it
 * reads like a generator that lost its mind rather than like the clear it is. A
 * token the file goes on to declare overwrites its own removal, the same last
 * wins the rest of this translation relies on.
 *
 * A namespace nothing ships is already clear, and writes nothing. A shadow
 * family's clear needs saying, because the preset ships those as `@utility`
 * blocks — and `--drop-shadow-md: initial` and `--drop-shadow-*: initial` have
 * the same answer, because the thing they clear is the same thing.
 */
function clearNamespace(
	reading: Reading,
	{ directive, family }: Extract<Target, { kind: "namespace" }>,
	declaration: Declaration,
	block: number,
): void {
	if (family !== null) {
		reading.steps.push(manualStep("clear/shadow-family", foundOf(declaration), family));
	}
	const tokens = directive === null ? undefined : PRESET_SCALES.get(directive);
	if (directive === null || tokens === undefined) {
		drop(reading, declaration, block);
		return;
	}
	const bucket = bucketFor(reading, directive);
	const note = `/* \`${declaration.property}: initial\` cleared this scale. The preset above ships it, so each of its tokens is removed again. */`;
	for (const [index, token] of tokens.entries()) {
		const comments =
			index === 0
				? { before: [...declaration.comments.before, note], after: declaration.comments.after }
				: NO_COMMENTS;
		setEntry(bucket, token, { property: token, value: "initial", comments }, block);
	}
}

/**
 * The targets that take no `!important`: a directive entry, a modifier of one,
 * and an `@utility`. None takes one, and a token is a value: under Tailwind the
 * flag made the custom property win its own cascade, and a class reading it
 * never saw it. `:root` keeps it, as written.
 */
const TAKES_NO_IMPORTANT: ReadonlySet<Target["kind"]> = new Set(["entry", "modifier", "utility"]);

/**
 * Put one `@theme` declaration where its key's `target` says. `block` is the
 * block it is read from, which keeps the comments of one that lands in no entry.
 *
 * A clear of something this compiler builds in rather than takes from the
 * preset has no removal, and is reported whatever its target; a namespace's
 * goes on to clear what the preset ships in it, so both halves are said. Past
 * that, a clear is placed as a value is, except where the arms say otherwise:
 *
 * - A shadow size: its family is shipped as `@utility` blocks, which no removal
 *   reaches.
 * - A namespace with no counterpart: the opposite request from a value in it,
 *   "stop shipping this", not "ship it another way" — and there is nothing to
 *   stop. One whose values are kept in `:root` keeps the clear there too.
 * - `--*` and `--<namespace>-*`: the whole default theme, and one namespace of
 *   it. With any other value the key names no token, and Tailwind emits nothing
 *   for it.
 */
function place(reading: Reading, declaration: Declaration, target: Target, block: number): void {
	const { steps } = reading;
	const found = foundOf(declaration);
	const clear = isClear(declaration);
	const builtIn = clear ? BUILT_IN_CLEARS.get(declaration.property) : undefined;
	if (builtIn !== undefined) {
		steps.push(manualStep(builtIn, found));
		if (target.kind === "namespace") clearNamespace(reading, target, declaration, block);
		else drop(reading, declaration, block);
		return;
	}
	if (declaration.important === true && TAKES_NO_IMPORTANT.has(target.kind)) {
		steps.push(manualStep("theme/important", found));
	}
	switch (target.kind) {
		case "entry":
			setEntry(bucketFor(reading, target.directive), target.token, declaration, block);
			return;
		case "root":
			setRoot(reading, declaration, block);
			return;
		case "modifier":
			reading.theme.modifiers.push({ ...target, declaration, block });
			return;
		case "utility":
			if (!clear) {
				setUtility(reading, target, declaration, block);
				return;
			}
			steps.push(manualStep("clear/shadow-family", found, target.family));
			drop(reading, declaration, block);
			return;
		case "unsupported":
			steps.push(
				clear
					? manualStep("clear/no-counterpart", found, target.prefix)
					: manualStep(target.step, found, target.prefix),
			);
			if (target.keep) setRoot(reading, declaration, block);
			else drop(reading, declaration, block);
			return;
		case "all":
			if (clear) steps.push(manualStep("clear/all", found));
			drop(reading, declaration, block);
			return;
		case "namespace":
			if (clear) clearNamespace(reading, target, declaration, block);
			else drop(reading, declaration, block);
			return;
	}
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
