// @ts-check

/**
 * Regenerates src/styles/tailwind.css from Tailwind CSS v4's own theme.css.
 *
 * The preset is checked in — users must not need a network fetch to install
 * the package — but the values are Tailwind's, so transcribing them by hand
 * would be both tedious and a source of silent drift. This script reads the
 * upstream file and rewrites the preset in Rainbow Index directives.
 *
 * Upstream is the `theme.css` of the `tailwindcss` this workspace installs,
 * read offline, and the release named in both headers is that package's
 * version. The bench depends on Tailwind, so that is where it is resolved
 * from: moving the bench to another release fails `__tests__/core/generated.test.ts`
 * until this is re-run and the diff read, rather than leaving the preset on a
 * release nothing checks it against.
 *
 * The translation is the Tailwind migrator's: upstream is read as it reads a
 * project's `@theme` (`readTailwindTheme`), each key goes where it puts the
 * same key (`target`), a modifier lands on its entry as it lands one
 * (`applyModifiers`), a shadow size becomes the `@utility` it writes, and every
 * block is printed as it prints one. So the preset and a migrated project say
 * the same thing for the same declaration. What is the preset's own is its
 * policy over that: which directives it writes and in what order, one `@color`
 * block per family, numeric stops only, the bare `DEFAULT` first, and the two
 * entries Tailwind implements as utilities rather than theme tokens,
 * `leading-none` and `container`, each commented where it is emitted.
 *
 * Review the diff before committing. A Tailwind release that adds a color
 * family shows up here as new @color blocks. A release that renames or removes
 * a namespace, or reworks the deprecated block, throws — every scale this
 * script reads is asserted, because the alternative is a preset that silently
 * lost a whole scale and a script that still exits 0.
 *
 * The same run writes `src/migrate/preset-scales.generated.ts`: the token
 * names of every block and the animations, because the Tailwind migrator turns
 * a cleared namespace into one removal per token and cannot read a file to learn
 * them, and each breakpoint's length, which it compares a `@custom-variant`
 * against.
 */

import { printDeclaration } from "../src/css/print.js";
import { SCALES } from "../src/directives/scales.js";
import { NO_COMMENTS, SHADOW_FAMILIES } from "../src/migrate/model.js";
import { applyModifiers } from "../src/migrate/modifiers.js";
import {
	printBucket,
	printKeyframes,
	printShadowUtility,
	printSourceBlock,
} from "../src/migrate/print.js";
import { shadowDeclarations } from "../src/migrate/shadows.js";
import { readTailwindTheme, target } from "../src/migrate/theme.js";
import { defaultTheme } from "../src/theme/defaults.js";
import { BARE_SCALE_KEY, FLAT_SCALES } from "../src/theme/scales.js";
import { command, moduleDoc } from "./lib/generated.mjs";
import { packNames, wrapDocComment } from "./lib/layout.mjs";
import { installedTailwindTheme } from "./lib/tailwind-install.mjs";
import { DIFFERENCES } from "./preset/differences.mjs";

/** @typedef {import("../src/migrate/model.js").Bucket} Bucket */
/** @typedef {import("../src/migrate/model.js").ThemeDeclaration} Declaration */
/** @typedef {import("../src/migrate/model.js").DefinedEntry} DefinedEntry */
/** @typedef {import("../src/migrate/model.js").Entry} Entry */
/** @typedef {import("../src/migrate/model.js").Modifier} Modifier */
/** @typedef {import("../src/migrate/model.js").ShadowUtility} ShadowUtility */
/** @typedef {import("../src/migrate/model.js").Theme} Theme */

// ---------------------------------------------------------------------------
// Upstream
// ---------------------------------------------------------------------------

/**
 * The preludes of upstream's two `@theme` rules. The live tokens are in the
 * first; the second is `reference`, so Tailwind emits none of it — its
 * deprecated aliases.
 */
const LIVE_THEME = "default";
const DEPRECATED_THEME = "default inline reference";

/**
 * What upstream keeps in its deprecated block that the preset carries: the bare
 * forms `rounded`, `shadow`, `blur` and `drop-shadow` read, and `shadow-inner`,
 * still a Tailwind v4 class. A release that moves one out of the block is read
 * wherever it lands; one that drops it fails here rather than in a build that
 * loses the class.
 */
const DEPRECATED_KEYS = ["--radius", "--shadow", "--shadow-inner", "--blur", "--drop-shadow"];

/**
 * One upstream `@theme` rule, held to what the preset reads: `--name: value`
 * tokens and the `@keyframes` nested among them. Anything else throws, because
 * a statement the preset does not read is one it would silently drop.
 *
 * @param {string} prelude
 * @param {import("../src/migrate/theme.js").TailwindThemeRule | undefined} rule
 */
