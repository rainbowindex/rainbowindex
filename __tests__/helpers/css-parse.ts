/**
 * lightningcss as the suites' parse oracle: the one place a suite asks whether
 * text is CSS a parser accepts, and what that parser reads in it. A suite that
 * calls `transform` itself spells the file name, the buffer and the recovery
 * policy again, and one that forgets `errorRecovery` where it means to list
 * every problem gets the first one thrown instead.
 */

import { type Targets, transform } from "lightningcss";

/** How the oracle prints: minified or not, lowered for `targets` or not. */
export interface ParseOptions {
	readonly minify?: boolean;
	readonly targets?: Targets;
}

/** `css` parsed with no recovery and printed back: an error anywhere throws. */
export function parsed(css: string, { minify = false, targets }: ParseOptions = {}): string {
	return transform({ filename: "x.css", code: Buffer.from(css), minify, targets }).code.toString();
}

/** `css` lowered for `targets` (nesting resolved, colours folded), as a build for them prints it. */
export const lowered = (css: string, targets: Targets): string => parsed(css, { targets });

/** Why `css` does not parse, with no recovery: `null` when it does. */
export function parseError(css: string): string | null {
	try {
		parsed(css);
		return null;
	} catch (error) {
		return (error as Error).message;
	}
}

/** What lightningcss warns of in `css`, recovering past each error: none when it all parses. */
export function cssWarnings(css: string): string[] {
	const { warnings } = transform({
		filename: "x.css",
		code: Buffer.from(css),
		errorRecovery: true,
	});
	return warnings.map((warning) => warning.message);
}

/** `css` printed by the oracle, recovering past each error: two texts that mean the same print the same. */
export const normalized = (css: string): string =>
	transform({ filename: "x.css", code: Buffer.from(css), errorRecovery: true }).code.toString();

/** The property of every declaration lightningcss reads in `css`, in order, recovering past each error. */
export function declaredProperties(css: string): string[] {
	const properties: string[] = [];
	transform({
		filename: "x.css",
		code: Buffer.from(css),
		errorRecovery: true,
		visitor: { Declaration: (declaration) => void properties.push(declaration.property) },
	});
	return properties;
}

/** The kind of every rule lightningcss reads in `css` (`style`, `media`, `keyframes`, …), in order. */
export function ruleKinds(css: string): string[] {
	const kinds: string[] = [];
	transform({
		filename: "x.css",
		code: Buffer.from(css),
		errorRecovery: true,
		visitor: { Rule: (rule) => void kinds.push(rule.type) },
	});
	return kinds;
}
