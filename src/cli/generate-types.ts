import { listVariants } from "../cascade/variants/listing.js";
import { diagnostic } from "../diagnostics.js";
import { REFERENCE_STOPS } from "../theme/color/ramp.js";
import type { ResolvedTheme } from "../theme/resolved-theme.js";
import { enumerateClassNames } from "../utilities/enumerate.js";
import { lineComment } from "./generated.js";
import { reported, type Said, say } from "./say.js";
import { themeFilePlan } from "./theme-read.js";

/** `rainbowindex generate-types`'s options. */
export interface GenerateTypesOptions {
	cssFile?: string;
	/** Drop the `string & {}` escape hatch from the union. */
	strict: boolean;
}

const TYPES_FILE = "rainbowindex-env.d.ts";

/** How a file this command wrote, in any version, is told from a hand-written one: its first line. */
const ENV_TYPES = lineComment(TYPES_FILE);

/**
 * What a name cannot carry into this file: the delimiters of the two literals it
 * is written into — a double quote, a backtick, a backslash — and the `${` that
 * opens a substitution inside a template one.
 *
 * Every name the generator writes lands inside a literal: `"café"` in a union,
 * `` `café-${string}` `` in the template that types a functional utility. None
 * lands in an identifier position, so closing or escaping a literal is the whole
 * of what makes a name unsafe here. What a name otherwise is, every directive
 * decides (`CSS_NAME_RE` in `src/css/names.ts`).
 */
const UNSAFE_IN_LITERAL_RE = /["`\\]|\$\{/;

/** Every name the file lists, each list held to what the file can write. */
interface EnvTypeNames {
	readonly colors: readonly string[];
	readonly textSizes: readonly string[];
	readonly weights: readonly string[];
	readonly variants: readonly string[];
	readonly classes: readonly string[];
	readonly spacingRoots: readonly string[];
	readonly numericRoots: readonly string[];
	readonly customUtilities: readonly string[];
}

/**
 * The names of `theme` the file lists: the enumeration that powers editor
 * completions drives them. A name it cannot write is left out, with RI-1014
 * said through `note`.
 */
function envTypeNames(theme: ResolvedTheme, note: (line: Said) => void): EnvTypeNames {
	const writable = (names: readonly string[], kind: string): string[] =>
		names.filter((n) => {
			if (!UNSAFE_IN_LITERAL_RE.test(n)) return true;
			note(
				reported(
					diagnostic(
						"RI-1014",
						`Skipped ${kind} name "${n}": it holds a character that would end the string literal this file writes it into. Rename the token.`,
					),
				),
			);
			return false;
		});
	const enumeration = enumerateClassNames(theme);
	const roots = (kind: string): string[] =>
		enumeration.templates.filter((t) => t.kind === kind).map((t) => t.root);
	return {
		colors: writable(Object.keys(theme.colors), "color"),
		textSizes: writable(Object.keys(theme.text), "text"),
		weights: writable(Object.keys(theme.weights), "weight"),
		variants: writable(
			listVariants(theme)
				.filter((v) => v.kind !== "pattern")
				.map((v) => v.name),
			"variant",
		),
		classes: writable(
			enumeration.classes.map((c) => c.name),
			"class",
		),
		spacingRoots: writable(roots("spacing"), "spacing root"),
		numericRoots: writable(roots("number"), "numeric root"),
		customUtilities: writable(roots("custom"), "utility"),
	};
}

/** The text of the file: `--strict` drops the `string & {}` escape hatch from the union. */
function renderEnvTypes(names: EnvTypeNames, strict: boolean): string {
	const union = (listed: readonly string[]): string =>
		listed.length > 0 ? listed.map((n) => `"${n}"`).join(" | ") : "never";

	/** Multi-line union body: `| "a" | "b" …` wrapped at `perLine` names. */
	const unionLines = (listed: readonly string[], perLine: number): string[] => {
		if (listed.length === 0) return ["  | never"];
		const lines: string[] = [];
		for (let i = 0; i < listed.length; i += perLine) {
			lines.push(
				`  | ${listed
					.slice(i, i + perLine)
					.map((n) => `"${n}"`)
					.join(" | ")}`,
			);
		}
		return lines;
	};

	const lines: string[] = [
		ENV_TYPES.header,
		"",
		`type ColorName = ${union(names.colors)};`,
		`type ColorStop = ${REFERENCE_STOPS.map((stop) => `"${stop}"`).join(" | ")};`,
		"type SpacingToken = `${number}` | `${number}_${number}`;",
		`type TextSize = ${union(names.textSizes)};`,
		`type WeightName = ${union(names.weights)};`,
		"",
		"type Variant =",
		...unionLines(names.variants, 8),
		"  ;",
		"",
		"// Every finite class the compiler resolves for this theme: statics plus",
		"// theme-token expansions, enumerated and probe-verified.",
		"type RainbowStatic =",
		...unionLines(names.classes, 6),
		"  ;",
	];

	if (names.spacingRoots.length > 0) {
		lines.push("", `type SpacingRoot = ${union(names.spacingRoots)};`);
	}
	if (names.numericRoots.length > 0) {
		lines.push(`type NumericRoot = ${union(names.numericRoots)};`);
	}

	lines.push("", "type RainbowBase =", "  | RainbowStatic");
	if (names.spacingRoots.length > 0) {
		lines.push("  | `${SpacingRoot}-${SpacingToken}`");
	}
	if (names.numericRoots.length > 0) {
		lines.push("  | `${NumericRoot}-${number}`");
	}

	if (names.customUtilities.length > 0) {
		// Functional utilities are declared as `name-*` — accept any suffix string.
		lines.push(`  | ${names.customUtilities.map((n) => `\`${n}-\${string}\``).join(" | ")}`);
	}
	lines.push("  ;");

	lines.push(
		"",
		"type RainbowClass =",
		"  | RainbowBase",
		"  // Variant-prefixed classes validate the variant name (chained prefixes",
		"  // match through the open remainder). Expanding Variant × RainbowBase",
		"  // eagerly would exceed TypeScript's union-size limits.",
		"  | `${Variant}:${string}`",
	);

	if (!strict) {
		lines.push("  | (string & {});");
	} else {
		lines.push("  ;");
	}

	lines.push(
		"",
		'declare module "rainbowindex" {',
		"  type ClassInput = RainbowClass | false | null | undefined | ClassInput[];",
		"  export function ri(...classes: ClassInput[]): string;",
		"  export function createRi(snapshot: unknown): (...classes: ClassInput[]) => string;",
		"}",
		"",
	);

	return lines.join("\n");
}

/**
 * `rainbowindex-env.d.ts`, from the resolved theme, at the project root: the
 * command takes no `-o`. A file of that name this command did not write — one
 * whose first line is not its header — is kept as `.bak` first (`generatedFile`).
 */
export const planTypes = themeFilePlan<GenerateTypesOptions>({
	file: TYPES_FILE,
	format: ENV_TYPES,
	after: [
		say(
			`Add it to tsconfig.json#include (e.g. "include": ["src", "${TYPES_FILE}"]) so the editor picks up RainbowClass autocomplete.`,
		),
	],
	files({ theme, path, note }, opts) {
		return [{ path, content: renderEnvTypes(envTypeNames(theme, note), opts.strict) }];
	},
});