function tokensOf(prelude, rule) {
	if (rule === undefined) throw new Error(`upstream theme.css has no \`@theme ${prelude}\``);
	const [carried] = rule.carried;
	if (carried !== undefined) {
		throw new Error(
			`upstream theme.css has \`${carried}\` inside \`@theme ${prelude}\`, which this script does not read. ` +
				"Read the upstream file and teach the reader.",
		);
	}
	for (const name of rule.declarations.keys()) {
		if (!name.startsWith("--")) {
			throw new Error(
				`upstream theme.css has a \`@theme\` declaration that is not a token: ${name}`,
			);
		}
	}
	return rule;
}

/**
 * Upstream's theme.css, read as the migrator reads a project's: its
 * declarations, the live tokens then the deprecated aliases, and its keyframes.
 *
 * @param {string} source
 */
function readUpstream(source) {
	const themes = readTailwindTheme(source);
	if (themes.size !== 2 || !themes.has(LIVE_THEME) || !themes.has(DEPRECATED_THEME)) {
		// The structure this script was written against. A third rule, or the
		// aliases folded into the live one, is a rework to read before the preset
		// follows it, not one to translate quietly.
		throw new Error(
			`upstream theme.css has @theme rules [${[...themes.keys()].join("; ")}], not ` +
				`\`@theme ${LIVE_THEME}\` and \`@theme ${DEPRECATED_THEME}\` — the split this ` +
				"script relies on is gone. Read the upstream file and update the reader.",
		);
	}
	const live = tokensOf(LIVE_THEME, themes.get(LIVE_THEME));
	const deprecated = tokensOf(DEPRECATED_THEME, themes.get(DEPRECATED_THEME));
	for (const key of DEPRECATED_KEYS) {
		if (!deprecated.declarations.has(key) && !live.declarations.has(key)) {
			throw new Error(
				`upstream theme.css no longer defines \`${key}\`. The preset carries it; find its new home.`,
			);
		}
	}
	return {
		declarations: [...live.declarations, ...deprecated.declarations],
		keyframes: live.keyframes,
	};
}

// ---------------------------------------------------------------------------
// The translation, which is the migrator's
// ---------------------------------------------------------------------------

/**
 * An upstream declaration as the migrator reads one: no comments, since the
 * preset writes its own.
 *
 * @param {string} key
 * @param {string} value
 * @returns {Declaration}
 */
const declarationOf = (key, value) => ({ property: key, value, comments: NO_COMMENTS });

/**
 * A declaration's value as the entry it becomes.
 *
 * @param {Declaration} declaration
 * @returns {DefinedEntry}
 */
const entryOf = ({ property, value }) => ({
	kind: "defined",
	value,
	nested: null,
	found: `${property}: ${value}`,
	comments: NO_COMMENTS,
	block: 0,
});

/**
 * Upstream's declarations, each where the migrator puts the same key: a
 * directive's entries by directive, each modifier landed on the entry it
 * modifies, and each shadow size as its utility. A key with nowhere to go here —
 * a namespace with no counterpart — is left out, as is a value the migrator
 * would report: a shadow the engine emits nothing for, or a modifier with no
 * place, throws.
 *
 * @param {readonly (readonly [string, string])[]} declarations
 * @returns {Theme}
 */
function translate(declarations) {
	/** @type {Map<string, Map<string, Entry>>} */
	const directives = new Map();
	/** @type {Map<string, ShadowUtility>} */
	const utilities = new Map();
	/** @type {Modifier[]} */
	const modifiers = [];
	for (const [key, value] of declarations) {
		const declaration = declarationOf(key, value);
		const where = target(key);
		if (where.kind === "entry") {
			const bucket = directives.get(where.directive) ?? new Map();
			directives.set(where.directive, bucket);
			bucket.set(where.token, entryOf(declaration));
		} else if (where.kind === "modifier") {
			const { directive, token, modifier, modifies } = where;
			modifiers.push({ directive, token, modifier, modifies, declaration, block: 0 });
		} else if (where.kind === "utility") {
			const body = shadowDeclarations(where.family, value);
			if (body === null) throw new Error(`the engine emits nothing for ${where.family}: ${value}`);
			const shadow = { family: where.family, declarations: body, entry: entryOf(declaration) };
			utilities.set(where.utility, shadow);
		}
	}
	const { theme, steps = [] } = applyModifiers({
		directives,
		utilities,
		root: new Map(),
		modifiers,
	});
	if (steps.length > 0) {
		throw new Error(
			`upstream theme.css has what the migrator cannot place:\n${steps
				.map(({ found, reason }) => `  ${found}: ${reason}`)
				.join("\n")}`,
		);
	}
	return theme;
}

