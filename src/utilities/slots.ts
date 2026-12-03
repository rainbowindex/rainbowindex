/** The custom properties a family's classes meet on, and the chains that read them. */

import type { PropertyRegistration } from "../theme/resolved-theme.js";
import type { Ladder, ValueSteps } from "./ladder.js";
import { multi, type UtilityResult } from "./result.js";
import type { RowValues } from "./value-space.js";

/**
 * One slot, as `@property` registers it.
 *
 * A shadow size and a shadow colour, a gradient's stops, an outline width and
 * its style, a translate on each axis: two classes on one element compose
 * through a custom property one writes and the other reads.
 * engine/support-blocks.ts registers a slot `@property … { inherits: false }`,
 * because a custom property inherits, and an unregistered slot carries a parent's
 * answer onto a child. The family that writes a slot is the one that says what it
 * holds, so its registration sits beside the values that read it, and the engine
 * registers what the families export rather than a list of its own.
 *
 * The registration is the guarantee, and a reader's inline fallback cannot stand
 * in for it: a fallback covers a property that is unset, and an inherited one is
 * set. The families' slot lists name the slot each guards and say nothing more
 * of why.
 *
 * Its `initial` is what the slot is worth where no class has written it, the same
 * value a reader's inline `var(…, <fallback>)` spells for a browser without
 * `@property`. A slot with none stays guaranteed-invalid until something writes
 * it, so each reader's own fallback applies.
 */
export type SlotRegistration = Omit<PropertyRegistration, "inherits">;

/** `var(<slot>, <initial>)`: a read of the slot that falls back to what it is registered as. */
export function readSlot(slot: SlotRegistration): string {
	return slot.initial === undefined ? `var(${slot.name})` : `var(${slot.name}, ${slot.initial})`;
}

/**
 * A property composed from slots: each class of the family writes its own slot
 * and re-emits the property reading every one, so classes of one family compose
 * rather than replace each other — `blur-sm grayscale`, `rotate-x-12 skew-y-6`,
 * `ordinal tabular-nums`, `shadow-md ring-2`, two mask edges.
 */
export interface SlotChain {
	readonly property: string;
	/** The property's value: every slot read, in the order they apply. */
	readonly composed: string;
	/**
	 * The slots to register, which keeps a parent's answer off a child
	 * (engine/support-blocks.ts). Empty for a chain whose slots are meant to
	 * inherit, or whose registration has not been decided
	 * (`__tests__/engine/support-blocks.test.ts` lists each).
	 */
	readonly slots: readonly SlotRegistration[];
}

/**
 * A chain whose slots are optional, read space-separated: a slot no class wrote
 * reads as nothing (`var(--ri-blur,)`), so it drops out of the list instead of
 * leaving an identity function behind — a filter chain, a transform,
 * `font-variant-numeric`.
 */
export function optionalSlots(property: string, names: readonly string[]): SlotChain {
	return {
		property,
		composed: names.map((name) => `var(${name},)`).join(" "),
		slots: names.map((name) => ({ name, syntax: '"*"' })),
	};
}

/**
 * A chain of layers, read comma-separated, each by `read`: a layer no class
 * wrote is whatever its slot is registered as, never nothing, since an empty
 * entry would break the list — an element's shadows, a mask's images.
 */
export function layeredSlots(
	property: string,
	slots: readonly SlotRegistration[],
	read: (slot: SlotRegistration) => string = readSlot,
): SlotChain {
	return { property, composed: slots.map(read).join(", "), slots };
}

/**
 * A chain read space-separated, each slot with the fallback a browser without
 * `@property` reads it at — `var(--ri-translate-x, 0) var(--ri-translate-y, 0)`,
 * a scale axis at its registered `1`, a scrollbar part at its colour. `registered`
 * is what its {@link SlotChain.slots} say: the axes' registrations, or none for
 * a chain whose slots are left unregistered.
 */
export function fallbackSlots(
	property: string,
	reads: ReadonlyArray<readonly [slot: string, fallback: string]>,
	registered: readonly SlotRegistration[] = [],
): SlotChain {
	return {
		property,
		composed: reads.map(([slot, fallback]) => `var(${slot}, ${fallback})`).join(" "),
		slots: registered,
	};
}

/** One axis a family of axis roots writes: its slot, and what it writes there. */
export interface AxisSlot {
	readonly slot: string;
	/** The slot's value for the class's: the value itself, or a function around it (`skewX(…)`). */
	readonly write?: (value: string) => string;
}

/** The depth axis, which may read a chain and steps of its own. */
export interface DepthAxis extends AxisSlot {
	/** The chain the axis re-emits, where it opts into all three (`translate-z`, `scale-z`). */
	readonly chain?: SlotChain;
	/** Its own steps, where it reads other values than the planar axes (lengths only on `translate-z`). */
	readonly steps?: ValueSteps;
}

/**
 * A family of axis roots — `<root>` for both planar axes at once, `<root>-x`,
 * `<root>-y`, and, given `z`, `<root>-z` — each a ladder over `steps` writing its
 * slots of `chain` and re-emitting it: `translate-*`, `skew-*`, `scale-*`,
 * `border-spacing-*`. The planar axes are offered what `axis` states in place of
 * the both-axes root's samples; the depth axis takes them too unless it reads
 * steps of its own. In that order: `<root>` first, the order the generated root
 * names follow.
 */
export function axes(
	root: string,
	chain: SlotChain,
	{ x, y }: { readonly x: AxisSlot; readonly y: AxisSlot },
	steps: ValueSteps,
	{ axis, z }: { readonly axis?: RowValues; readonly z?: DepthAxis } = {},
): Record<string, Ladder> {
	const written = ({ slot, write }: AxisSlot, value: string): [string, string] => [
		slot,
		write === undefined ? value : write(value),
	];
	const planar: ValueSteps = { ...steps, ...axis };
	const ladders: Record<string, Ladder> = {
		[root]: { ...steps, property: (v) => writeSlots(chain, [written(x, v), written(y, v)]) },
		[`${root}-x`]: { ...planar, property: (v) => writeSlots(chain, [written(x, v)]) },
		[`${root}-y`]: { ...planar, property: (v) => writeSlots(chain, [written(y, v)]) },
	};
	if (z !== undefined) {
		ladders[`${root}-z`] = {
			...(z.steps ?? planar),
			property: (v) => writeSlots(z.chain ?? chain, [written(z, v)]),
		};
	}
	return ladders;
}

/** Slots of `chain` written, and the property that reads them re-emitted. */
function writeSlots(
	chain: SlotChain,
	writes: ReadonlyArray<readonly [slot: string, value: string]>,
): UtilityResult {
	return multi(...writes.map(([slot, value]): [string, string] => [slot, value]), [
		chain.property,
		chain.composed,
	]);
}

/** One slot of `chain` written, and the property that reads it re-emitted. */
export function writeSlot(chain: SlotChain, slot: string, value: string): UtilityResult {
	return writeSlots(chain, [[slot, value]]);
}
