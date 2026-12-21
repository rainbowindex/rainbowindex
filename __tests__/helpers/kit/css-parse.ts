/**
 * lightningcss as the suites' parse oracle: the one place a suite asks whether
 * text is CSS a parser accepts, and what that parser reads in it. A suite that
 * calls `transform` itself spells the file name, the buffer and the recovery
 * policy again, and one that forgets `errorRecovery` where it means to list
 * every problem gets the first one thrown instead.
 */

import { type CustomAtRules, type Targets, type TransformOptions, transform } from "lightningcss";

/** How the oracle prints: minified or not, lowered for `targets` or not. */
export interface ParseOptions {
	readonly minify?: boolean;
	readonly targets?: Targets;
}

/** What a reading asks of `transform` beyond the text: everything but the file and its bytes. */
type RunOptions = Omit<TransformOptions<CustomAtRules>, "filename" | "code">;

/** The one call of `transform`: `css` as a file the oracle names, recovering past each error unless told not to. */
function run(css: string, { errorRecovery = true, ...rest }: RunOptions = {}) {
	return transform({ filename: "x.css", code: Buffer.from(css), errorRecovery, ...rest });
}

/** `css` parsed with no recovery and printed back: an error anywhere throws. */
export function parsed(css: string, { minify = false, targets }: ParseOptions = {}): string {
	return run(css, { errorRecovery: false, minify, targets }).code.toString();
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
export const cssWarnings = (css: string): string[] =>
	run(css).warnings.map((warning) => warning.message);

/** `css` printed by the oracle, recovering past each error: two texts that mean the same print the same. */
export const normalized = (css: string): string => run(css).code.toString();

/** `css` walked by `visitor`, recovering past each error: for a reading the ones below do not cover. */
export function visit(css: string, visitor: NonNullable<RunOptions["visitor"]>): void {
	run(css, { visitor });
}

/** The property of every declaration lightningcss reads in `css`, in order, recovering past each error. */
export function declaredProperties(css: string): string[] {
	const properties: string[] = [];
	visit(css, { Declaration: (declaration) => void properties.push(declaration.property) });
	return properties;
}

/** The kind of every rule lightningcss reads in `css` (`style`, `media`, `keyframes`, …), in order. */
export function ruleKinds(css: string): string[] {
	const kinds: string[] = [];
	visit(css, { Rule: (rule) => void kinds.push(rule.type) });
	return kinds;
}
