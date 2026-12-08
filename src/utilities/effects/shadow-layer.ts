/**
 * The colour slot inside a shadow value: the grammar that finds which token of
 * a layer is its colour, and the rewrite that wraps it.
 *
 * A shadow utility and a shadow-colour utility are two separate classes that
 * have to meet on one element: `shadow-md` sets the geometry, `shadow-red-500`
 * sets the colour. They meet through a custom property, and the only place that
 * property can be read is inside the shadow value itself — which is why the
 * value has to be rewritten from
 *
 *     0 4px 6px -1px rgb(0 0 0 / 0.1)
 * to
 *     0 4px 6px -1px var(--ri-shadow-color, rgb(0 0 0 / 0.1))
 *
 * The obvious alternative — leave the utility as `--ri-shadow: var(--shadow-md)`
 * and put the slot inside the `:root` token — does not work, and not for a
 * subtle reason: `var()` inside a custom property is substituted when that
 * property is computed on the element it is DECLARED on. A slot written into
 * `:root`'s `--shadow-md` resolves against `:root`, where no utility has set a
 * colour, so it bakes in its own fallback before it ever reaches the element.
 * Verified in a browser, not reasoned about. Tailwind inlines for the same
 * reason.
 *
 * The slot's name is a parameter, so the grammar knows no slot by name: which
 * slots the engine uses, and what a `/alpha` does to one, are not its to say.
 * The value is read like every other value the compiler reads — its layers by the lexer, a layer's
 * words by css/top-level.ts and calls by css/calls.ts, a trailing `!important` by css/rule-body.ts —
 * and the keyword lists come from css/keywords.ts.
 */

import { COLOR_FUNCTIONS, CSS_WIDE_KEYWORDS, MATH_FUNCTIONS } from "../../css/keywords.js";
import { VALUE_TEXT } from "../../css/lexer.js";
import { splitTopLevel, topLevelCSSWordSpans } from "../../css/top-level.js";
import { startsWithNumber } from "../../css/numbers.js";
import { splitImportant } from "../../css/rule-body.js";
import { type Call, callAt, varArgument } from "../../css/calls.js";
import { asciiLowercase } from "../../chars.js";
import { trimCSSWhitespace } from "../../css/whitespace.js";

/**
 * The math functions the shadow grammar counts as an
 * offset: `calc()` and the three comparison functions return the length they
 * are given, so `calc(1px + 2px) 0 2px red` has two lengths. The trigonometric
 * and exponential functions return a number, which no shadow position takes.
 */
const LENGTH_MATH_FUNCTIONS: ReadonlySet<string> = new Set(
	MATH_FUNCTIONS.filter((fn) => fn === "calc" || fn === "clamp" || fn === "min" || fn === "max"),
);

/** Words that occupy no position in a shadow layer's grammar. */
const SHADOW_KEYWORDS: ReadonlySet<string> = new Set([...CSS_WIDE_KEYWORDS, "inset"]);

/** One top-level word of a layer (css/top-level.ts), and the call it is, if it is one. */
interface Token {
	start: number;
	end: number;
	text: string;
	/** The call when the word is one call, `name(…)`; null for any other word. */
	call: Call | null;
}

/** A layer's top-level words: a call — `rgb(0 0 0 / 0.1)` — is one, with its name. */
function tokenizeLayer(layer: string): Token[] {
	return topLevelCSSWordSpans(layer).map(([start, end]) => {
		const call = callAt(layer, start);
		return { start, end, text: layer.slice(start, end), call: call?.end === end ? call : null };
	});
}

