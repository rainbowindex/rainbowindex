// @ts-check

/**
 * Regenerates src/fonts/metrics-data.generated.ts from
 * @capsizecss/metrics (a devDependency — the data is checked in so users
 * don't install the 129MB metrics collection).
 *
 * To cover another family, add its capsize entry name to FAMILIES, spelled
 * exactly as its folder in
 * node_modules/@capsizecss/metrics/entireMetricsCollection/ is (`pTSans`, not
 * `ptSans`), and re-run. A name capsize does not have, or has without the average
 * character width the fallback is sized from, throws: a table that quietly
 * lacks a family it lists is one whose fallback nobody gets.
 * `__tests__/core/generated.test.ts` reads the same package, offline, and fails when
 * the checked-in table is not what this writes.
 */

import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { command, moduleDoc } from "./lib/generated.mjs";
import { compareCodeUnits } from "./lib/text.mjs";

const require = createRequire(import.meta.url);

// A curated top-of-the-distribution list, not all ~2000 capsize families: it
// keeps the generated table ~10KB. Extend the list if a user asks.
const FAMILIES = [
	// Locally-installed fallback fonts (metric-match targets)
	"arial",
	"helvetica",
	"helveticaNeue",
	"timesNewRoman",
	"georgia",
	"courierNew",
	"verdana",
	"tahoma",
	"trebuchetMS",
	"segoeUI",
	"roboto",
	// Popular Google families
	"inter",
	"openSans",
	"notoSans",
	"notoSerif",
	"lato",
	"montserrat",
	"poppins",
	"sourceSans3",
	"sourceSerif4",
	"sourceCodePro",
	"raleway",
	"nunito",
	"nunitoSans",
	"merriweather",
	"playfairDisplay",
	"ubuntu",
	"ubuntuMono",
	"pTSans",
	"pTSerif",
	"workSans",
	"rubik",
	"firaSans",
	"firaCode",
	"jetBrainsMono",
	"iBMPlexSans",
	"iBMPlexSerif",
	"iBMPlexMono",
	"dMSans",
	"dMSerifDisplay",
	"manrope",
	"karla",
	"inconsolata",
	"spaceGrotesk",
	"spaceMono",
	"josefinSans",
	"quicksand",
	"mulish",
	"barlow",
	"heebo",
	"oswald",
	"robotoCondensed",
	"robotoSlab",
	"robotoMono",
	"robotoFlex",
	"libreFranklin",
	"libreBaskerville",
	"crimsonText",
	"crimsonPro",
	"bitter",
	"cabin",
	"archivo",
	"outfit",
	"plusJakartaSans",
	"figtree",
	"sora",
	"lexend",
	"urbanist",
	"redHatDisplay",
	"redHatText",
	"publicSans",
	"kanit",
	"hind",
	"dosis",
	"oxygen",
	"overpass",
	"epilogue",
	"lora",
	"eBGaramond",
	"vollkorn",
	"alegreya",
	"cormorantGaramond",
	"exo2",
	"mavenPro",
	"asap",
	"zillaSlab",
	"spectral",
	"newsreader",
	"fraunces",
	"bricolageGrotesque",
	"schibstedGrotesk",
	"instrumentSans",
	"instrumentSerif",
	"geist",
	"geistMono",
	"gabarito",
	"onest",
	"anonymousPro",
	"victorMono",
	"titilliumWeb",
	"varelaRound",
	"chivo",
	"catamaran",
	"abel",
];

/**
 * What the table keeps of one capsize entry.
 *
 * @typedef {object} FontMetrics
 * @property {string} familyName
 * @property {number} ascent
 * @property {number} descent
 * @property {number} lineGap
 * @property {number} unitsPerEm
 * @property {number} [xWidthAvg]
 * @property {string} category
 */

/**
 * The generated module, from the metrics of each family, by name.
 *
 * @param {readonly FontMetrics[]} metrics
 * @returns {string}
 */
export function renderMetrics(metrics) {
	const rows = metrics
		.map((m) => {
			if (!m.xWidthAvg) throw new Error(`${m.familyName}: no xWidthAvg in @capsizecss/metrics`);
			const name = m.familyName.toLowerCase();
			return {
				name,
				line: `\t${JSON.stringify(name)}: [${m.ascent}, ${m.descent}, ${m.lineGap}, ${m.unitsPerEm}, ${m.xWidthAvg}, ${JSON.stringify(m.category)}],`,
			};
		})
		.sort((a, b) => compareCodeUnits(a.name, b.name));

	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"Font metrics for automatic CLS-fallback generation, keyed by lowercased",
				"family name; a row is a `FontMetricsRow` (model.ts).",
			],
			why: "the rows are @capsizecss/metrics' (a devDependency), for the families the script lists.",
		}),
		'import type { FontMetricsRow } from "./model.js";',
		"",
		"export const FONT_METRICS_TABLE: Readonly<Record<string, FontMetricsRow>> = {",
		...rows.map((row) => row.line),
		"};",
		"",
	].join("\n");
}

/**
 * The table, read from the installed @capsizecss/metrics.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	// The collection's entry names, spelled as the package spells them. A
	// case-insensitive filesystem (macOS, by default) resolves `ptSans` to the
	// `pTSans` folder and Linux does not, so a name in the wrong case passed here
	// and failed in CI; compared as strings, it fails everywhere.
	const collection = new Set(
		readdirSync(
			join(dirname(require.resolve("@capsizecss/metrics/package.json")), "entireMetricsCollection"),
		),
	);
	const metrics = FAMILIES.map((name) => {
		if (!collection.has(name)) {
			const near = [...collection].find((entry) => entry.toLowerCase() === name.toLowerCase());
			throw new Error(
				`${name} is not in @capsizecss/metrics${near ? ` (it has ${near})` : ""}: fix or drop it in FAMILIES`,
			);
		}
		try {
			return /** @type {FontMetrics} */ (require(`@capsizecss/metrics/${name}`));
		} catch (error) {
			throw new Error(`${name} is not in @capsizecss/metrics: fix or drop it in FAMILIES`, {
				cause: error,
			});
		}
	});
	return new Map([["src/fonts/metrics-data.generated.ts", renderMetrics(metrics)]]);
}

await command(import.meta.url, generate);
