/**
 * The condition after an `@import`'s target, read as CSS Cascade 5 spells it:
 * `layer` or `layer(<name>)`, then `supports(<condition>)`, then a media query
 * list, each optional and in that order. Read into the at-rules a file inlined
 * in its place is wrapped in, the way postcss-import, and so Vite, wraps one:
 * the media query list outermost and the layer innermost, `supports(display:
 * grid)` as `@supports (display: grid)`, and a bare `layer` an anonymous
 * `@layer`. CSS-level: what an import means to the compiler is not read here.
 */

import { asciiLowercase } from "../chars.js";
import { trimCSSWhitespaceStart } from "./whitespace.js";
import { callAt } from "./calls.js";
import { nameEnd } from "./names.js";
import { wrapBlock } from "./print.js";

/** One at-rule a conditioned import is inlined inside: `@layer base`, `@media screen`. */
export interface ConditionWrapper {
	readonly name: "media" | "supports" | "layer";
	readonly params: string;
}

/** The call named `name` at the start of `text`: what it holds, and what follows it. */
function leadingCall(text: string, name: string): { inside: string; rest: string } | null {
	const call = callAt(text, 0);
	if (call === null || call.name !== name) return null;
	return {
		inside: call.inner,
		rest: trimCSSWhitespaceStart(text.slice(call.end)),
	};
}

/** The at-rules `condition` spells, outermost first; none for an unconditional import. */
export function conditionWrappers(condition: string): ConditionWrapper[] {
	let rest = condition;
	let layer: string | null = null;
	const layerCall = leadingCall(rest, "layer");
	if (layerCall !== null) {
		layer = layerCall.inside;
		rest = layerCall.rest;
	} else if (asciiLowercase(rest.slice(0, nameEnd(rest, 0))) === "layer") {
		layer = "";
		rest = trimCSSWhitespaceStart(rest.slice("layer".length));
	}
	let supports: string | null = null;
	const supportsCall = leadingCall(rest, "supports");
	if (supportsCall !== null) {
		supports = supportsCall.inside;
		rest = supportsCall.rest;
	}
	const wrappers: ConditionWrapper[] = [];
	if (rest !== "") wrappers.push({ name: "media", params: rest });
	if (supports !== null) wrappers.push({ name: "supports", params: `(${supports})` });
	if (layer !== null) wrappers.push({ name: "layer", params: layer });
	return wrappers;
}

/** A wrapper as the at-rule it opens: `@layer base`, `@media screen`. */
export function openingOf({ name, params }: ConditionWrapper): string {
	return `@${name}${params === "" ? "" : ` ${params}`}`;
}

/** `text` inside the at-rules a condition spells, outermost first. */
export function wrapIn(text: string, wrappers: readonly ConditionWrapper[]): string {
	return wrappers.reduceRight((inner, wrapper) => wrapBlock(openingOf(wrapper), inner), text);
}
