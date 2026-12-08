/**
 * The Google Fonts metadata as a whole build meets it: the stylesheet URLs one
 * build emits for the families it narrowed, and what the load reports in the
 * build's own warning stream — in order, and within reach of `ri-disable`.
 *
 * The fixture is the shape `https://fonts.google.com/metadata/fonts` sends:
 * axes without an `ital` axis, and every file of a family listed under `fonts`
 * as `400` or `400i`. That map is the only place the metadata says whether a
 * family has italics, and which weights a static family has.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GoogleFontResolver } from "../../src/fonts/google/index.js";
import { consoleFromHere } from "../helpers/console.js";
import {
	ALL_WEIGHT_FILES,
	type FontLoad,
	isolatedFontLoad,
	metadataFamily,
	serveMetadata,
} from "../helpers/google-fonts.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { entry } from "../helpers/test-project.js";

const FAMILIES = [
	metadataFamily(
		"Inter",
		[
			["opsz", 14, 32],
			["wght", 100, 900],
		],
		[...ALL_WEIGHT_FILES, ...ALL_WEIGHT_FILES.map((w) => `${w}i`)],
	),
	metadataFamily(
		"Lato",
		[],
		["100", "300", "400", "700", "900", "100i", "300i", "400i", "700i", "900i"],
	),
	metadataFamily("Lobster", [], ["400"]),
	metadataFamily("Molle", [], ["400i"]),
];

let fonts: FontLoad;
beforeEach(() => {
	fonts = isolatedFontLoad();
});

/** The classes that read every slot {@link SLOTS} declares. */
const SLOT_CLASSES = ["font-sans", "font-serif", "font-display", "font-script"];

/** Build `css` as an entry, its fonts resolved by a new process's resolver unless the test hands one. */
async function compile(css: string, resolveFonts?: GoogleFontResolver) {
	return compileStylesheet(entry(css), SLOT_CLASSES, {
		resolveFonts: resolveFonts ?? (await fonts.resolver()),
	});
}

/** The Google Fonts families the output imports, as `Family:axes`. */
function importedFamilies(css: string): string[] {
	return [...css.matchAll(/css2\?family=([^&"]+)/g)].map((m) => decodeURIComponent(m[1]));
}

const SLOTS = `@font {
	sans { family: "Inter"; from: google; }
	serif { family: "Lato"; from: google; }
	display { family: "Lobster"; from: google; }
	script { family: "Molle"; from: google; }
}`;

describe("the URLs a build emits", () => {
	it("keep the italics and list a static family's weights, from the network and from the cache alike", async () => {
		const { calls } = serveMetadata(FAMILIES);
		const online = await compile(SLOTS);
		expect(online.codes).toEqual([]);
		expect(importedFamilies(online.css)).toEqual([
			"Inter:ital,wght@0,100..900;1,100..900",
			"Lato:ital,wght@0,100;1,100;0,300;1,300;0,400;1,400;0,700;1,700;0,900;1,900",
			"Lobster:wght@400",
			"Molle:ital,wght@0,400;1,400",
		]);
		expect(calls()).toBe(1);

		// A second process, offline: it reads the cache the first one wrote.
		vi.stubEnv("RI_OFFLINE", "1");
		const offline = await compile(SLOTS);
		expect(offline.codes).toEqual([]);
		expect(importedFamilies(offline.css)).toEqual(importedFamilies(online.css));
		expect(calls()).toBe(1);
	});
});

describe("font metadata warnings in the build's warning stream", () => {
	it("reports RI-1206 as a build warning, which ri-disable reaches", async () => {
		vi.stubEnv("RI_OFFLINE", "1");
		const out = consoleFromHere();
		const css = '@font { sans { family: "Inter"; from: google; } }';

		const loud = await compile(css);
		expect(loud.codes).toEqual(["RI-1206"]);

		const quiet = await compile(`/* ri-disable RI-1206 */\n${css}`);
		expect(quiet.codes).toEqual([]);
		expect(out.warns).toEqual([]);
	});

	it("says the cache is off for an absolute RI_CACHE_DIR before it says nothing was cached", async () => {
		vi.stubEnv("RI_CACHE_DIR", `${fonts.cwd}/abs`);
		vi.stubEnv("RI_OFFLINE", "1");
		const result = await compile(SLOTS);
		expect(result.codes).toEqual(["RI-1208", "RI-1206"]);
	});
});
