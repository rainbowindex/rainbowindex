// @ts-check

/**
 * What a project on `rainbowindex/tailwind.css` still sees differ from
 * Tailwind: the "known differences" the preset's header lists. Each one is a
 * claim about the engine, so it carries the classes that show it and what they
 * compile to, and a test compiles every one: a difference that closes, or
 * changes, fails there before the header that ships says something false.
 */

/**
 * A class a difference shows in, and what its compiled CSS holds.
 *
 * @typedef {object} Example
 * @property {string} class
 * @property {readonly string[]} emits Text the class's rules hold, each; none
 *   for a class that compiles to nothing.
 * @property {readonly string[]} [lacks] Text its rules must not hold.
 * @property {string} [with] Directives declared after the preset, for a
 *   difference a setting changes.
 * @property {false} [preset] Compiled without the preset, for a difference
 *   that holds whether or not it is imported.
 */

/**
 * One line of the header's list: prose, wrapped where it is written, and the
 * code lines it quotes as written.
 *
 * @typedef {string | { readonly code: string }} Said
 */

/**
 * @typedef {object} Difference
 * @property {readonly Said[]} says
 * @property {readonly Example[]} examples
 */

/** @type {readonly Difference[]} */
export const DIFFERENCES = [
	{
		says: [
			"Directional utilities emit logical properties. `pl-4` is `padding-inline-start`, not `padding-left`; `rounded-t` is `border-start-*-radius`. Identical in LTR, correct in RTL.",
		],
		examples: [
			{ class: "pl-4", emits: ["padding-inline-start:"], lacks: ["padding-left"] },
			{
				class: "rounded-t",
				emits: ["border-start-start-radius:", "border-start-end-radius:"],
				lacks: ["border-top-left-radius"],
			},
		],
	},
	{
		says: [
			"Dark mode is a choice, not a default. Tailwind toggles a `.dark` class; here `dark:` follows `prefers-color-scheme` until you say otherwise. For Tailwind's behaviour add, next to this import:",
			{ code: '@color dark { variant: selector(".dark"); }' },
			"`variant: appearance` instead ties `dark:` to the `data-appearance` attribute the color tokens already follow. See docs/theming.md.",
		],
		examples: [
			{
				class: "dark:bg-red-500",
				emits: ["@media (prefers-color-scheme: dark)"],
				lacks: [".dark "],
			},
			{
				class: "dark:bg-red-500",
				with: '@color dark { variant: selector(".dark"); }',
				emits: [".dark *)"],
				lacks: ["prefers-color-scheme"],
			},
			{
				class: "dark:bg-red-500",
				with: "@color dark { variant: appearance; }",
				emits: ['[data-appearance="dark"]'],
			},
		],
	},
	{
		says: ["`opacity-50` emits `50%` rather than `0.5`. Same computed value."],
		examples: [{ class: "opacity-50", emits: ["opacity: 50%"] }],
	},
	{
		says: [
			"The `inset-shadow-*`, `text-shadow-*`, and `drop-shadow-*` scales are supplied below as `@utility` definitions: those families read no theme namespace, so a token block cannot reach them.",
		],
		examples: [
			{ class: "inset-shadow-sm", emits: ["box-shadow:"] },
			{ class: "inset-shadow-sm", preset: false, emits: [] },
			{ class: "text-shadow-sm", emits: ["text-shadow:"] },
			{ class: "text-shadow-sm", preset: false, emits: [] },
			{ class: "drop-shadow-md", emits: ["filter:"] },
			{ class: "drop-shadow-md", preset: false, emits: [] },
		],
	},
	{
		says: [
			"`container` and `leading-none` are utilities upstream, not tokens, so they are written into this file by hand rather than read from theme.css. `container` nests its breakpoint caps inside the class instead of emitting one flat rule per breakpoint; same computed result.",
		],
		examples: [
			{
				class: "container",
				emits: ["width: 100%", "@media (min-width: 40rem)", "max-width: 40rem"],
			},
			{ class: "container", preset: false, emits: [] },
			{ class: "leading-none", emits: ["line-height: 1;"] },
			{ class: "leading-none", preset: false, emits: [] },
		],
	},
	{
		says: [
			"`ring-inset` and `ring-offset-*` are engine utilities here, not theme tokens: the offset width is a length and the flag is a keyword, so neither reads a namespace this file could supply. They need no entry below and work with or without this preset.",
		],
		examples: [
			{ class: "ring-inset", preset: false, emits: ["--ri-ring-inset: inset"] },
			{ class: "ring-offset-2", preset: false, emits: ["--ri-ring-offset-width: 2px"] },
		],
	},
	{
		says: [
			"`bg-gradient-to-*` is spelled `bg-linear-to-*`, which is Tailwind v4's own current name for it.",
		],
		examples: [
			{ class: "bg-linear-to-r", emits: ["linear-gradient("] },
			{ class: "bg-gradient-to-r", emits: [] },
		],
	},
];
