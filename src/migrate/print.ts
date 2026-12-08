/**
 * How the migrated stylesheet writes what the translation made: a block, a
 * directive's entries, a `@keyframes`, a shadow's `@utility`, a `@custom`, the
 * `@color dark` setting. Every block the migration writes is printed here, and
 * so is every one an oracle probe asks the compiler about (oracle.ts), so a
 * probe reads the text the file will hold.
 */

import { trimCSSWhitespace } from "../css/whitespace.js";
import { printBlock, printDeclaration, SOURCE_INDENT, wrapBlock } from "../css/print.js";
import { writtenScaleKey } from "../theme/scales.js";
import type { Bucket, CustomVariantText, Entry, Keyframes, ShadowUtility } from "./model.js";

/** A block of the migrated stylesheet, its opening line ending with `comments`. */
export function printSourceBlock(
	prelude: string,
	body: string | readonly string[],
	comments: readonly string[] = [],
): string {
	return printBlock(prelude, body, { indent: SOURCE_INDENT, comment: comments.join(" ") });
}

/** A scale entry as a directive's body writes it: `key: value;`. */
export function printScaleEntry(name: string, value: string): string {
	return printDeclaration(writtenScaleKey(name), value);
}

/** Comments on a line, after what the line holds. */
function trailing(comments: readonly string[]): string {
	return comments.map((comment) => ` ${comment}`).join("");
}

/** One entry's lines: the comments above it, then the entry, with the comments beside it. */
function printEntry(name: string, entry: Entry): string[] {
	const { before, after } = entry.comments;
	if (entry.nested === null) {
		return [...before, `${printScaleEntry(name, entry.value)}${trailing(after)}`];
	}
	return [
		...before,
		printSourceBlock(
			writtenScaleKey(name),
			[printDeclaration(entry.nested.key, entry.value), ...entry.nested.lines],
			after,
		),
	];
}

/** A directive block, `@color`, or `:root`: one entry per line, each with its comments. */
export function printBucket(selector: string, bucket: Bucket): string {
	return printSourceBlock(
		selector,
		[...bucket].flatMap(([name, entry]) => printEntry(name, entry)),
	);
}

/**
 * A block body's lines, each one level deeper per block it sits in: the
 * indentation it came in with dropped, and the depth read off the braces — a
 * line that ends in `{` opens a level, one that starts with `}` closes it — so
 * the printer indents it wherever it lands. A `}` with no level open stays at
 * the body's own.
 */
function bodyLines(body: string): string[] {
	let depth = 0;
	const lines: string[] = [];
	for (const line of body.split("\n").map(trimCSSWhitespace)) {
		if (line === "") continue;
		if (line.startsWith("}")) depth = Math.max(0, depth - 1);
		lines.push(SOURCE_INDENT.repeat(depth) + line);
		if (line.endsWith("{")) depth++;
	}
	return lines;
}

/** A `@keyframes` block, its body's blocks nested as they were written. */
export function printKeyframes({ name, body }: Keyframes): string {
	return printSourceBlock(`@keyframes ${name}`, bodyLines(body));
}

/** A shadow size's `@utility` block, under the comments its declaration came with. */
export function printShadowUtility(name: string, { declarations, entry }: ShadowUtility): string {
	return [
		...entry.comments.before,
		printSourceBlock(
			`@utility ${name}`,
			declarations.map(({ property, value, important }) =>
				printDeclaration(property, value, important),
			),
			entry.comments.after,
		),
	].join("\n");
}

/** `variant` as the `@custom` that declares it under `name`. */
export function printCustom(variant: CustomVariantText, name: string): string {
	return variant.form === "inline"
		? `@custom ${name} ${variant.rest};`
		: wrapBlock(`@custom ${name}`, trimCSSWhitespace(variant.body));
}

/**
 * A dark selector as `@color dark { variant: selector(…) }` takes it: quoted,
 * which is the canonical spelling and the one Biome's CSS parser reads, in
 * whichever quote the selector leaves free. One holding both is written bare,
 * which the grammar still reads.
 */
function quoteSelector(selector: string): string {
	if (!selector.includes('"')) return `"${selector}"`;
	return selector.includes("'") ? selector : `'${selector}'`;
}

/** The declaration of `@color dark` that makes `dark:` follow `selector`. */
export function printDarkVariant(selector: string): string {
	return `variant: selector(${quoteSelector(selector)});`;
}

/** The `@color dark` block that makes `dark:` follow `selector`. */
export function printDarkBlock(selector: string): string {
	return printSourceBlock("@color dark", [printDarkVariant(selector)]);
}
