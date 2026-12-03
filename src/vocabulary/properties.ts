/**
 * How CSS properties relate to each other: which longhands a shorthand sets,
 * and which physical properties a logical one lands on.
 *
 * Three layers read the same relation. The merge expands a claim on a
 * shorthand to its longhands (merge/props.ts); the cascade numbers a shorthand
 * before its longhands and gives a physical property its logical one's group
 * (cascade/property-groups.ts); the utilities write the physical properties
 * the `-physical-` infix asks for (utilities/index.ts). Each derives what it
 * needs from the tables here, so a property added once is added for all three.
 *
 * Browser-safe, importing nothing: the merge ships to the browser inside `ri()`.
 * Every table has a null prototype, so a bare lookup of a user-derived
 * property name is own-key safe.
 */

/**
 * Shorthand CSS properties → the longhands each DIRECTLY sets. `padding` sets
 * `padding-inline` and `padding-block`, each of which is a shorthand again; a
 * reader that wants every leaf takes the closure (merge/props.ts).
 *
 * `filter` and `backdrop-filter` are no shorthands, and have no row: every
 * composable member of those families emits the shared property as its second
 * declaration, so a row read as a claim would make `grayscale` claim
 * `--ri-blur` and drop the `blur-sm` it composes with (merge/static-props.generated.ts,
 * `FILTER_SLOTS`).
 */
export const SHORTHANDS: Readonly<Record<string, readonly string[]>> = Object.freeze(
	Object.assign(Object.create(null), {
		padding: ["padding-inline", "padding-block"],
		"padding-inline": ["padding-inline-start", "padding-inline-end"],
		"padding-block": ["padding-block-start", "padding-block-end"],
		margin: ["margin-inline", "margin-block"],
		"margin-inline": ["margin-inline-start", "margin-inline-end"],
		"margin-block": ["margin-block-start", "margin-block-end"],
		gap: ["column-gap", "row-gap"],
		inset: ["inset-inline", "inset-block"],
		"inset-inline": ["inset-inline-start", "inset-inline-end"],
		"inset-block": ["inset-block-start", "inset-block-end"],
		"border-width": ["border-inline-width", "border-block-width"],
		"border-inline-width": ["border-inline-start-width", "border-inline-end-width"],
		"border-block-width": ["border-block-start-width", "border-block-end-width"],
		// Full `border` shorthand ([border:…] arbitrary properties / custom
		// utilities) — the closure reaches every width/style/color leaf.
		border: ["border-width", "border-style", "border-color"],
		"border-radius": [
			"border-start-start-radius",
			"border-start-end-radius",
			"border-end-start-radius",
			"border-end-end-radius",
		],
		overflow: ["overflow-x", "overflow-y"],
		"overscroll-behavior": ["overscroll-behavior-x", "overscroll-behavior-y"],
		"border-color": ["border-inline-color", "border-block-color"],
		"border-inline-color": ["border-inline-start-color", "border-inline-end-color"],
		"border-block-color": ["border-block-start-color", "border-block-end-color"],
		"border-style": ["border-inline-style", "border-block-style"],
		"border-inline-style": ["border-inline-start-style", "border-inline-end-style"],
		"border-block-style": ["border-block-start-style", "border-block-end-style"],
		"scroll-margin": ["scroll-margin-inline", "scroll-margin-block"],
		"scroll-margin-inline": ["scroll-margin-inline-start", "scroll-margin-inline-end"],
		"scroll-margin-block": ["scroll-margin-block-start", "scroll-margin-block-end"],
		"scroll-padding": ["scroll-padding-inline", "scroll-padding-block"],
		"scroll-padding-inline": ["scroll-padding-inline-start", "scroll-padding-inline-end"],
		"scroll-padding-block": ["scroll-padding-block-start", "scroll-padding-block-end"],
		flex: ["flex-grow", "flex-shrink", "flex-basis"],
		transition: [
			"transition-property",
			"transition-duration",
			"transition-timing-function",
			"transition-delay",
		],
		animation: [
			"animation-name",
			"animation-duration",
			"animation-timing-function",
			"animation-delay",
			"animation-iteration-count",
			"animation-direction",
			"animation-fill-mode",
			"animation-play-state",
		],
		"text-decoration": [
			"text-decoration-line",
			"text-decoration-style",
			"text-decoration-color",
			"text-decoration-thickness",
		],
		outline: ["outline-width", "outline-style", "outline-color"],
		"grid-column": ["grid-column-start", "grid-column-end"],
		"grid-row": ["grid-row-start", "grid-row-end"],
		background: [
			"background-color",
			"background-image",
			"background-size",
			"background-position",
			"background-repeat",
			"background-attachment",
			"background-origin",
			"background-clip",
		],
		"place-items": ["align-items", "justify-items"],
		"place-content": ["align-content", "justify-content"],
		"place-self": ["align-self", "justify-self"],
	}),
);

