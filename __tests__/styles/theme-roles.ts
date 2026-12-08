/**
 * The colour roles of the theme contract: the class a component paints each
 * one with, and how `theme-contrast.test.ts` measures it, or which of four
 * categories exempts it and why.
 *
 * Both theme suites read this one table. `themes.test.ts` requires every row's
 * class of every shipped theme, and fails on a colour a theme defines that has
 * no row here; `theme-contrast.test.ts` takes its inks and its grounds from the
 * rows. So a new role says how it is measured, or why it is not, before any
 * theme can ship it.
 */

/** The kinds of token highlighted code paints, one `syntax-<category>` role each. */
const SYNTAX_CATEGORIES = [
	"string",
	"comment",
	"regexp",
	"punctuation",
	"operator",
	"keyword",
	"constant",
	"number",
	"variable",
	"property",
	"attribute",
	"selector",
	"tag",
	"type",
	"function",
] as const;

/** The utility a component paints a role with. */
export type Paint = "bg" | "text" | "border" | "outline";

/** Why a role has no contrast rule. Any role outside these has one. */
export const EXEMPTIONS = {
	disabled:
		"A control that refuses a press, its fill or its ink: WCAG 2.2 exempts an inactive control from 1.4.3 and 1.4.11.",
	edge: "A border or a divider is decorative: a control is found by its fill and its shadow, and a line between two regions repeats the space between them.",
	backdrop:
		"A ground no ink is set on: the veil behind a modal, a recess that holds other surfaces.",
	state:
		"The hover or press step of a tint: its pair at rest is measured, and the step lasts only while the pointer is on the control or the button is held.",
} as const;

export type Exemption = keyof typeof EXEMPTIONS;

/** A tone: the accent, or a status. */
export type Tone = "accent" | "positive" | "warning" | "critical";

/** A family of solid fills and the label set on them: a tone's, or the inverted action's. */
export type Solid = Tone | "inverted";

/**
 * What a role is to the contrast suite. A ground is what ink is read on, an
 * ink is read on its grounds:
 *
 * - `surface` — an opaque ground: a page, a container, a popup, a raised control;
 * - `tint` — a translucent ground, laid over the page;
 * - `fill` — a control's fill, laid over every surface and tint;
 * - `well` — the opaque well of a code card; `inline-code` — the tint inline
 *   code sits on, laid over every surface; `standout` — a tooltip's or a toast's;
 * - `text` — read at 4.5:1 on every ground; `hint` — at 3:1 on every ground;
 * - `mark` — what draws a control or says its state, at 3:1 on every surface and tint;
 * - `syntax` — highlighted code, at 4.5:1 in every well and on inline code;
 * - `on-standout` — at 4.5:1 on the standout surface;
 * - per tone: `tone-text` — the tone as text, at 4.5:1 on every surface and
 *   tint; `tone-tint` — its tint, laid over each of those; `on-tone-tint` —
 *   the text on its tints, at 4.5:1; `tone-placeholder` — a field's
 *   placeholder on its tints, at 3:1;
 * - per solid family: `solid` — a fill, laid over the page or over the fill
 *   named in `over`; `on-solid` — the label on each of its family's fills, at 3:1.
 */
export type Measure =
	| {
			readonly as:
				| "surface"
				| "tint"
				| "fill"
				| "well"
				| "inline-code"
				| "standout"
				| "text"
				| "hint"
				| "mark"
				| "syntax"
				| "on-standout";
	  }
	| {
			readonly as: "tone-text" | "tone-tint" | "on-tone-tint" | "tone-placeholder";
			readonly family: Tone;
	  }
	| { readonly as: "solid"; readonly family: Solid; readonly over?: string }
	| { readonly as: "on-solid"; readonly family: Solid };

/** One role: measured in at least one way, or exempt. */
export type ColorRole =
	| {
			readonly role: string;
			readonly paint: Paint;
			readonly measured: readonly [Measure, ...Measure[]];
	  }
	| { readonly role: string; readonly paint: Paint; readonly exempt: Exemption };

const measured = (role: string, paint: Paint, ...how: [Measure, ...Measure[]]): ColorRole => ({
	role,
	paint,
	measured: how,
});
const exempt = (role: string, paint: Paint, why: Exemption): ColorRole => ({
	role,
	paint,
	exempt: why,
});

