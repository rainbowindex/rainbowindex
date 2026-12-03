/**
 * The cascade group of every property a built-in utility emits — the data
 * behind cascade/ordering.ts. `__tests__/cascade/property-groups.test.ts`
 * compiles the whole class surface and fails on a property this table leaves
 * out, which would otherwise sort with the properties nothing names: last,
 * wherever its family is.
 *
 * Shorthands take lower numbers than their longhands within each family, so a
 * shorthand's rule emits first and `p-4 pt-8` refines rather than resets: the
 * shorthands and what they set are the vocabulary's (vocabulary/properties.ts,
 * `SHORTHANDS`), and property-groups.test.ts holds every pair of them to it. A
 * physical property is not written here: it takes the group of the logical
 * property it stands for (`LOGICAL_TO_PHYSICAL`, read below), so `m-4 mt-8`,
 * `m-4 mbs-8` and `m-4 mt-physical-8` resolve the same way. Nor is a slot
 * variable: it takes the lowest group of the properties that read it
 * (slot-readers.generated.ts, read below), so `blur-sm`'s `--ri-blur` sorts
 * with `filter`. The slots written here are the ones that sort apart from
 * their readers, each with its reason, and the ones no class reads. A property
 * no other one covers takes its family's place. What a group number means for
 * a rule's position is ordering.ts's business; this file is the table.
 */

import { LOGICAL_TO_PHYSICAL } from "../vocabulary/properties.js";
import { SLOT_READERS } from "./slot-readers.generated.js";

/**
 * Null prototype: keys come from user input (arbitrary properties, variant
 * names), so a plain object would resolve names like "constructor" through
 * the prototype chain to a non-numeric "group" and corrupt the sort key.
 */
