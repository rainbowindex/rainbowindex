/**
 * A stylesheet for each spelling removed.ts reports, beside the one that
 * replaced it. These three read as CSS and no longer mean what they did, so a
 * compile says so. Any other dropped spelling fails as what the grammar says of
 * it, which removed-spellings.test.ts holds.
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
const quiet = (...css: string[]): Lookalike[] => css.map((text) => [text, []]);

/** The `@keyframes spin` an `@animate` entry takes beside its value, indented as a sample nests it. */
export const SPIN_KEYFRAMES = "@keyframes spin {\n\t\t\tto { transform: rotate(360deg); }\n\t\t}";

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
			...quiet(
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
		lookalikes: quiet(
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
		lookalikes: quiet(
			...["a b", "a\tb", "a\nb", "a, b", "a,\n\tb"].map((names) => `@layer ${names};\n`),
		),
	},
} satisfies Record<string, RemovedRow>;

/** Every row's name, in the table's order. */
export const REMOVED_ROWS = Object.keys(REMOVED_SAMPLES) as Array<keyof typeof REMOVED_SAMPLES>;