const SURFACE = { as: "surface" } as const;
const TINT = { as: "tint" } as const;
const FILL = { as: "fill" } as const;
const WELL = { as: "well" } as const;
const TEXT = { as: "text" } as const;
const MARK = { as: "mark" } as const;
const solid = (family: Solid, over?: string): Measure => ({ as: "solid", family, over });
const onSolid = (family: Solid): Measure => ({ as: "on-solid", family });
const toneText = (family: Tone): Measure => ({ as: "tone-text", family });
const toneTint = (family: Tone): Measure => ({ as: "tone-tint", family });
const onToneTint = (family: Tone): Measure => ({ as: "on-tone-tint", family });

/**
 * Every colour role, grouped the way a component author reaches for them. The
 * groups are `themes.test.ts`'s, one test each.
 */
export const COLOR_ROLES = {
	surfaces: [
		measured("page", "bg", SURFACE),
		measured("shell", "bg", SURFACE),
		measured("container", "bg", SURFACE, WELL),
		exempt("container-recessed", "bg", "backdrop"),
		measured("modal", "bg", SURFACE, WELL),
		measured("card", "bg", TINT, { as: "inline-code" }),
		measured("sunken", "bg", TINT),
		measured("standout", "bg", { as: "standout" }),
		exempt("overlay", "bg", "backdrop"),
	],
	components: [
		measured("component", "bg", FILL),
		measured("component-hover", "bg", FILL),
		exempt("component-active", "bg", "state"),
		measured("component-on-sunken", "bg", SURFACE, WELL),
		// A key on a primary button: a fill over the inverted fill.
		measured("component-on-inverted", "bg", solid("inverted", "inverted-solid")),
		measured("component-on-container-subtle", "bg", FILL),
		measured("component-on-container-subtle-hover", "bg", FILL),
		measured("component-on-container-strong", "bg", FILL),
		measured("component-on-container-strong-hover", "bg", FILL),
		measured("transparent-hover", "bg", FILL),
		exempt("transparent-active", "bg", "state"),
	],
	foreground: [
		measured("primary-foreground", "text", TEXT),
		measured("paragraph-foreground", "text", TEXT),
		measured("secondary-foreground", "text", TEXT),
		measured("secondary-foreground-solid", "text", TEXT),
		measured("tertiary-foreground", "text", { as: "hint" }),
		// An opaque grey for a mark drawn over other marks: a chevron, a dot.
		measured("tertiary-foreground-solid", "text", MARK),
		exempt("disabled-foreground", "text", "disabled"),
	],
	accent: [
		// A fill, and the mark of a checked control.
		measured("accent-solid", "bg", solid("accent"), MARK),
		measured("accent-solid-hover", "bg", solid("accent")),
		measured("accent-solid-active", "bg", solid("accent")),
		exempt("accent-solid-disabled", "bg", "disabled"),
		measured("accent-subtle", "bg", toneTint("accent")),
		measured("accent-subtle-hover", "bg", toneTint("accent")),
		exempt("accent-subtle-active", "bg", "state"),
		measured("accent-foreground", "text", toneText("accent")),
		measured("on-accent-solid-foreground", "text", onSolid("accent")),
		measured("on-accent-subtle-foreground", "text", onToneTint("accent")),
	],
	status: [
		measured("positive-solid", "bg", solid("positive")),
		measured("positive-solid-hover", "bg", solid("positive")),
		measured("positive-solid-active", "bg", solid("positive")),
		measured("positive-subtle", "bg", toneTint("positive")),
		measured("positive-subtle-hover", "bg", toneTint("positive")),
		exempt("positive-subtle-active", "bg", "state"),
		measured("positive-foreground", "text", toneText("positive")),
		measured("on-positive-solid-foreground", "text", onSolid("positive")),
		measured("on-positive-subtle-foreground", "text", onToneTint("positive")),
		measured("warning-solid", "bg", solid("warning")),
		measured("warning-solid-hover", "bg", solid("warning")),
		measured("warning-solid-active", "bg", solid("warning")),
		measured("warning-subtle", "bg", toneTint("warning")),
		measured("warning-subtle-hover", "bg", toneTint("warning")),
		exempt("warning-subtle-active", "bg", "state"),
		measured("warning-foreground", "text", toneText("warning")),
		measured("on-warning-solid-foreground", "text", onSolid("warning")),
		measured("on-warning-subtle-foreground", "text", onToneTint("warning")),
		measured("critical-solid", "bg", solid("critical")),
		measured("critical-solid-hover", "bg", solid("critical")),
		measured("critical-solid-active", "bg", solid("critical")),
		measured("critical-subtle", "bg", toneTint("critical")),
		measured("critical-subtle-hover", "bg", toneTint("critical")),
		exempt("critical-subtle-active", "bg", "state"),
		measured("critical-foreground", "text", toneText("critical")),
		// The placeholder of an invalid field, on the field's critical tints.
		measured("critical-placeholder-foreground", "text", {
			as: "tone-placeholder",
			family: "critical",
		}),
		measured("on-critical-solid-foreground", "text", onSolid("critical")),
		measured("on-critical-subtle-foreground", "text", onToneTint("critical")),
	],
	inverted: [
		measured("inverted-solid", "bg", solid("inverted")),
		measured("inverted-solid-hover", "bg", solid("inverted")),
		measured("inverted-solid-active", "bg", solid("inverted")),
		measured("on-inverted-foreground", "text", onSolid("inverted")),
		measured("on-standout-primary-foreground", "text", { as: "on-standout" }),
		measured("on-standout-secondary-foreground", "text", { as: "on-standout" }),
		exempt("border-on-standout", "border", "edge"),
	],
	disabled: [exempt("disabled", "bg", "disabled"), exempt("field-disabled", "bg", "disabled")],
	border: [
		exempt("border-default", "border", "edge"),
		exempt("border-subtle", "border", "edge"),
		exempt("border-strong", "border", "edge"),
		exempt("border-strong-solid", "border", "edge"),
		exempt("border-inverted", "border", "edge"),
		exempt("indicator-border", "border", "edge"),
		exempt("accent-border-default", "border", "edge"),
		exempt("accent-border-subtle", "border", "edge"),
		// Keyboard focus is not decoration: it is the mark that says where focus is.
		measured("accent-border-focus", "outline", MARK),
		exempt("positive-border-default", "border", "edge"),
		exempt("positive-border-subtle", "border", "edge"),
		exempt("warning-border-default", "border", "edge"),
		exempt("warning-border-subtle", "border", "edge"),
		exempt("critical-border-default", "border", "edge"),
		exempt("critical-border-subtle", "border", "edge"),
	],
	code: [
		exempt("code-divider", "border", "edge"),
		measured("code-background-nested", "bg", WELL),
		exempt("code-divider-nested", "border", "edge"),
	],
	// One per kind of token highlighted code paints.
	syntax: SYNTAX_CATEGORIES.map((category) =>
		measured(`syntax-${category}`, "text", { as: "syntax" }),
	),
} as const satisfies Record<string, readonly ColorRole[]>;

