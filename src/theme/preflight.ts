/**
 * Modular CSS reset, grouped into the PreflightConfig categories.
 *
 * All modules are enabled by default. Users control via @preflight directive:
 *   @preflight;                    → all on (default)
 *   @preflight { forms: off; }    → disable forms category
 *   @preflight off;               → disable entirely
 */

import { wrapBlock } from "../css/print.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** The categories of the base styles, each on or off. */
const PREFLIGHT_CATEGORIES = [
	"core",
	"typography",
	"content",
	"forms",
	"interactive",
	"modern",
] as const;

/** One of the {@link PREFLIGHT_CATEGORIES}. */
export type PreflightCategory = (typeof PREFLIGHT_CATEGORIES)[number];

export type PreflightConfig = Record<PreflightCategory, boolean>;

/** `value` under every one of the {@link PREFLIGHT_CATEGORIES}. */
export function perPreflightCategory<T>(value: T): Record<PreflightCategory, T> {
	// Built from the list, which is exactly the record's keys.
	return Object.fromEntries(PREFLIGHT_CATEGORIES.map((name) => [name, value])) as Record<
		PreflightCategory,
		T
	>;
}

export const DEFAULT_PREFLIGHT: PreflightConfig = perPreflightCategory(true);

// ---------------------------------------------------------------------------
// Module Definitions
// ---------------------------------------------------------------------------

/** One reset of the preflight: its name, the category that turns it on, and its CSS. */
export interface PreflightModule {
	readonly name: string;
	readonly category: PreflightCategory;
	readonly css: string;
}

