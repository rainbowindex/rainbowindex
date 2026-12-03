/**
 * `rainbowindex/unplugin` — the raw factory, for a bundler with no entry of
 * its own here, or for composing the plugin into another unplugin.
 *
 * The per-bundler entries (`rainbowindex/webpack` and friends) are this with
 * one property already read, and are what a project should normally import.
 */

export {
	type RainbowIndexUnpluginOptions,
	unplugin,
	unplugin as default,
	unpluginFactory,
} from "../integrations/unplugin.js";
