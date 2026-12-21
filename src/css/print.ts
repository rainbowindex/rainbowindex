/**
 * How CSS is written: a declaration, a block, a body indented under its
 * prelude. A writer of CSS text prints through here, so a stylesheet has one
 * layout, and a change to it is a change here.
 *
 * Two indents, for two readers: what a build emits is indented two spaces a
 * level ({@link INDENT}), and a stylesheet written for a person to keep
 * editing — the migrator's — one tab ({@link SOURCE_INDENT}), as the
 * directives' own documentation writes them.
 */

import { trimCSSWhitespace } from "./whitespace.js";

/** One level of a built stylesheet's indentation. */
const INDENT = "  ";

/** One level of a stylesheet written for its author to keep. */
export const SOURCE_INDENT = "\t";

/** A declaration of the token layer: the variable, and the value it holds. */
export type TokenDeclaration = readonly [name: string, value: string];

/** `name: value`, with ` !important` when it is: a declaration before the `;` that ends it. */
export function declarationText(name: string, value: string, important = false): string {
	return `${name}: ${value}${important ? " !important" : ""}`;
}

/** A declaration as a block holds it: `name: value;`. */
export function printDeclaration(name: string, value: string, important = false): string {
	return `${declarationText(name, value, important)};`;
}

/** A token declaration as a block holds it: `--name: value;`. */
export function printTokenDeclaration([name, value]: TokenDeclaration): string {
	return printDeclaration(name, value);
}

/** CSS `text` with every line indented. A blank line stays blank rather than becoming trailing space. */
function indentLines(text: string, indent = INDENT): string {
	return text
		.split("\n")
		.map((line) => (trimCSSWhitespace(line) === "" ? "" : `${indent}${line}`))
		.join("\n");
}

/** How a block is laid out, past what it holds. */
export interface BlockLayout {
	/** One level of indentation: {@link INDENT}, or {@link SOURCE_INDENT} in a stylesheet an author keeps. */
	readonly indent?: string;
	/** A comment the block's opening line ends with, as the author wrote it there: `key { /* why *\/`. */
	readonly comment?: string;
}

/**
 * `prelude { … }`: each of `body` — a declaration, a nested block, a comment,
 * any of it spanning lines — on its own line, indented one level.
 */
export function printBlock(
	prelude: string,
	body: string | readonly string[],
	{ indent = INDENT, comment }: BlockLayout = {},
): string {
	const text = typeof body === "string" ? body : body.join("\n");
	const opening = comment === undefined || comment === "" ? "{" : `{ ${comment}`;
	return `${prelude} ${opening}\n${indentLines(text, indent)}\n}`;
}

/**
 * `prelude { … }` around `inner` as it stands, unindented: an at-rule wrapped
 * around rules already printed — a variant's `@media` around a class's rule,
 * an `@import`'s condition around the file, the base layer around the
 * preflight — so the rules read the same wrapped or not.
 */
export function wrapBlock(prelude: string, inner: string): string {
	return `${prelude} {\n${inner}\n}`;
}

/** Declarations under one selector, one a line: `:root { … }`. */
export function printTokenBlock(
	selector: string,
	declarations: readonly TokenDeclaration[],
): string {
	return printBlock(selector, declarations.map(printTokenDeclaration));
}

/**
 * A custom-property registration: the structured form of a CSS `@property` rule,
 * from an `@register` directive or an engine slot (`SlotRegistration`). `syntax`
 * is stored already quoted (e.g. `"<length>"`) so it can be emitted verbatim.
 * `initial` is optional only when `syntax` is the universal `"*"`; the parser
 * drops typed registrations that lack one (a typed `@property` without
 * `initial-value` is invalid CSS and silently ignored by browsers).
 */
export interface PropertyRegistration {
	readonly name: string;
	readonly syntax: string;
	/** Whether the property inherits; false where it is left out. */
	readonly inherits?: boolean;
	readonly initial?: string;
}

/** One `@property` rule. */
export function propertyBlock({
	name,
	syntax,
	initial,
	inherits = false,
}: PropertyRegistration): string {
	return printBlock(`@property ${name}`, [
		printDeclaration("syntax", syntax),
		printDeclaration("inherits", String(inherits)),
		...(initial === undefined ? [] : [printDeclaration("initial-value", initial)]),
	]);
}

/** A value that is `light` in light mode and `dark` in dark mode, following `color-scheme`. */
export function lightDark(light: string, dark: string): string {
	return `light-dark(${light}, ${dark})`;
}
