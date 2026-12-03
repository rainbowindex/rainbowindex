/**
 * The scales: the directives whose body is `name: value` entries merged into
 * one theme record, each a typed row.
 *
 * `FLAT_SCALES` (theme/scales.ts) lists the string scales for every layer that
 * reads them — enumeration, the ladders, `generate-tokens` — and must not reach
 * a parser, and each of them keeps every value as written ({@link written}). The
 * three here hold something else, or more: `@text` reads a size and a line
 * height, `@weight` an integer, and `@rounded` names radii while its prelude
 * sets the corner shape and its `--corner-scale` option the shape's compensation.
 */

import { trimCSSWhitespace } from "../chars.js";
import { wholeCall } from "../css/calls.js";
import { CSS_NAME_CLASS } from "../css/names.js";
import { readFontWeight, readNumber } from "../css/numbers.js";
import { topLevelIndexOf } from "../css/top-level.js";
import { diagnostic } from "../diagnostics.js";
import { chainEnd } from "../theme/chains.js";
import {
	CORNER_SHAPE_KEYWORDS,
	type CornerShape,
	defaultCornerScale,
} from "../theme/corner-shape.js";
import type { ResolvedTheme, WritableTheme } from "../theme/resolved-theme.js";
import { checkAliases } from "./aliases.js";
import { keyValueEntries, splitDashed } from "./entries/policy.js";
import type { DeclarationEntry } from "./entries/scan.js";
import type { NamedRecord, ReportAbout, ResolveContext } from "./foundation.js";
import { aNumber, type OptionSchema, oneOf, option, readOptions } from "./options.js";
import { atEntry, type BodyReport } from "./report.js";

/**
 * What a scale's names are. Tokens of a class family: a colon-less `name { … }`
 * in the body defines a utility in the family, and RI-1124 asks it whether an
 * entry takes over a built-in class. Or variants (`@breakpoint`), which belong
 * to no family.
 */
export type ScaleNames =
	| { readonly keys: "tokens"; readonly family: string }
	| { readonly keys: "variants"; readonly family: null };

/** One scale, as the parser reads it. */
export type ScaleRow<F extends NamedRecord> = ScaleNames & {
	/** The theme record the body's entries merge into. */
	readonly field: F;
	/** The overrides the body declares. */
	readonly read: (context: ResolveContext) => ResolvedTheme[F];
};

/** A string scale's body: each value as written. */
export function written({ entries, report }: ResolveContext): Record<string, string> {
	return Object.fromEntries(keyValueEntries(entries, report).map(({ key, value }) => [key, value]));
}

/**
 * A scale whose values `value` reads: undefined when it cannot, which it
 * reports about the entry.
 */
function valued<V>(value: (entry: DeclarationEntry, report: BodyReport) => V | undefined) {
	return ({ entries, report }: ResolveContext): Record<string, V> => {
		const overrides: Record<string, V> = {};
		for (const entry of keyValueEntries(entries, report)) {
			const read = value(entry, atEntry(report, entry.at));
			if (read !== undefined) overrides[entry.key] = read;
		}
		return overrides;
	};
}

/** The line height a `@text` entry that states none is written with. */
const DEFAULT_LINE_HEIGHT = "1.5";

/**
 * A `@text` value: a size, and an optional line height after a top-level comma,
 * or nothing, reported (RI-1056), when a side is written with nothing in it.
 */
function textSize(
	{ key: name, value }: DeclarationEntry,
	report: BodyReport,
): { fontSize: string; lineHeight: string } | undefined {
	// Depth-aware, so `clamp(2rem, 5vw, 4rem), 1.1` keeps the clamp intact.
	const comma = topLevelIndexOf(value, ",");
	const fontSize = trimCSSWhitespace(comma === -1 ? value : value.slice(0, comma));
	const lineHeight = comma === -1 ? DEFAULT_LINE_HEIGHT : trimCSSWhitespace(value.slice(comma + 1));
	if (fontSize !== "" && lineHeight !== "") return { fontSize, lineHeight };
	report.report(
		diagnostic(
			"RI-1056",
			`@text entry "${name}" has no ${fontSize === "" ? "size" : "line height"} in "${value}". Write a size, then a line height if you want one, as in \`${name}: 1rem, 1.5;\`. The entry was skipped.`,
		),
	);
	return undefined;
}

/** A `@weight` value: a font weight (css/numbers.ts), or nothing (RI-1021). */
function weightValue(
	{ key: name, value: raw }: DeclarationEntry,
	report: BodyReport,
): number | undefined {
	const weight = readFontWeight(raw);
	if (weight !== null) return weight;
	report.report(
		diagnostic(
			"RI-1021",
			`Invalid @weight value "${name}: ${raw}". Use a font weight from 1 to 1000, normal or bold.`,
		),
	);
	return undefined;
}

// ---------------------------------------------------------------------------
// @rounded — the shape in the prelude, the compensation in `--corner-scale`
// ---------------------------------------------------------------------------

/** A `@rounded` keyword shape, in any case, as CSS reads a keyword. */
const aCornerKeyword = oneOf(...CORNER_SHAPE_KEYWORDS);

/**
 * Parse the `@rounded <shape>` modifier: `round`, `scoop`, `bevel`, `notch`,
 * `square`, `squircle`, or `superellipse(N)` with a number, read as CSS reads a
 * call (css/calls.ts). `superellipse(infinity)` is CSS and takes no number, so
 * it is not read here. Null when it is none of these.
 */
