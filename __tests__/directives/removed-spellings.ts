/**
 * The directive spellings that are gone, each beside the one that replaced it.
 *
 * Three read as CSS and no longer mean what they did, so a compile says so
 * with RI-1046 ({@link REMOVED_SAMPLES}): each row holds the stylesheets that
 * show the removal is inert, reported and replaced. Every other dropped
 * spelling fails as what the grammar says of it ({@link DROPPED}): its legacy
 * form, what a compile reports of it, and the canonical form, in one row that
 * the removal suite compiles and the parser matrix measures.
 */

import type { RiCode } from "../../src/diagnostics.js";

/** One stylesheet in a removed spelling, and the same stylesheet without it and rewritten. */
export interface RemovedSample {
	/** What the sample writes, for a test's title: the directive, or the at-rule. */
	readonly label: string;
	/** A stylesheet that writes the removed spelling once, and nothing else that warns. */
	readonly legacy: string;
	/**
	 * `legacy` with the removed spelling taken out. Removed means inert: the
	 * legacy stylesheet has to compile exactly as this one does.
	 */
	readonly inert: string;
	/** `legacy` in the spelling that replaced it, which compiles clean. */
	readonly canonical: string;
	/** Words the warning has to say: the spelling to write instead. */
	readonly hint: string;
	/** Classes that make what the spelling defines observable in a compile. */
	readonly classes: readonly string[];
}

/** One removed spelling: the code its readers report it under, and the stylesheets that write it. */
export interface RemovedRow {
	readonly code: RiCode;
	readonly samples: readonly [RemovedSample, ...RemovedSample[]];
	/**
	 * Stylesheets that look like the spelling and are not it, each with the
	 * codes a compile of it reports: none of them the row's own.
	 */
	readonly lookalikes: readonly Lookalike[];
}

/** A stylesheet that is not the spelling, and every code a compile of it reports. */
export type Lookalike = readonly [css: string, codes: readonly RiCode[]];

/** Lookalikes that compile without a word. */
const silent = (...css: string[]): Lookalike[] => css.map((text) => [text, []]);

/** The `@keyframes spin` an `@animate` entry takes beside its value, indented as a sample nests it. */
const SPIN_KEYFRAMES = "@keyframes spin {\n\t\t\tto { transform: rotate(360deg); }\n\t\t}";

export const REMOVED_SAMPLES = {
	animateDeclaration: {
		code: "RI-1046",
		samples: [
			{
				label: "@animate",
				legacy: "@animate {\n\twiggle: wiggle 1s ease-in-out infinite;\n}\n",
				inert: "",
				canonical: `@animate {\n\twiggle {\n\t\tanimation: 1s ease-in-out infinite;\n\t\t@keyframes wiggle {\n\t\t\tto { transform: rotate(3deg); }\n\t\t}\n\t}\n}\n`,
				hint: "`wiggle { animation: <animation>; @keyframes wiggle { … } }`",
				classes: ["animate-wiggle"],
			},
		],
		// A removal is a declaration too — of a name nothing defined, here — and
		// an entry with a block is the canonical form.
		lookalikes: [
			["@animate {\n\twiggle: initial;\n}\n", ["RI-1103"]],
			...silent(
				`@animate {\n\tspin {\n\t\tanimation: 1s linear infinite;\n\t\t${SPIN_KEYFRAMES}\n\t}\n}\n`,
			),
		],
	},

	layerBlock: {
		code: "RI-1046",
		samples: [
			{
				label: "@layer",
				legacy: "@layer { order: base, utilities; }\n",
				inert: "",
				canonical: "@cascade { order: base, utilities; }\n",
				hint: "`@cascade { order: … }`",
				classes: [],
			},
		],
		// A `@layer` block of rules is standard CSS, whatever its rules declare:
		// `order` is a flexbox property as well as the key `@cascade` took over.
		lookalikes: silent(
			"@layer widgets { .card { color: red; } }\n",
			"@layer components {\n\t.toolbar-item { order: 2; }\n\t.sidebar { order: -1; }\n}\n",
		),
	},

	layerStatement: {
		code: "RI-1046",
		samples: [
			{
				label: "@layer",
				legacy: "@layer utilities;\n",
				inert: "",
				canonical: "@cascade utilities;\n",
				hint: "`@cascade utilities;`",
				classes: [],
			},
		],
		// The form named exactly one layer, so a prelude with whitespace or a
		// comma inside it never was RI's, however the break is written.
		lookalikes: silent(
			...["a b", "a\tb", "a\nb", "a, b", "a,\n\tb"].map((names) => `@layer ${names};\n`),
		),
	},
} satisfies Record<string, RemovedRow>;

