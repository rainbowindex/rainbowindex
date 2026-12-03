/** Container queries and anchor positioning: `@container`, `@anchor`, `position-area`. */

import { CSS_CUSTOM_IDENT_RE } from "../css/names.js";
import { readBracketAfterSlash } from "../vocabulary/rule-text.js";
import { type UtilityContext, type UtilityResolver, wholeCSS } from "./context.js";
import { multi, single, type UtilityResult } from "./result.js";
import { staticTable } from "./static-table.js";
import { type Family, resolverRows } from "./roots/types.js";
import { STATICS_ONLY } from "./value-space.js";

const ANCHOR_STATICS = staticTable([
	{
		root: "@container",
		property: "container-type",
		values: { "": "inline-size", normal: "normal" },
	},
	// Anchor positioning — static position-area keywords
	{
		root: "position-area",
		property: "position-area",
		values: {
			top: "top",
			bottom: "bottom",
			left: "left",
			right: "right",
			center: "center",
			start: "start",
			end: "end",
			"self-start": "self-start",
			"self-end": "self-end",
			"top-left": "top left",
			"top-center": "top center",
			"top-right": "top right",
			"bottom-left": "bottom left",
			"bottom-center": "bottom center",
			"bottom-right": "bottom right",
			"center-left": "center left",
			"center-right": "center right",
			"top-span-all": "top span-all",
			"bottom-span-all": "bottom span-all",
			"left-span-all": "left span-all",
			"right-span-all": "right span-all",
			"span-all": "span-all",
		},
	},
	{ root: "anchor-scope", property: "anchor-scope", values: ["all", "none"] },
]);

/** An anchor named in a class: arbitrary, or a custom ident written as `--<name>`. */
function anchorName(
	property: string,
	arbitrary: string | null,
	name: string,
): UtilityResult | null {
	if (arbitrary !== null) return single(property, arbitrary);
	return CSS_CUSTOM_IDENT_RE.test(name) ? single(property, `--${name}`) : null;
}

/** `anchor-scope-{name}` — scope anchor visibility. */
function resolveAnchorScope(ctx: UtilityContext): UtilityResult | null {
	return anchorName("anchor-scope", wholeCSS(ctx), ctx.value);
}

/**
 * `@container/{name}`, `@anchor/{name}`, `@anchor-to/{name}` — each names a CSS
 * custom ident after a `/`, as the bare root's modifier. Names are validated
 * against the custom-ident grammar to prevent at-rule injection.
 */
function resolveContainer({ bare, modifier }: UtilityContext): UtilityResult | null {
	if (!bare || modifier === null || !CSS_CUSTOM_IDENT_RE.test(modifier)) return null;
	return multi(["container-type", "inline-size"], ["container-name", modifier]);
}

/** `@anchor/{name}` names the element an anchor, and `@anchor-to/{name}` positions it against one. */
const anchorRoot =
	(property: string): UtilityResolver =>
	({ bare, modifier }) =>
		!bare || modifier === null
			? null
			: anchorName(property, readBracketAfterSlash(modifier), modifier);

const ANCHOR_ROOTS: Readonly<Record<"@anchor" | "@anchor-to", UtilityResolver>> = Object.freeze({
	"@anchor": anchorRoot("anchor-name"),
	"@anchor-to": anchorRoot("position-anchor"),
});

/** The anchor and container roots and statics. */
export const ANCHORS: Family = {
	rows: [
		{ roots: ["anchor-scope"], resolvers: [resolveAnchorScope], kinds: STATICS_ONLY },
		// The name these take is a CSS custom ident, spelled after a `/`:
		// `@container/main` is `container-name: main`.
		{
			roots: ["@container"],
			resolvers: [resolveContainer],
			kinds: STATICS_ONLY,
			bareModifier: true,
		},
		...resolverRows(ANCHOR_ROOTS, { kinds: STATICS_ONLY, bareModifier: true }),
	],
	statics: ANCHOR_STATICS,
};
