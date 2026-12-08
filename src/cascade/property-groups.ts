/**
 * The cascade group of every property a built-in utility emits — the data
 * behind cascade/ordering.ts. `__tests__/cascade/property-groups.test.ts`
 * compiles the whole class surface and fails on a property this table leaves
 * out, which would otherwise sort with the properties nothing names: last,
 * wherever its family is.
 *
 * The table is the groups in cascade order, and a group's number is its index:
 * only the order of two groups means anything. A row is one group: its
 * properties set different things and none covers another, so neither can
 * override the other, and between two rules that set them alone the selector
 * decides. A property takes a row of its own unless it is written into one.
 *
 * Shorthands come before their longhands within each family, so a shorthand's
 * rule emits first and `p-4 pt-8` refines rather than resets: the shorthands
 * and what they set are the vocabulary's (vocabulary/properties.ts,
 * `SHORTHANDS`), and property-groups.test.ts holds every pair of them to it. A
 * physical property is not written here: it takes the group of the logical
 * property it stands for (`LOGICAL_TO_PHYSICAL`, read below), so `m-4 mt-8`,
 * `m-4 mbs-8` and `m-4 mt-physical-8` resolve the same way. Nor is a slot
 * variable: it takes the lowest group of the properties that read it
 * (slot-readers.generated.ts, read below), so `blur-sm`'s `--ri-blur` sorts
 * with `filter`. The slots written here are the ones that sort apart from
 * their readers, each with its reason, and the ones no class reads. A property
 * no other one covers takes its family's place. What a group means for a
 * rule's position is ordering.ts's business; this file is the table.
 */

import { LOGICAL_TO_PHYSICAL } from "../vocabulary/properties.js";
import { SLOT_READERS } from "./slot-readers.generated.js";