export const PROPERTY_GROUPS: Record<string, number> = Object.assign(Object.create(null), {
	// `all` is the shorthand of every property but the custom ones, so it comes
	// before them all: `[all:unset] block` resets and then sets `display`. Left
	// unknown, it would sort last and wipe what it was listed with.
	all: 0,

	// Container
	"container-type": 1,
	"container-name": 2,
	// The range a `fluid-<name>` scope hands its descendants' fluid values: a
	// scope, as a container's name is.
	"--fluid-scope-min": 2,
	"--fluid-scope-max": 2,

	// Anchor positioning
	"anchor-name": 3,

	// Position
	position: 4,
	"z-index": 5,
	order: 6,
	"position-anchor": 7,
	"position-area": 8,
	"anchor-scope": 9,

	// Inset (shorthand → longhand ordering)
	inset: 10,
	"inset-inline": 11,
	"inset-block": 12,
	"inset-inline-start": 13,
	"inset-inline-end": 14,
	"inset-block-start": 15,
	"inset-block-end": 16,

	// Visibility / Display
	visibility: 20,
	float: 21,
	clear: 22,
	"box-sizing": 39,
	display: 40,

	// Margin (shorthand → longhand)
	margin: 30,
	"margin-inline": 31,
	"margin-block": 32,
	"margin-inline-start": 33,
	"margin-inline-end": 34,
	"margin-block-start": 35,
	"margin-block-end": 36,

	// Flex / Grid container
	"flex-direction": 41,
	"flex-wrap": 42,
	flex: 43,
	"flex-grow": 44,
	"flex-shrink": 45,
	"flex-basis": 46,
	"grid-template-columns": 47,
	"grid-template-rows": 48,
	"grid-auto-flow": 49,
	"grid-auto-columns": 49,
	"grid-auto-rows": 49,
	"grid-column": 49,
	"grid-column-start": 50,
	"grid-column-end": 50,
	"grid-row": 49,
	"grid-row-start": 50,
	"grid-row-end": 50,

	// Sizing, written logically: `width` takes the group of `inline-size`.
	"inline-size": 51,
	"min-inline-size": 52,
	"max-inline-size": 53,
	"block-size": 54,
	"min-block-size": 55,
	"max-block-size": 56,
	"field-sizing": 57,

	// Alignment
	"place-items": 59,
	"place-content": 59,
	"place-self": 59,
	"align-items": 60,
	"align-self": 61,
	"align-content": 62,
	"justify-content": 63,
	"justify-items": 64,
	"justify-self": 65,
	gap: 66,
	"column-gap": 67,
	"row-gap": 68,

	// Aspect ratio
	"aspect-ratio": 70,
	columns: 71,

	// Object
	"object-fit": 72,
	"object-position": 73,

	// Border radius (shorthand → longhand). The scale a numeric radius is
	// multiplied by is read by the radius, so it takes the shorthand's group
	// (below); a `corner-*` shape resets it, and setting a second group sorts the
	// shape ahead of a `rounded-scale-*` beside it.
	"border-radius": 80,
	"border-start-start-radius": 81,
	"border-start-end-radius": 81,
	"border-end-start-radius": 81,
	"border-end-end-radius": 81,

	// Border — the `border` shorthand, then width and style (shorthand →
	// longhand). A width and a style longhand of the same edge share a group:
	// they set different properties, so neither can override the other.
	border: 82,
	"border-width": 83,
	"border-style": 84,
	"border-inline-width": 85,
	"border-inline-style": 85,
	"border-block-width": 86,
	"border-block-style": 86,
	"border-inline-start-width": 87,
	"border-inline-end-width": 87,
	"border-block-start-width": 87,
	"border-block-end-width": 87,
	"border-inline-start-style": 87,
	"border-inline-end-style": 87,
	"border-block-start-style": 87,
	"border-block-end-style": 87,

	// Border color (shorthand → longhand)
	"border-color": 89,
	"border-inline-color": 90,
	"border-block-color": 90,
	"border-inline-start-color": 91,
	"border-inline-end-color": 91,
	"border-block-start-color": 91,
	"border-block-end-color": 91,

	// Background / Gradients — the `background` shorthand resets every
	// longhand, the image included, so it comes before all of them.
	background: 92,
	"background-image": 93,
	// via-* must cascade after from-*/to-* so its 3-stop --ri-gradient-stops
	// wins. A rule sorts by the lowest group it sets, so every declaration of
	// via-* sits above the stop variables from-*/to-* set: the via variable,
	// and the stops list all three write.
	"--ri-gradient-stops": 94,
	"--ri-gradient-via": 94,
	"--ri-gradient-via-position": 94,
	"background-position": 94,
	"background-size": 94,
	"background-color": 96,
	"background-repeat": 97,
	"background-attachment": 97,
	"background-clip": 97,
	"background-origin": 97,
	"background-blend-mode": 98,

	// Padding (shorthand → longhand)
	padding: 100,
	"padding-inline": 101,
	"padding-block": 102,
	"padding-inline-start": 103,
	"padding-inline-end": 104,
	"padding-block-start": 105,
	"padding-block-end": 106,

	// Typography
	"font-family": 110,
	"font-size": 111,
	// Both pick a face of the family.
	"font-weight": 112,
	"font-stretch": 112,
	color: 113,
	"line-height": 114,
	"letter-spacing": 115,
	"text-align": 116,
	"text-indent": 116,
	"text-transform": 117,
	"text-wrap": 118,
	// How white space renders: collapsed or kept, and how wide a tab is.
	"white-space": 119,
	"tab-size": 119,
	"text-decoration": 120,
	"text-decoration-line": 121,
	"text-decoration-color": 121,
	"text-decoration-style": 122,
	"text-decoration-thickness": 123,
	"text-underline-offset": 123,
	"text-overflow": 124,
	"vertical-align": 124,
	// The legacy line clamp: `display: -webkit-box` and these two, which only
	// clamp together. They cut text off as `text-overflow` does.
	"-webkit-box-orient": 124,
	"-webkit-line-clamp": 124,
	"font-style": 125,
	"font-feature-settings": 126,
	// The numeric glyph alternates, which pick the OpenType features
	// `font-feature-settings` sets by tag; the slots are what the
	// `font-variant-numeric` of a numeric utility reads.
	"font-variant-numeric": 126,
	"font-variation-settings": 127,
	"-webkit-font-smoothing": 128,
	"-moz-osx-font-smoothing": 128,

	"list-style-type": 128,
	"list-style-position": 129,
	"list-style-image": 129,

	// Content
	content: 130,

	// Overflow
	overflow: 131,
	"overflow-x": 132,
	"overflow-y": 133,

	// Overscroll (shorthand before longhands, mirroring overflow)
	"overscroll-behavior": 134,
	"overscroll-behavior-x": 135,
	"overscroll-behavior-y": 136,

	// Effects — the shadow families' slots take the box-shadow group from what
	// reads them, read at use time, so their order within a rule is for
	// determinism only.
	opacity: 140,
	"box-shadow": 141,
	"text-shadow": 141,
	outline: 142,
	"outline-style": 143,
	"outline-width": 143,
	"outline-color": 144,
	"outline-offset": 145,

	// Filter
	filter: 150,
	"backdrop-filter": 151,

	// Mask — composable stop vars (154) cascade before the image (155); the
	// standalone longhands (156) follow. Vars share a group like --ri-gradient-*.
	"--ri-mask-linear": 154,
	"--ri-mask-radial": 154,
	"--ri-mask-conic": 154,
	"--ri-mask-top": 154,
	"--ri-mask-right": 154,
	"--ri-mask-bottom": 154,
	"--ri-mask-left": 154,
	"--ri-mask-linear-from": 154,
	"--ri-mask-linear-to": 154,
	"--ri-mask-linear-from-position": 154,
	"--ri-mask-linear-to-position": 154,
	"--ri-mask-linear-position": 154,
	"--ri-mask-top-from": 154,
	"--ri-mask-top-to": 154,
	"--ri-mask-top-from-position": 154,
	"--ri-mask-top-to-position": 154,
	"--ri-mask-right-from": 154,
	"--ri-mask-right-to": 154,
	"--ri-mask-right-from-position": 154,
	"--ri-mask-right-to-position": 154,
	"--ri-mask-bottom-from": 154,
	"--ri-mask-bottom-to": 154,
	"--ri-mask-bottom-from-position": 154,
	"--ri-mask-bottom-to-position": 154,
	"--ri-mask-left-from": 154,
	"--ri-mask-left-to": 154,
	"--ri-mask-left-from-position": 154,
	"--ri-mask-left-to-position": 154,
	"--ri-mask-radial-from": 154,
	"--ri-mask-radial-to": 154,
	"--ri-mask-radial-from-position": 154,
	"--ri-mask-radial-to-position": 154,
	"--ri-mask-radial-shape": 154,
	"--ri-mask-radial-size": 154,
	"--ri-mask-radial-position": 154,
	"--ri-mask-conic-from": 154,
	"--ri-mask-conic-to": 154,
	"--ri-mask-conic-from-position": 154,
	"--ri-mask-conic-to-position": 154,
	"--ri-mask-conic-position": 154,
	"mask-image": 155,
	"mask-clip": 156,
	"mask-composite": 156,
	"mask-mode": 156,
	"mask-origin": 156,
	"mask-position": 156,
	"mask-repeat": 156,
	"mask-size": 156,
	"mask-type": 156,
	"clip-path": 157,

	// Transforms
	transform: 160,
	"--ri-translate-x": 161,
	"--ri-translate-y": 161,
	"--ri-translate-z": 161,
	// The whole-property `translate` sorts after the axis variables, not with
	// them. `translate-none` and `translate-3d` are the utilities whose first
	// declaration is the shorthand, and both are meant to win over an axis utility
	// beside them: a reset that loses to `translate-x-4` resets nothing, and
	// `translate-3d` re-emits the shorthand with the Z axis in it. Tailwind orders
	// them last for the same reason.
	translate: 162,
	rotate: 163,
	scale: 164,
	zoom: 165,
	// Where a transform is anchored, the perspective it is seen through, and how
	// its 3D result renders. None covers another, so each pair shares a group.
	"transform-origin": 166,
	"transform-box": 166,
	perspective: 167,
	"perspective-origin": 167,
	"transform-style": 168,
	"backface-visibility": 168,

	// Transition / Animation
	transition: 170,
	"transition-property": 171,
	"transition-duration": 172,
	"transition-timing-function": 173,
	"transition-delay": 174,
	"transition-behavior": 175,
	animation: 180,
	"animation-name": 181,
	"animation-duration": 182,
	"animation-timing-function": 183,
	"animation-delay": 184,
	"animation-iteration-count": 185,
	"animation-fill-mode": 186,
	"animation-direction": 186,
	"animation-play-state": 187,
	"--ri-enter-opacity": 180,
	"--ri-exit-opacity": 180,
	"--ri-enter-scale": 180,
	"--ri-exit-scale": 180,
	"--ri-enter-rotate": 180,
	"--ri-exit-rotate": 180,
	"--ri-enter-translate-x": 180,
	"--ri-enter-translate-y": 180,
	"--ri-exit-translate-x": 180,
	"--ri-exit-translate-y": 180,
	"--ri-enter-blur": 180,
	"--ri-exit-blur": 180,

	// Interactivity
	cursor: 190,
	"user-select": 191,
	"pointer-events": 192,
	resize: 193,
	"touch-action": 194,
	appearance: 195,
	"accent-color": 196,
	"caret-color": 197,
	fill: 198,
	stroke: 199,
	"stroke-width": 199,
	"stroke-dasharray": 199,
	"stroke-dashoffset": 199,
	"stroke-linecap": 199,
	"stroke-linejoin": 199,
	"stroke-miterlimit": 199,
	"stroke-opacity": 199,
	"paint-order": 199,
	"vector-effect": 199,

	// Scroll margin/padding
	"scroll-margin": 200,
	"scroll-margin-inline": 201,
	"scroll-margin-block": 202,
	"scroll-margin-inline-start": 203,
	"scroll-margin-inline-end": 203,
	"scroll-margin-block-start": 203,
	"scroll-margin-block-end": 203,
	"scroll-padding": 204,
	"scroll-padding-inline": 205,
	"scroll-padding-block": 206,
	"scroll-padding-inline-start": 207,
	"scroll-padding-inline-end": 207,
	"scroll-padding-block-start": 207,
	"scroll-padding-block-end": 207,
	// Scroll snap — the container's type and the strictness it reads, then
	// where a child snaps.
	"scroll-snap-type": 208,
	"scroll-snap-align": 209,
	"scroll-snap-stop": 209,

	// Break
	"break-before": 210,
	"break-after": 211,
	"break-inside": 212,
	"box-decoration-break": 213,
	"-webkit-box-decoration-break": 213,

	// Misc
	"overflow-wrap": 220,
	"word-break": 221,
	hyphens: 222,
	contain: 224,
	"will-change": 225,
	"scroll-behavior": 226,
	// Table layout.
	"table-layout": 227,
	"caption-side": 227,
	"border-collapse": 227,
	"border-spacing": 228,
	isolation: 228,
	"mix-blend-mode": 229,
	"corner-shape": 230,
	"color-scheme": 231,
	"forced-color-adjust": 231,
	"interpolate-size": 232,
	"scrollbar-width": 233,
	"scrollbar-color": 233,
	"scrollbar-gutter": 234,
});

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