/** Every row's name, in the table's order. */
export const REMOVED_ROWS = Object.keys(REMOVED_SAMPLES) as Array<keyof typeof REMOVED_SAMPLES>;

/** A dropped spelling that no RI-1046 row holds: it fails as what the grammar says of it. */
export interface Dropped {
	/** The form's name in the parser matrix. */
	readonly id: string;
	/** What the legacy form is, for a test's title. */
	readonly label: string;
	/** A stylesheet that writes the legacy form once, and nothing else that warns. */
	readonly legacy: string;
	/** What a compile of `legacy` reports, in order. */
	readonly codes: readonly RiCode[];
	/**
	 * `legacy` in the spelling to write instead, which compiles clean — or
	 * null where an earlier row's canonical form is this one's too, or where
	 * nothing replaces the form.
	 */
	readonly canonical: string | null;
}

export const DROPPED: readonly Dropped[] = [
	{
		id: "removal-color",
		label: "a removal with a `;`",
		legacy: "@color { !slate; }\n",
		codes: ["RI-1035"],
		canonical: "@color { brand: 0.18 330; ocean: 0.12 220; }\n@color { brand: initial; }\n",
	},
	{
		id: "removal-color-bare",
		label: "a removal with none, a legal end of a block",
		legacy: "@color { !slate }\n",
		codes: ["RI-1035"],
		canonical: null,
	},
	{
		id: "removal-rounded",
		label: "a removal in @rounded",
		legacy: "@rounded { !card; }\n",
		codes: ["RI-1035"],
		canonical: "@rounded { card: 0.75rem; }\n@rounded { card: initial; }\n",
	},
	{
		id: "removal-animate",
		label: "a removal in @animate",
		legacy: "@animate { !spin; }\n",
		codes: ["RI-1035"],
		canonical:
			"@animate { spin { animation: spin 1s linear; @keyframes spin { to { opacity: 0; } } } }\n@animate { spin: initial; }\n",
	},
	{
		id: "removal-shadow",
		label: "a removal in @shadow",
		legacy: "@shadow { !card; }\n",
		codes: ["RI-1035"],
		canonical: "@shadow { card: 0 1px 2px red; }\n@shadow { card: initial; }\n",
	},
	{
		id: "removal-text",
		label: "a removal in @text",
		legacy: "@text { !huge; }\n",
		codes: ["RI-1035"],
		canonical: "@text { huge: 5rem, 1; }\n@text { huge: initial; }\n",
	},
	{
		id: "removal-utility",
		label: "a removal in @utility's group",
		legacy: "@utility { !card; }\n",
		codes: ["RI-1035"],
		canonical: null,
	},
	{
		id: "fluid-keyword",
		label: "a @fluid keyword",
		legacy: "@fluid { min: 20rem; max: 80rem; parabolic; }\n",
		codes: ["RI-1054"],
		canonical: "@fluid { min: 20rem; max: 80rem; }\n",
	},
	{
		id: "color-flag-data-theme",
		label: "the bare `inline` flag",
		legacy: "@color { punchy { ramp: 0.18 330; inline; } }\n",
		codes: ["RI-1127"],
		canonical: "@color { punchy { ramp: 0.18 330; data-theme: true; } }\n",
	},
	{
		id: "color-flag-inline-option",
		label: "the pre-pass's old flag",
		legacy: "@color { punchy { ramp: 0.18 330; --ri-inline: true; } }\n",
		codes: ["RI-1127"],
		canonical: null,
	},
	{
		id: "color-flag-parabolic",
		label: "a @color flag",
		legacy: "@color { punchy { ramp: 0.18 330; parabolic; } }\n",
		codes: ["RI-1127"],
		canonical: "@color { punchy { ramp: 0.18 330; parabolic: true; } }\n",
	},
	{
		id: "color-flag-no-parabolic",
		label: "a @color flag's `no-` form",
		legacy: "@color { punchy { ramp: 0.18 330; no-parabolic; } }\n",
		codes: ["RI-1127"],
		canonical: "@color { punchy { ramp: 0.18 330; parabolic: false; } }\n",
	},
	{
		id: "entry-block-color",
		label: "a block after a colour",
		legacy: "@color { punchy: 0.18 330 { dark: fixed; } }\n",
		codes: ["RI-1053"],
		canonical: "@color { punchy { ramp: 0.18 330; dark: fixed; } }\n",
	},
	{
		id: "entry-block-animate",
		label: "a block after an animation",
		legacy: "@animate { spin: 1s { to { top: 0; } } }\n",
		codes: ["RI-1053"],
		canonical: `@animate {\n\tspin {\n\t\tanimation: spin 1s linear infinite;\n\t\t${SPIN_KEYFRAMES}\n\t}\n}\n`,
	},
	{
		id: "entry-block-font",
		label: "a block after a slot",
		legacy: '@font { sans: "Inter" { weight: 400; } }\n',
		codes: ["RI-1053"],
		canonical:
			'@font {\n\tsans {\n\t\tfamily: "Inter", ui-sans-serif;\n\t\tfrom: google;\n\t\tweight: 400 700;\n\t}\n}\n',
	},
	{
		id: "face-value",
		label: "a bare face path",
		legacy: '@font { display { family: "S"; face: /fonts/S.woff2; } }\n',
		codes: ["RI-1217"],
		canonical:
			'@font {\n\tdisplay {\n\t\tfamily: "Satoshi";\n\t\tface: url("/fonts/Satoshi.woff2");\n\t}\n}\n',
	},
	{
		id: "face-block",
		label: "a block after a face",
		legacy: '@font { display { family: "S"; face: url("/f.woff2") { style: italic; } } }\n',
		codes: ["RI-1217"],
		canonical:
			'@font {\n\tdisplay {\n\t\tfamily: "Satoshi";\n\t\tface { src: url("/fonts/S-Italic.woff2"); style: italic; }\n\t}\n}\n',
	},
	{
		id: "star-block-rounded",
		label: "a bare star in a block's name",
		legacy: "@rounded { roof-* { top: 0; } }\n",
		codes: ["RI-1035"],
		canonical:
			"@rounded {\n\troof: 24px;\n\troof-minus-\\* { border-radius: calc(var(--rounded-roof) - var(--value) * var(--spacing)); }\n}\n",
	},
	{
		id: "star-block-utility",
		label: "a bare star in @utility's group",
		legacy: "@utility { tab-* { top: 0; } }\n",
		codes: ["RI-1035"],
		canonical: "@utility {\n\ttab-\\* { tab-size: var(--value); }\n}\n",
	},
	{
		id: "apply-group",
		label: "a brace group in @apply",
		legacy: ".btn { @apply px-2 hover:{py-1 underline}; }\n",
		codes: ["RI-1005"],
		canonical: ".btn { @apply px-2 hover:(py-1 underline); }\n",
	},
	{
		// The inline slot is a standard at-rule now, and no directive, so a
		// compile has nothing to say of it.
		id: "font-slot-at-rule",
		label: "the `@font-<slot>` at-rule",
		legacy: '@font-mono "JetBrains Mono" from google;\n',
		codes: [],
		canonical: '@font { mono { family: "JetBrains Mono"; from: google; weight: 400 700; } }\n',
	},
];
