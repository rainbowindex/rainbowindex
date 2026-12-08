/**
 * Dark mode: how the palette's dark side is derived (`@color dark`'s `mode`,
 * `chroma-boost` and `hue-shift`) and how `dark:` and `light:` decide they
 * apply, which `@color dark` reads as one block.
 */

/**
 * How `dark:` and `light:` decide they apply.
 *
 * The point of the choice is that it has to agree with when the *tokens* flip.
 * Tokens use `light-dark()`, which follows `color-scheme`, which the shipped
 * preflight drives from `html[data-appearance]` on top of the OS preference. A
 * strategy that disagrees with that gives a build two theme switches that
 * disagree, which is what this replaced.
 *
 * - `media` — `@media (prefers-color-scheme: dark)`. The OS preference alone.
 *   The historical behaviour, and the default.
 * - `appearance` — matches exactly when `light-dark()` flips under the shipped
 *   preflight: an explicit `html[data-appearance="dark"]`, or the OS preference
 *   where no attribute has overridden it. Needs two rules; see `alternate` on
 *   cascade/wrappers.ts' `VariantWrapper`.
 * - `selector` — a class or any selector you toggle yourself, the strategy
 *   Tailwind projects arrive with. The OS preference is ignored, as it is
 *   there.
 */
export type DarkVariantStrategy =
	| { readonly kind: "media" }
	| { readonly kind: "appearance" }
	| { readonly kind: "selector"; readonly selector: string };

export interface DarkModeConfig {
	mode: "auto" | "off";
	chromaBoost: number;
	hueShift: number;
	variant: DarkVariantStrategy;
}

/** The default strategy, shared and frozen — it is replaced, never mutated. */
const DEFAULT_DARK_VARIANT: DarkVariantStrategy = Object.freeze({ kind: "media" as const });

/** Dark mode before `@color dark` says anything. Frozen: every theme copies it. */
export const DEFAULT_DARK_CONFIG: Readonly<DarkModeConfig> = Object.freeze({
	mode: "auto",
	// 0 → dark keeps the light stop's chroma exactly (same tone in both modes).
	// Raise it via `@color dark { chroma-boost }` for punchier dark-mode colors.
	chromaBoost: 0,
	hueShift: 0,
	variant: DEFAULT_DARK_VARIANT,
});