/** A logical position: an axis, or one end of one. */
export type Position =
	| "inline"
	| "block"
	| "inline-start"
	| "inline-end"
	| "block-start"
	| "block-end";

/** A physical side of a left-to-right, top-to-bottom page. */
export type PhysicalSide = "left" | "right" | "top" | "bottom";

/** Where each logical position lands on a left-to-right, top-to-bottom page. */
const PHYSICAL: Readonly<Record<Position, readonly PhysicalSide[]>> = Object.freeze({
	inline: ["left", "right"],
	block: ["top", "bottom"],
	"inline-start": ["left"],
	"inline-end": ["right"],
	"block-start": ["top"],
	"block-end": ["bottom"],
});

/**
 * The directional families: each spells its property at a logical position and
 * at a physical side. Most put the position where the side goes — `padding-left`
 * for `padding-inline-start` — and an inset's physical properties are the sides
 * themselves: `inset-inline-start` is `left`.
 */
const DIRECTIONAL: ReadonlyArray<(at: Position | PhysicalSide) => string> = [
	...["padding", "margin", "scroll-margin", "scroll-padding"].map(
		(property) => (at: Position | PhysicalSide) => `${property}-${at}`,
	),
	(at) => (at in PHYSICAL ? `inset-${at}` : at),
	...["width", "style", "color"].map(
		(aspect) => (at: Position | PhysicalSide) => `border-${at}-${aspect}`,
	),
];

/** A corner's two logical ends, block end first, as its property spells it. */
const CORNER_ENDS = ["start", "end"] as const;

/**
 * Logical property → the physical properties it lands on, which the
 * `-physical-` infix writes instead (`pl-physical-4` is `padding-left`): every
 * position of each directional family, the corners and the sizes. An axis lands
 * on two sides, an end on one.
 */
export const LOGICAL_TO_PHYSICAL: Readonly<Record<string, readonly string[]>> = (() => {
	const map: Record<string, readonly string[]> = Object.create(null);
	for (const spell of DIRECTIONAL) {
		for (const [position, sides] of Object.entries(PHYSICAL) as [
			Position,
			readonly PhysicalSide[],
		][]) {
			map[spell(position)] = Object.freeze(sides.map(spell));
		}
	}
	for (const block of CORNER_ENDS) {
		for (const inline of CORNER_ENDS) {
			const vertical = block === "start" ? "top" : "bottom";
			const horizontal = inline === "start" ? "left" : "right";
			map[`border-${block}-${inline}-radius`] = Object.freeze([
				`border-${vertical}-${horizontal}-radius`,
			]);
		}
	}
	for (const [logical, physical] of [
		["inline-size", "width"],
		["block-size", "height"],
	]) {
		map[logical] = Object.freeze([physical]);
		map[`min-${logical}`] = Object.freeze([`min-${physical}`]);
		map[`max-${logical}`] = Object.freeze([`max-${physical}`]);
	}
	return Object.freeze(map);
})();