/**
 * Which token of a layer is its colour; `"implied"` when the layer has offsets
 * and no colour token, so its colour is the browser's; null when the layer is
 * not a shape this reads.
 *
 * The decision follows the shadow grammar rather than a colour regex, because a
 * bare identifier can be a named colour (`red`) or a custom-property reference
 * or nothing recognisable, and guessing wrong turns a shadow into a colour:
 *
 * - A colour function or a `#hex` is unambiguous: it is the colour.
 * - Fewer than two length tokens means this is not a shadow layer at all — a
 *   bare `var(--shadow-md)` from an `@shadow` alias, a `shadow-(--x)` custom
 *   property, or a keyword like `none`. This rule is what keeps aliases and
 *   custom properties working.
 * - Otherwise the layer has offsets, so a single leftover non-length token is
 *   the colour, and no leftover token means the colour is implied.
 * - Two or more leftover tokens is not a shape this can reason about.
 *
 * The last two rules diverge from Tailwind on `1px red` and `0 1px 2px red blue`,
 * which it slots and this leaves alone. Both are invalid `box-shadow` values —
 * one offset, and two colours — so neither renders either way, and recognising
 * a bare keyword there would spend the CSS colour names on values a browser
 * rejects.
 */
function colorPosition(tokens: readonly Token[]): Token | "implied" | null {
	let lengths = 0;
	const others: Token[] = [];
	for (const token of tokens) {
		const name = token.call?.name;
		if (name !== undefined) {
			if (COLOR_FUNCTIONS.has(name)) return token;
			// A math function that returns a length occupies an offset position.
			if (LENGTH_MATH_FUNCTIONS.has(name)) lengths++;
			else others.push(token);
		} else if (token.text.startsWith("#")) {
			return token;
		} else if (startsWithNumber(token.text)) {
			// An offset, or a blur or spread radius.
			lengths++;
		} else if (!SHADOW_KEYWORDS.has(asciiLowercase(token.text))) {
			others.push(token);
		}
	}
	if (lengths < 2) return null;
	if (others.length === 0) return "implied";
	return others.length === 1 ? others[0] : null;
}

/**
 * Whether a token already reads `colorVar`, by that exact name. The preset's own
 * generated bodies come back through the engine as arbitrary values, and an
 * author can write the slot by hand, so a colour is never wrapped twice.
 */
function readsSlot(token: Token, colorVar: string): boolean {
	return token.call?.name === "var" && varArgument(token.call.inner).name === colorVar;
}

/**
 * One layer, trimmed, with its colour reading the slot and its own colour as the
 * fallback. A layer {@link colorPosition} cannot read comes back as it is.
 */
function slotLayer(layer: string, colorVar: string): string {
	// `@shadow { x: 0 1px 2px !important; }` keeps the bang in the stored value,
	// and the word reader would take it for the layer's colour. Hoist it, rewrite
	// what is left, and put it back on the end where CSS expects it, as written.
	const { value: core, important } = splitImportant(layer);
	const tail = important === null ? "" : ` ${important}`;
	const color = colorPosition(tokenizeLayer(core));
	if (color === null) return layer;
	if (color === "implied") return `${core} var(${colorVar}, currentColor)${tail}`;
	if (readsSlot(color, colorVar)) return layer;
	return `${core.slice(0, color.start)}var(${colorVar}, ${color.text})${core.slice(color.end)}${tail}`;
}

/**
 * Give every layer of a shadow value a colour slot, one string per layer.
 *
 * Layers rather than a joined string because `drop-shadow()` takes exactly one
 * shadow: a two-layer value has to become two space-separated `drop-shadow(…)`
 * calls, not one call with two arguments. Every other family joins with `", "`.
 * The layers are split on the top-level commas — a comma inside
 * `rgb(0 0 0 / 0.1)` or `var(--x, 0 1px)` belongs to that function.
 *
 * @param value the shadow value, one or more comma-separated layers
 * @param colorVar the custom property a colour utility writes, e.g. `--ri-shadow-color`
 */
export function withShadowColorSlotLayers(value: string, colorVar: string): string[] {
	return splitTopLevel(value, ",", VALUE_TEXT).map((layer) =>
		slotLayer(trimCSSWhitespace(layer), colorVar),
	);
}