/** The property groups, in cascade order: a row is one group, numbered by its index. */
export const GROUPED_PROPERTIES: readonly (readonly string[])[] = [
	// `all` is the shorthand of every property but the custom ones, so it comes
	// before them all: `[all:unset] block` resets and then sets `display`. Left
	// unknown, it would sort last and wipe what it was listed with.
	["all"],

	// Container
	["container-type"],
	// The range a `fluid-<name>` scope hands its descendants' fluid values: a
	// scope, as a container's name is.
	["container-name", "--fluid-scope-min", "--fluid-scope-max"],

	// Anchor positioning
	["anchor-name"],

	// Position
	["position"],
	["z-index"],
	["order"],
	["position-anchor"],
	["position-area"],
	["anchor-scope"],

	// Inset (shorthand → longhand ordering)
	["inset"],
	["inset-inline"],
	["inset-block"],
	["inset-inline-start"],
	["inset-inline-end"],
	["inset-block-start"],
	["inset-block-end"],

	// Visibility
	["visibility"],
	["float"],
	["clear"],

	// Margin (shorthand → longhand)
	["margin"],
	["margin-inline"],
	["margin-block"],
	["margin-inline-start"],
	["margin-inline-end"],
	["margin-block-start"],
	["margin-block-end"],

	// Display
	["box-sizing"],
	["display"],

	// Flex / Grid container
	["flex-direction"],
	["flex-wrap"],
	["flex"],
	["flex-grow"],
	["flex-shrink"],
	["flex-basis"],
	["grid-template-columns"],
	["grid-template-rows"],
	["grid-auto-flow", "grid-auto-columns", "grid-auto-rows", "grid-column", "grid-row"],
	["grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end"],

	// Sizing, written logically: `width` takes the group of `inline-size`.
	["inline-size"],
	["min-inline-size"],
	["max-inline-size"],
	["block-size"],
	["min-block-size"],
	["max-block-size"],
	["field-sizing"],

	// Alignment
	["place-items", "place-content", "place-self"],
	["align-items"],
	["align-self"],
	["align-content"],
	["justify-content"],
	["justify-items"],
	["justify-self"],
	["gap"],
	["column-gap"],
	["row-gap"],

	// Aspect ratio
	["aspect-ratio"],
	["columns"],

	// Object
	["object-fit"],
	["object-position"],

	// Border radius (shorthand → longhand). The scale a numeric radius is
	// multiplied by is read by the radius, so it takes the shorthand's group
	// (below); a `corner-*` shape resets it, and setting a second group sorts the
	// shape ahead of a `rounded-scale-*` beside it.
	["border-radius"],
	[
		"border-start-start-radius",
		"border-start-end-radius",
		"border-end-start-radius",
		"border-end-end-radius",
	],

	// Border — the `border` shorthand, then width and style (shorthand →
	// longhand). A width and a style longhand of the same edge share a group:
	// they set different properties, so neither can override the other.
	["border"],
	["border-width"],
	["border-style"],
	["border-inline-width", "border-inline-style"],
	["border-block-width", "border-block-style"],
	[
		"border-inline-start-width",
		"border-inline-end-width",
		"border-block-start-width",
		"border-block-end-width",
		"border-inline-start-style",
		"border-inline-end-style",
		"border-block-start-style",
		"border-block-end-style",
	],

	// Border color (shorthand → longhand)
	["border-color"],
	["border-inline-color", "border-block-color"],
	[
		"border-inline-start-color",
		"border-inline-end-color",
		"border-block-start-color",
		"border-block-end-color",
	],

	// Background / Gradients — the `background` shorthand resets every
	// longhand, the image included, so it comes before all of them.
	["background"],
	["background-image"],
	// via-* must cascade after from-*/to-* so its 3-stop --ri-gradient-stops
	// wins. A rule sorts by the lowest group it sets, so every declaration of
	// via-* sits above the stop variables from-*/to-* set: the via variable,
	// and the stops list all three write.
	[
		"--ri-gradient-stops",
		"--ri-gradient-via",
		"--ri-gradient-via-position",
		"background-position",
		"background-size",
	],
	["background-color"],
	["background-repeat", "background-attachment", "background-clip", "background-origin"],
	["background-blend-mode"],

	// Padding (shorthand → longhand)
	["padding"],
	["padding-inline"],
	["padding-block"],
	["padding-inline-start"],
	["padding-inline-end"],
	["padding-block-start"],
	["padding-block-end"],

	// Typography
	["font-family"],
	["font-size"],
	// Both pick a face of the family.
	["font-weight", "font-stretch"],
	["color"],
	["line-height"],
	["letter-spacing"],
	["text-align", "text-indent"],
	["text-transform"],
	["text-wrap"],
	// How white space renders: collapsed or kept, and how wide a tab is.
	["white-space", "tab-size"],
	["text-decoration"],
	["text-decoration-line", "text-decoration-color"],
	["text-decoration-style"],
	["text-decoration-thickness", "text-underline-offset"],
	// The legacy line clamp: `display: -webkit-box` and these two, which only
	// clamp together. They cut text off as `text-overflow` does.
	["text-overflow", "vertical-align", "-webkit-box-orient", "-webkit-line-clamp"],
	["font-style"],
	// The numeric glyph alternates, which pick the OpenType features
	// `font-feature-settings` sets by tag; the slots are what the
	// `font-variant-numeric` of a numeric utility reads.
	["font-feature-settings", "font-variant-numeric"],
	["font-variation-settings"],
	["-webkit-font-smoothing", "-moz-osx-font-smoothing"],

	// List style
	["list-style-type"],
	["list-style-position", "list-style-image"],

	// Content
	["content"],

	// Overflow
	["overflow"],
	["overflow-x"],
	["overflow-y"],

	// Overscroll (shorthand before longhands, mirroring overflow)
	["overscroll-behavior"],
	["overscroll-behavior-x"],
	["overscroll-behavior-y"],

	// Effects — the shadow families' slots take the box-shadow group from what
	// reads them, read at use time, so their order within a rule is for
	// determinism only.
	["opacity"],
	["box-shadow", "text-shadow"],
	["outline"],
	["outline-style", "outline-width"],
	["outline-color"],
	["outline-offset"],

	// Filter
	["filter"],
	["backdrop-filter"],

	// Mask — the composable stop vars cascade before the image; the standalone
	// longhands follow. The vars share a group, as --ri-gradient-* do.
	[
		"--ri-mask-linear",
		"--ri-mask-radial",
		"--ri-mask-conic",
		"--ri-mask-top",
		"--ri-mask-right",
		"--ri-mask-bottom",
		"--ri-mask-left",
		"--ri-mask-linear-from",
		"--ri-mask-linear-to",
		"--ri-mask-linear-from-position",
		"--ri-mask-linear-to-position",
		"--ri-mask-linear-position",
		"--ri-mask-top-from",
		"--ri-mask-top-to",
		"--ri-mask-top-from-position",
		"--ri-mask-top-to-position",
		"--ri-mask-right-from",
		"--ri-mask-right-to",
		"--ri-mask-right-from-position",
		"--ri-mask-right-to-position",
		"--ri-mask-bottom-from",
		"--ri-mask-bottom-to",
		"--ri-mask-bottom-from-position",
		"--ri-mask-bottom-to-position",
		"--ri-mask-left-from",
		"--ri-mask-left-to",
		"--ri-mask-left-from-position",
		"--ri-mask-left-to-position",
		"--ri-mask-radial-from",
		"--ri-mask-radial-to",
		"--ri-mask-radial-from-position",
		"--ri-mask-radial-to-position",
		"--ri-mask-radial-shape",
		"--ri-mask-radial-size",
		"--ri-mask-radial-position",
		"--ri-mask-conic-from",
		"--ri-mask-conic-to",
		"--ri-mask-conic-from-position",
		"--ri-mask-conic-to-position",
		"--ri-mask-conic-position",
	],
	["mask-image"],
	[
		"mask-clip",
		"mask-composite",
		"mask-mode",
		"mask-origin",
		"mask-position",
		"mask-repeat",
		"mask-size",
		"mask-type",
	],
	["clip-path"],

	// Transforms
	["transform"],
	["--ri-translate-x", "--ri-translate-y", "--ri-translate-z"],
	// The whole-property `translate` sorts after the axis variables, not with
	// them. `translate-none` and `translate-3d` are the utilities whose first
	// declaration is the shorthand, and both are meant to win over an axis utility
	// beside them: a reset that loses to `translate-x-4` resets nothing, and
	// `translate-3d` re-emits the shorthand with the Z axis in it. Tailwind orders
	// them last for the same reason.
	["translate"],
	["rotate"],
	["scale"],
	["zoom"],
	// Where a transform is anchored, the perspective it is seen through, and how
	// its 3D result renders. None covers another, so each pair shares a group.
	["transform-origin", "transform-box"],
	["perspective", "perspective-origin"],
	["transform-style", "backface-visibility"],

	// Transition / Animation
	["transition"],
	["transition-property"],
	["transition-duration"],
	["transition-timing-function"],
	["transition-delay"],
	["transition-behavior"],
	// The enter/exit slots are read by the `enter`/`exit` keyframes, never by a
	// property, so they sort with the animation that runs those keyframes.
	[
		"animation",
		"--ri-enter-opacity",
		"--ri-exit-opacity",
		"--ri-enter-scale",
		"--ri-exit-scale",
		"--ri-enter-rotate",
		"--ri-exit-rotate",
		"--ri-enter-translate-x",
		"--ri-enter-translate-y",
		"--ri-exit-translate-x",
		"--ri-exit-translate-y",
		"--ri-enter-blur",
		"--ri-exit-blur",
	],
	["animation-name"],
	["animation-duration"],
	["animation-timing-function"],
	["animation-delay"],
	["animation-iteration-count"],
	["animation-fill-mode", "animation-direction"],
	["animation-play-state"],

	// Interactivity
	["cursor"],
	["user-select"],
	["pointer-events"],
	["resize"],
	["touch-action"],
	["appearance"],
	["accent-color"],
	["caret-color"],
	["fill"],
	[
		"stroke",
		"stroke-width",
		"stroke-dasharray",
		"stroke-dashoffset",
		"stroke-linecap",
		"stroke-linejoin",
		"stroke-miterlimit",
		"stroke-opacity",
		"paint-order",
		"vector-effect",
	],

	// Scroll margin/padding
	["scroll-margin"],
	["scroll-margin-inline"],
	["scroll-margin-block"],
	[
		"scroll-margin-inline-start",
		"scroll-margin-inline-end",
		"scroll-margin-block-start",
		"scroll-margin-block-end",
	],
	["scroll-padding"],
	["scroll-padding-inline"],
	["scroll-padding-block"],
	[
		"scroll-padding-inline-start",
		"scroll-padding-inline-end",
		"scroll-padding-block-start",
		"scroll-padding-block-end",
	],
	// Scroll snap — the container's type and the strictness it reads, then
	// where a child snaps.
	["scroll-snap-type"],
	["scroll-snap-align", "scroll-snap-stop"],

	// Break
	["break-before"],
	["break-after"],
	["break-inside"],
	["box-decoration-break", "-webkit-box-decoration-break"],

	// Misc
	["overflow-wrap"],
	["word-break"],
	["hyphens"],
	["contain"],
	["will-change"],
	["scroll-behavior"],
	// Table layout.
	["table-layout", "caption-side", "border-collapse"],
	["border-spacing"],
	// Compositing: a stacking context, and how the element blends into it.
	["isolation"],
	["mix-blend-mode"],
	["corner-shape"],
	["color-scheme", "forced-color-adjust"],
	["interpolate-size"],
	["scrollbar-width", "scrollbar-color"],
	["scrollbar-gutter"],
];