// ---------------------------------------------------------------------------
// The preset's policy
// ---------------------------------------------------------------------------

/**
 * The token blocks the preset writes, in its order, each under its comment.
 * A key that lands in any other directive — `@font`, `@spacing` — is left out.
 */
const BLOCKS = [
	["color", "Colors — one block per family, so a diff names the family that changed."],
	["breakpoint", "Breakpoints"],
	["text", "Text sizes — `name: <font-size>, <line-height>`"],
	["weight", "Font weights"],
	["leading", "Line heights"],
	["tracking", "Letter spacing"],
	["rounded", "Corner radii — --DEFAULT is what bare `rounded` reads"],
	["shadow", "Box shadows — --DEFAULT is what bare `shadow` reads"],
	["blur", "Blur — --DEFAULT is what bare `blur` reads"],
	["ease", "Easing"],
];

/**
 * `leading-none` is a static utility upstream, not a `--leading-*` token, so
 * the namespace never holds it. Rainbow Index has no static form either: every
 * `leading-<name>` reads the theme. Name it explicitly or the single most-used
 * line height in Tailwind's vocabulary resolves to nothing.
 */
const LEADING_NONE = entryOf(declarationOf("--leading-none", "1"));

/**
 * `entries` with the bare form first: upstream keeps the bare forms apart, in
 * its deprecated block, and the preset leads each scale with the one the bare
 * class reads.
 *
 * @template T
 * @param {Iterable<[string, T]>} entries
 * @param {string} bare The key of the bare form.
 * @returns {[string, T][]}
 */
const bareFirst = (entries, bare) =>
	[...entries].sort(([a], [b]) => Number(b === bare) - Number(a === bare));

/**
 * `@color`'s entries as one block per family, numeric stops only: `black` and
 * `white` are keywords the engine always knows.
 *
 * @param {Bucket} bucket
 * @returns {Map<string, Map<string, Entry>>}
 */
function colorFamilies(bucket) {
	/** @type {Map<string, Map<string, Entry>>} */
	const families = new Map();
	for (const [token, entry] of bucket) {
		const split = token.lastIndexOf("-");
		if (split === -1 || !/^\d+$/.test(token.slice(split + 1))) continue;
		const family = token.slice(0, split);
		const stops = families.get(family) ?? new Map();
		families.set(family, stops);
		stops.set(token, entry);
	}
	return families;
}

/**
 * The preset's token blocks, in its order: each directive's entries, with the
 * entries the preset adds and the bare `DEFAULT` first. Throws on a directive
 * upstream fills nothing in — a renamed namespace would otherwise delete a
 * whole scale and still exit 0.
 *
 * @param {Theme} theme
 * @returns {{ directive: string; comment: string; buckets: Bucket[] }[]}
 */
function tokenBlocks({ directives }) {
	return BLOCKS.map(([directive, comment]) => {
		const bucket = directives.get(directive);
		if (bucket === undefined || bucket.size === 0) throw missingScale(directive);
		if (directive === "color")
			return { directive, comment, buckets: [...colorFamilies(bucket).values()] };
		const entries = bareFirst(bucket, BARE_SCALE_KEY);
		const own = directive === "leading" ? [["none", LEADING_NONE], ...entries] : entries;
		return { directive, comment, buckets: [new Map(/** @type {[string, Entry][]} */ (own))] };
	});
}

/**
 * @param {string} scale
 * @returns {Error}
 */
const missingScale = (scale) =>
	new Error(
		`upstream theme.css has no \`${scale}\` tokens. Tailwind renamed or removed the namespace; ` +
			"update this script rather than shipping a preset that is missing the scale.",
	);

/**
 * The animations, each joined to the keyframes named after it: the canonical
 * form nests the `@keyframes` inside the entry, and repeats the entry's name
 * because the emitted `@keyframes` is named after the entry.
 *
 * @param {Theme} theme
 * @param {ReadonlyMap<string, string>} keyframes
 * @returns {Map<string, Entry>}
 */
function animations({ directives }, keyframes) {
	const bucket = directives.get("animate");
	if (bucket === undefined || bucket.size === 0) throw missingScale("animate");
	return new Map(
		[...bucket].map(([name, entry]) => {
			if (entry.kind !== "defined") throw new Error(`@animate ${name}: upstream removes it`);
			const body = keyframes.get(name);
			if (body === undefined) throw new Error(`@animate ${name}: no @keyframes found upstream`);
			const frames = printKeyframes({ name, body });
			return [name, { ...entry, nested: { key: "animation", lines: [frames] } }];
		}),
	);
}