/** Every row of {@link COLOR_ROLES}, in its order. */
export const ALL_COLOR_ROLES: readonly ColorRole[] = Object.values(COLOR_ROLES).flat();

/** The class the contract names a role by: `bg-page`, `outline-accent-border-focus`. */
export const contractClass = ({ role, paint }: ColorRole): string => `${paint}-${role}`;

/** A role the contrast suite measures, with the way it is measured. */
export interface MeasuredRole {
	readonly role: string;
	readonly measure: Measure;
}

/**
 * The roles measured as `as`, in the table's order — of one family, when
 * `family` is given.
 */
export function measuredAs(as: Measure["as"], family?: Solid): MeasuredRole[] {
	return ALL_COLOR_ROLES.flatMap((row) =>
		"measured" in row
			? row.measured
					.filter(
						(measure) =>
							measure.as === as &&
							(family === undefined || ("family" in measure && measure.family === family)),
					)
					.map((measure) => ({ role: row.role, measure }))
			: [],
	);
}

/** The names of the roles measured as `as`, as {@link measuredAs} lists them. */
export const rolesMeasuredAs = (as: Measure["as"], family?: Solid): string[] =>
	measuredAs(as, family).map(({ role }) => role);

/** The family an arm `M` of {@link Measure} names when it is a measure of kind `A`, arm by arm. */
type FamilyOf<M, A> = M extends { readonly as: infer As; readonly family: infer F }
	? A extends As
		? F
		: never
	: never;

/** The family a measure of kind `A` names: a tone, a solid, or none. */
export type FamilyMeasuredAs<A extends Measure["as"]> = FamilyOf<Measure, A>;

/**
 * The families that have a role measured as `as`, in the table's order, typed
 * by what that kind of measure names: `"tone-tint"` answers tones, `"solid"`
 * solids — `"inverted"` among them — so no caller can claim the narrower type
 * for a list that holds the wider one.
 */
export function measuredFamilies<A extends Measure["as"]>(as: A): FamilyMeasuredAs<A>[] {
	const families = measuredAs(as).flatMap(({ measure }) =>
		"family" in measure ? [measure.family as FamilyMeasuredAs<A>] : [],
	);
	return [...new Set(families)];
}