/**
 * Each property's group: its row's index in {@link GROUPED_PROPERTIES}.
 *
 * Null prototype: keys come from user input (arbitrary properties, variant
 * names), so a plain object would resolve names like "constructor" through
 * the prototype chain to a non-numeric "group" and corrupt the sort key.
 */
export const PROPERTY_GROUPS: Record<string, number> = Object.assign(
	Object.create(null),
	Object.fromEntries(
		GROUPED_PROPERTIES.flatMap((properties, group) =>
			properties.map((property) => [property, group] as const),
		),
	),
);

// The physical properties: each that one logical property lands on alone takes
// that property's group. An axis lands on two (`padding-inline` on
// `padding-left` and `padding-right`), each of which an end already names.
for (const [logical, physical] of Object.entries(LOGICAL_TO_PHYSICAL)) {
	const group = PROPERTY_GROUPS[logical];
	if (physical.length === 1 && group !== undefined) PROPERTY_GROUPS[physical[0]] ??= group;
}
// The slot variables: each the table does not place takes the lowest group of
// the properties that read it. The flag `space-x-*` margins read sorts with the
// first margin it turns around, and a divider's with its widths: `space-x-4`
// resets the flag and sets two groups, so it sorts ahead of `space-x-reverse`,
// which sets only the flag.
for (const [slot, readers] of Object.entries(SLOT_READERS)) {
	const groups = readers.flatMap((reader) => PROPERTY_GROUPS[reader] ?? []);
	if (groups.length > 0) PROPERTY_GROUPS[slot] ??= Math.min(...groups);
}
Object.freeze(PROPERTY_GROUPS);