/**
 * Each shadow family's sizes, in upstream order, the bare form first. Throws on
 * a family upstream sizes nothing in.
 *
 * @param {Theme} theme
 * @returns {[string, ShadowUtility][][]}
 */
function shadowFamilies({ utilities }) {
	return SHADOW_FAMILIES.map((family) => {
		const sizes = [...utilities].filter(([, shadow]) => shadow.family === family);
		if (sizes.length === 0) throw missingScale(family);
		return bareFirst(sizes, family);
	});
}

// ---------------------------------------------------------------------------
// The header
// ---------------------------------------------------------------------------

/**
 * Each theme record a scale directive fills, by the directive: the scales of
 * their own, the flat ones, and those of `@rounded`, `@weight` and `@text`.
 */
const SCALE_RECORDS = new Map(
	/** @type {[string, string][]} */ ([
		["color", "colors"],
		["spacing", "spacing"],
		...Object.entries(FLAT_SCALES).map(([directive, { field }]) => [directive, field]),
		...Object.entries(SCALES).map(([directive, { field }]) => [directive, field]),
		["animate", "animations"],
	]),
);

/**
 * The scales Rainbow Index ships a token in before any directive runs, each
 * with the names it ships: what the default theme holds.
 *
 * @returns {[string, string[]][]}
 */
function shippedScales() {
	const theme = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (defaultTheme()));
	return [...SCALE_RECORDS].flatMap(([directive, field]) => {
		const record = theme[field];
		const names = record !== null && typeof record === "object" ? Object.keys(record) : [];
		return names.length === 0 ? [] : [/** @type {[string, string[]]} */ ([directive, names])];
	});
}

/**
 * `items` as prose: `a`, `a and b`, `a, b and c`.
 *
 * @param {readonly string[]} items
 */
const inProse = (items) =>
	items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/**
 * The sentence that says what ships without the preset, from the default theme.
 *
 * @returns {string}
 */
function shippedSentence() {
	const scales = shippedScales();
	const listed = inProse(
		scales.map(([directive, names]) => `\`@${directive}\` (${names.join(", ")})`),
	);
	const count = `${scales.length} scale${scales.length === 1 ? "" : "s"}`;
	return (
		`Without this file, Rainbow Index ships tokens in ${count} only: ${listed}. Every other scale starts ` +
		"empty, on purpose: a token you did not define is a token nobody has to reason about. This " +
		"file is the opt-in opposite, for a project migrating from Tailwind or one that just wants a " +
		"familiar starting scale:"
	);
}

/**
 * One difference as a bullet of the header's list.
 *
 * @param {import("./preset/differences.mjs").Difference} difference
 * @returns {string[]}
 */
function differenceLines({ says }) {
	const lines = says.flatMap((said) =>
		typeof said === "string" ? wrapDocComment(said, "    ") : [` *       ${said.code}`],
	);
	return [lines[0].replace(/^ \* {5}/, " *   - "), ...lines.slice(1)];
}

/**
 * @param {string} provenance
 * @returns {string[]}
 */
function renderHeader(provenance) {
	return [
		"/*",
		" * rainbowindex/tailwind.css — Tailwind CSS v4's default theme, as directives.",
		" *",
		// The stylesheet ships, and this comment reaches every build that imports
		// it, so it speaks to the reader of that build rather than naming the
		// repository's command and test as `moduleDoc` (lib/generated.mjs) does.
		` * GENERATED by scripts/generate-preset.mjs ${provenance},`,
		" * out of Tailwind's own theme.css. Do not edit by hand; re-run the script",
		" * instead. Tailwind CSS is MIT-licensed — see NOTICE.md.",
		" *",
		...wrapDocComment(shippedSentence()),
		" *",
		' *   @import "rainbowindex";',
		' *   @import "rainbowindex/tailwind.css";',
		" *",
		" * Import it after the package, and override anything it sets by declaring",
		" * the same token after it — later blocks win.",
		" *",
		" * KNOWN DIFFERENCES from Tailwind, which no theme file can paper over:",
		" *",
		...DIFFERENCES.flatMap(differenceLines),
		" */",
		"",
	];
}

// ---------------------------------------------------------------------------
// The files
// ---------------------------------------------------------------------------