const modules: readonly PreflightModule[] = [
	// ── Core ─────────────────────────────────────────────────

	{
		name: "box-sizing",
		category: "core",
		css: `*, *::before, *::after {
  box-sizing: border-box;
}`,
	},
	{
		name: "margins",
		category: "core",
		css: `body, h1, h2, h3, h4, h5, h6, p, figure, blockquote, dl, dd, pre, ol, ul, menu {
  margin: 0;
}`,
	},
	{
		name: "borders",
		category: "core",
		css: `*, *::before, *::after {
  border-width: 0;
  border-style: solid;
  border-color: inherit;
}`,
	},
	{
		name: "root-defaults",
		category: "core",
		css: `:root {
  line-height: 1.5;
  -webkit-text-size-adjust: 100%;
  tab-size: 4;
}
body {
  line-height: inherit;
  font-family: var(--font-sans);
}
code, kbd, samp, pre {
  font-family: var(--font-mono);
  font-size: 1em;
}`,
	},
	{
		name: "hidden",
		category: "core",
		css: `[hidden]:where(:not([hidden="until-found"])) {
  display: none !important;
}`,
	},

	// ── Typography ───────────────────────────────────────────

	{
		name: "font-smoothing",
		category: "typography",
		css: `body {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}`,
	},
	{
		name: "font-inherit",
		category: "typography",
		css: `button, input, optgroup, select, textarea {
  font-family: inherit;
  font-feature-settings: inherit;
  font-variation-settings: inherit;
  font-size: 100%;
  font-weight: inherit;
  line-height: inherit;
  letter-spacing: inherit;
  color: inherit;
}`,
	},
	{
		name: "heading-sizes",
		category: "typography",
		css: `h1, h2, h3, h4, h5, h6 {
  font-size: inherit;
  font-weight: inherit;
}`,
	},
	{
		name: "link-reset",
		category: "typography",
		css: `a {
  color: inherit;
  text-decoration: inherit;
}`,
	},

	// ── Content ──────────────────────────────────────────────

	{
		name: "media-block",
		category: "content",
		css: `img, svg, video, canvas, audio, iframe, embed, object {
  display: block;
  max-inline-size: 100%;
}
img, video {
  block-size: auto;
}`,
	},
	{
		name: "list-reset",
		category: "content",
		css: `ol, ul, menu {
  list-style: none;
  padding: 0;
}`,
	},
	{
		name: "table-reset",
		category: "content",
		css: `table {
  text-indent: 0;
  border-color: inherit;
  border-collapse: collapse;
}`,
	},
	{
		name: "hr-reset",
		category: "content",
		css: `hr {
  block-size: 0;
  border-top-width: 1px;
  color: inherit;
}`,
	},

	// ── Forms ────────────────────────────────────────────────

	{
		name: "button-reset",
		category: "forms",
		css: `button, [role="button"] {
  cursor: pointer;
  padding: 0;
}
button {
  background-color: transparent;
  background-image: none;
}`,
	},
	{
		name: "input-reset",
		category: "forms",
		css: `input::placeholder, textarea::placeholder {
  opacity: 1;
  color: color-mix(in oklab, currentColor 48%, transparent);
}
input:where([type="button"], [type="reset"], [type="submit"]) {
  -webkit-appearance: button;
  appearance: button;
}`,
	},
	{
		name: "textarea-reset",
		category: "forms",
		css: `textarea {
  resize: vertical;
}`,
	},
	{
		name: "fieldset-reset",
		category: "forms",
		css: `fieldset {
  margin: 0;
  padding: 0;
}
legend {
  padding: 0;
}`,
	},

	// ── Interactive ──────────────────────────────────────────

	{
		name: "focus-visible",
		category: "interactive",
		// The accessible fallback for an element nothing else styles, at no
		// specificity, so a rule in this layer that names the element outranks
		// it whatever the order the sheets load in: a component's reset replaces
		// it with its own single focus indicator without a `:focus-visible` twin
		// of its own selector.
		css: `:where(:focus-visible) {
  outline-width: 2px;
  outline-style: solid;
  outline-offset: 2px;
  outline-color: currentColor;
}`,
	},
	{
		name: "dialog-reset",
		category: "interactive",
		css: `dialog {
  padding: 0;
}
dialog::backdrop {
  background-color: oklch(0 0 0 / 0.5);
}`,
	},
	{
		name: "summary-reset",
		category: "interactive",
		css: `summary {
  display: list-item;
  cursor: pointer;
}`,
	},

	// ── Modern ───────────────────────────────────────────────

	{
		name: "interpolate-size",
		category: "modern",
		css: `@supports (interpolate-size: allow-keywords) {
  :root {
    interpolate-size: allow-keywords;
  }
}`,
	},
	{
		name: "overflow-wrap",
		category: "modern",
		css: `body {
  overflow-wrap: break-word;
}`,
	},
	{
		name: "color-scheme",
		category: "modern",
		css: `html {
  color-scheme: light dark;
}
html[data-appearance="dark"] {
  color-scheme: dark;
}
html[data-appearance="light"] {
  color-scheme: light;
}`,
	},
];

// ---------------------------------------------------------------------------
// Generator
// ---------------------------------------------------------------------------

/** The resets `config` turns on, in the order the sheet writes them. */
export function preflightModules(
	config: PreflightConfig = DEFAULT_PREFLIGHT,
): readonly PreflightModule[] {
	return modules.filter((m) => config[m.category]);
}

/**
 * The preflight sheet: each module under a comment naming it, or nothing for
 * no module.
 *
 * It sits in the `base` layer, so everything else on the page outranks a reset
 * whatever its specificity: an unlayered rule of the app's, a utility, and a
 * skin in a `components` layer, which an unlayered `button { padding: 0 }` would
 * otherwise beat. `layered` false leaves the layer to `@cascade`, which already
 * puts the base sections in one.
 */
export function printPreflight(enabled: readonly PreflightModule[], layered = true): string {
	if (enabled.length === 0) return "";
	const css = enabled.map((m) => `/* preflight: ${m.name} */\n${m.css}`).join("\n\n");
	return layered ? wrapBlock("@layer base", css) : css;
}