function parseRoundedModifier(modifier: string): CornerShape | null {
	const shape = aCornerKeyword(modifier);
	if (shape !== undefined) return shape;
	const call = wholeCall(modifier);
	const n = call?.name === "superellipse" ? readNumber(call.inner) : null;
	return n === null ? null : { superellipse: n };
}

/**
 * `@rounded squircle`: the shape, and its default compensation until the body
 * says otherwise. A shape it cannot read sets nothing, and says so (RI-1054).
 */
function readRoundedShape(
	modifier: string,
	theme: Pick<WritableTheme, "corner">,
	report: BodyReport,
): void {
	const shape = parseRoundedModifier(modifier);
	if (shape === null) {
		report.report(
			diagnostic(
				"RI-1054",
				`Unknown @rounded shape "${modifier}". Use ${CORNER_SHAPE_KEYWORDS.join(", ")} or superellipse(<n>). No shape was set.`,
			),
		);
		return;
	}
	theme.corner = { shape, scale: defaultCornerScale(shape) };
}

/**
 * `@rounded`'s one option. It shares the body with the radius names, and a
 * `--` prefix is what tells them apart: every other key names a radius. Both
 * codes are entry-precise (report.ts's `ENTRY_PRECISE`), so a
 * `ri-disable-next-line` above the option silences it and nothing else.
 */
const ROUNDED_OPTIONS: OptionSchema<{ "--corner-scale"?: number }> = {
	options: {
		"--corner-scale": option(
			(value) => {
				const n = aNumber(value);
				return n !== undefined && n > 0 ? n : undefined;
			},
			(_key, value) =>
				diagnostic("RI-1121", `Invalid --corner-scale "${value}". Use a positive number.`),
		),
	},
	unknown: (key) =>
		diagnostic(
			"RI-1122",
			`Unknown @rounded option "${key}". The only option is --corner-scale. A key without "--" names a radius: "roof: 24px" makes rounded-roof.`,
		),
};

/**
 * A `@rounded` body. The prelude is the corner shape, and a `--` key is the
 * shape's compensation (`--corner-scale`): every other key names a radius, the
 * bare one among them (`--DEFAULT` reaches the row as `DEFAULT`).
 */
function readRounded({ theme, prelude, entries, report }: ResolveContext): Record<string, string> {
	if (prelude !== undefined) readRoundedShape(prelude, theme, report);
	const [options, radii] = splitDashed(keyValueEntries(entries, report));
	const read = readOptions(ROUNDED_OPTIONS, options, report);
	// The compensation is a shape's: with none named yet, there is nothing to scale.
	const scale = read["--corner-scale"];
	if (scale !== undefined && theme.corner !== null) theme.corner = { ...theme.corner, scale };
	return Object.fromEntries(radii.map(({ key, value }) => [key, value]));
}

/** The scales that are not FLAT_SCALES rows, by directive. */
export const SCALES = {
	rounded: { keys: "tokens", field: "radii", family: "rounded", read: readRounded },
	weight: { keys: "tokens", field: "weights", family: "font", read: valued(weightValue) },
	text: { keys: "tokens", field: "text", family: "text", read: valued(textSize) },
} as const satisfies {
	readonly rounded: ScaleRow<"radii">;
	readonly weight: ScaleRow<"weights">;
	readonly text: ScaleRow<"text">;
};

// ---------------------------------------------------------------------------
// @shadow — a value that names another token
// ---------------------------------------------------------------------------

/**
 * A @shadow value that is only another token's class name, e.g. `alias:
 * shadow-md`. The name is any `@shadow` key ({@link CSS_NAME_CLASS}), so
 * `alias: shadow-café` names the `café` shadow as `shadow-md` names `md`.
 */
const SHADOW_ALIAS_RE = new RegExp(`^shadow-(${CSS_NAME_CLASS}+)$`, "u");

/**
 * Rewrite `alias: shadow-md` into `var(--shadow-md)` once every @shadow
 * directive has merged, so a token defined in a later block still resolves.
 * The token layer walks these var() references and emits the referenced token
 * alongside the alias.
 */
export function finishShadowAliases(
	theme: Pick<WritableTheme, "shadows">,
	report: ReportAbout,
): void {
	// Collected before anything is rewritten: the rewrite below replaces a value
	// with `var(…)`, which no longer matches the alias pattern, so a chain has to
	// be walked over the values as written.
	const aliases = new Map<string, string>();
	for (const [name, value] of Object.entries(theme.shadows)) {
		const match = SHADOW_ALIAS_RE.exec(value);
		if (match) aliases.set(name, match[1]);
	}
	const resolved = checkAliases(
		aliases,
		{
			defined: (target) => Object.hasOwn(theme.shadows, target),
			// A cycle emits var() references that point at each other, which CSS
			// calls guaranteed-invalid: the shadow would resolve to nothing at all,
			// with no hint as to why.
			circular: (name) => chainEnd(name, (at) => aliases.get(at)) === null,
			missing: (name, target) =>
				diagnostic(
					"RI-1123",
					`@shadow alias "${name}: shadow-${target}" names "${target}", which isn't defined. Define the token, or write the value out.`,
				),
			cycle: (name, target) =>
				diagnostic(
					"RI-1125",
					`@shadow alias "${name}: shadow-${target}" is part of a circular alias chain. Break the cycle.`,
				),
		},
		(name, found) => report("shadow", name, found),
	);
	theme.shadows = {
		...theme.shadows,
		...Object.fromEntries([...resolved].map(([name, target]) => [name, `var(--shadow-${target})`])),
	};
}
