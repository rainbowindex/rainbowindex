/**
 * What a custom utility's class adds to its expanded body: the suffix, written
 * wherever the body reads `var(--value)`, and the `/alpha`, written into every
 * colour slot the body reads. Both return a copy: the expanded body is the
 * cascade's, and a cache may hold it.
 */

import { mapDeclarations } from "../cascade/tree.js";
import { VALUE_PLACEHOLDER } from "../vocabulary/utility-value.js";
import { withSlotAlpha } from "./color-slots.js";
import { MULTIPLIED_COLOR_SLOTS } from "./effects/shadow-slots.js";
import type { DeclarationTree } from "./result.js";

/**
 * A built result with an `/alpha` applied as the alpha of every colour slot its
 * body reads — `var(--ri-text-shadow-color, rgb(0 0 0 / 0.1))` becomes that
 * colour at the alpha — as a copy, or null when nothing took it.
 *
 * The one thing a modifier can mean on a custom utility, and it is the whole of
 * how the preset's shadow sizes accept one: `@utility text-shadow-lg` and its
 * `inset-shadow-*` and `drop-shadow-*` siblings are ordinary custom utilities
 * whose bodies carry their family's colour slot, so nothing here knows their
 * names. A body with no slot takes nothing and the class resolves to nothing,
 * rather than emitting a body with the modifier silently dropped.
 *
 * Which slot a body reads decides where the alpha lands ({@link withSlotAlpha}):
 * one the engine multiplies — the shadow families' — takes the alpha on its
 * baked fallback and reports an alpha slot, declared here beside it so a colour
 * class in that family multiplies by the same alpha; an author's own slot takes
 * it on the whole `var()` and reports none, because nothing would ever read one.
 *
 * The alpha slot is declared in the same block as the colour slot that earned it,
 * ahead of the block's own declarations, not hoisted to the root: a body whose
 * slot sits under `&:hover` means the alpha only when hovered, and a root
 * declaration would tint a colour class always.
 */
export function withAlpha(level: DeclarationTree, alpha: string): DeclarationTree | null {
	let applied = false;
	const tint = (content: DeclarationTree): DeclarationTree => {
		const alphaSlots: string[] = [];
		const declarations = content.declarations.map((declaration) => {
			const tinted = withSlotAlpha(declaration.value, alpha, MULTIPLIED_COLOR_SLOTS);
			if (tinted === null) return declaration;
			applied = true;
			for (const slot of tinted.alphaSlots) {
				if (!alphaSlots.includes(slot)) alphaSlots.push(slot);
			}
			return { ...declaration, value: tinted.value };
		});
		return {
			declarations: [
				...alphaSlots.map((property) => ({ property, value: alpha })),
				...declarations,
			],
			nested: content.nested.map((block) => ({ selector: block.selector, ...tint(block) })),
		};
	};
	const tinted = tint(level);
	return applied ? tinted : null;
}

/** A built result with the class suffix written wherever it reads {@link VALUE_PLACEHOLDER}, as a copy. */
export function withValue(level: DeclarationTree, value: string): DeclarationTree {
	return mapDeclarations(level, (declaration) =>
		declaration.value.includes(VALUE_PLACEHOLDER)
			? { ...declaration, value: declaration.value.replaceAll(VALUE_PLACEHOLDER, value) }
			: declaration,
	);
}