/**
 * `container`.
 *
 * Upstream this is a utility, not a token: `width: 100%` plus a `max-width`
 * at every breakpoint, read from the same `--breakpoint-*` values `@breakpoint`
 * gets. Rainbow Index has no `container` utility of its own, so the preset
 * defines one from the breakpoints it emits. The nesting is the only visible
 * difference — Tailwind writes one flat rule per breakpoint, this writes the
 * media queries inside the class — and the computed result is the same in
 * every browser that supports `oklch()`.
 *
 * @param {readonly string[]} lengths
 * @returns {string[]}
 */
function renderContainer(lengths) {
	return [
		"/* Container — width: 100% capped at each breakpoint, as upstream */",
		printSourceBlock("@utility container", [
			printDeclaration("width", "100%"),
			...lengths.map((length) =>
				printSourceBlock(`@media (min-width: ${length})`, [printDeclaration("max-width", length)]),
			),
		]),
		"",
	];
}

/**
 * The preset, from upstream's theme.css, and what the migrator needs to know
 * of it: the token names of each directive block and the animations, in the
 * preset's order, and the breakpoints.
 *
 * @param {string} source Upstream's theme.css.
 * @param {string} provenance Where it came from, for the generated header.
 * @returns {{ css: string; scales: Map<string, string[]>; breakpoints: [string, string][] }}
 */
function renderPreset(source, provenance) {
	const upstream = readUpstream(source);
	const theme = translate(upstream.declarations);
	const blocks = tokenBlocks(theme);
	const animate = animations(theme, upstream.keyframes);
	const breakpoints = [...(theme.directives.get("breakpoint") ?? [])].map(
		([name, { value }]) => /** @type {[string, string]} */ ([name, value]),
	);
	const lines = [
		...renderHeader(provenance),
		...blocks.flatMap(({ directive, comment, buckets }) => [
			`/* ${comment} */`,
			...buckets.flatMap((bucket) => [printBucket(`@${directive}`, bucket), ""]),
		]),
		...renderContainer(breakpoints.map(([, length]) => length)),
		"/* Animations — the keyframes are emitted only when the class is used. */",
		printBucket("@animate", animate),
		"",
		"/*",
		" * inset-shadow / text-shadow / drop-shadow.",
		" *",
		" * These three families resolve arbitrary values and `none`, but read no",
		" * theme namespace, so there is no token block that could name their sizes.",
		" * Defining them as utilities is the whole of the workaround, and it costs",
		" * nothing: an unused @utility emits no CSS.",
		" */",
		...shadowFamilies(theme).flatMap((sizes) => [
			...sizes.map(([name, shadow]) => printShadowUtility(name, shadow)),
			"",
		]),
	];
	/** @type {Map<string, string[]>} */
	const scales = new Map(
		blocks.map(({ directive, buckets }) => [
			directive,
			buckets.flatMap((bucket) => [...bucket.keys()]),
		]),
	);
	scales.set("animate", [...animate.keys()]);
	return {
		css: `${lines.join("\n").replace(/\n+$/, "")}\n`,
		scales,
		breakpoints,
	};
}

/**
 * `preset-scales.generated.ts`: the token names of each directive, packed
 * (`packNames`), which keeps 286 colours to a few lines and each name a literal
 * a grep finds, and each breakpoint's length. Data only: `preset-scales.ts`
 * reads it.
 *
 * @param {ReturnType<typeof renderPreset>} preset
 * @param {string} provenance
 * @returns {string}
 */
function renderScales({ scales, breakpoints }, provenance) {
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"The token names `rainbowindex/tailwind.css` defines, by directive, in the",
				"preset's own order.",
			],
			why: `the names are the preset's, ${provenance}, written in the run that writes the preset itself. \`preset-scales.ts\` reads them.`,
		}),
		"",
		"export const PRESET_TOKENS: Readonly<Record<string, readonly string[]>> = {",
		...[...scales].flatMap(([directive, names]) => [
			`\t${directive}: [`,
			...packNames(names, { indent: 2 }),
			"\t],",
		]),
		"};",
		"",
		"/** The preset's breakpoints, each with the length it is. */",
		"export const PRESET_BREAKPOINTS: Readonly<Record<string, string>> = {",
		...breakpoints.map(([name, length]) => `\t${JSON.stringify(name)}: ${JSON.stringify(length)},`),
		"};",
		"",
	].join("\n");
}

/**
 * Both files, from the installed Tailwind's theme.css.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	const { source, version } = installedTailwindTheme();
	const provenance = `from tailwindcss v${version}`;
	const preset = renderPreset(source, provenance);
	return new Map([
		["src/styles/tailwind.css", preset.css],
		["src/migrate/preset-scales.generated.ts", renderScales(preset, provenance)],
	]);
}

await command(import.meta.url, generate);
