// @ts-check

/**
 * UnoCSS's configuration, the one every tier builds from: the adapter's
 * generator (`./unocss.mjs`), and the `uno.config.mjs` the CLI tier reads,
 * which imports it (`./index.mjs`). `presetWind4` is the preset that targets
 * Tailwind v4's utility surface, so the three engines are asked for the same
 * classes.
 *
 * A function rather than an object, so the adapter constructs the preset with
 * the generator, inside the cold build's timed window, rather than when its
 * module is imported, which `loadEngine` leaves out of that window.
 */

import { presetWind4 } from "@unocss/preset-wind4";

export function unoConfig() {
	return { presets: [presetWind4()] };
}
