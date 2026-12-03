/**
 * The Google Fonts metadata, from the response to the URL a build emits.
 *
 * The fixture is the shape `https://fonts.google.com/metadata/fonts` sends:
 * axes without an `ital` axis, and every file of a family listed under `fonts`
 * as `400` or `400i`. That map is the only place the metadata says whether a
 * family has italics, and which weights a static family has.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { compileProject } from "../../src/compile/index.js";
import type { GoogleFontResolver } from "../../src/fonts/google/index.js";
import { consoleFromHere } from "../helpers/console.js";
import { codesOf } from "../helpers/diagnostics.js";
import { freshGoogleFontResolver } from "../helpers/fonts.js";
import {
	ALL_WEIGHTS,
	type FontLoad,
	isolatedFontLoad,
	metadataFamily,
	serveMetadata,
	writeFontCache,
} from "../helpers/google-fonts.js";
import { ACTIVATE } from "../helpers/test-project.js";

/** The files of a family with every weight, as the endpoint lists them: `100` to `900`. */
const WEIGHTS = ALL_WEIGHTS.map(String);

const FAMILIES = [
	metadataFamily(
		"Inter",
		[
			["opsz", 14, 32],
			["wght", 100, 900],
		],
		[...WEIGHTS, ...WEIGHTS.map((w) => `${w}i`)],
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

/**
 * The resolver every build runs, as a new process has it, loading from the
 * test's folder: it holds the metadata for the whole process, and each test
 * here wants to load it afresh under the environment it set.
 */
const resolver = (): Promise<GoogleFontResolver> => freshGoogleFontResolver(fonts.cwd);

/** Compile a stylesheet using every slot, through {@link resolver} unless the test hands one. */
async function compile(css: string, resolveFonts?: GoogleFontResolver) {
	return compileProject({
		css: ACTIVATE + css,
		classNames: ["font-sans", "font-serif", "font-display", "font-script"],
		resolveImport: null,
		resolveFonts: resolveFonts ?? (await resolver()),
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

describe("narrowing a Google slot to what its family ships", () => {
	it("keeps the italics and lists a static family's weights", async () => {
		serveMetadata(FAMILIES);
		const result = await compile(SLOTS);
		expect(codesOf(result)).toEqual([]);
		expect(importedFamilies(result.css)).toEqual([
			"Inter:ital,wght@0,100..900;1,100..900",
			"Lato:ital,wght@0,100;1,100;0,300;1,300;0,400;1,400;0,700;1,700;0,900;1,900",
			"Lobster:wght@400",
			"Molle:ital,wght@0,400;1,400",
		]);
	});

	it("emits the same URLs from the cache as from the network", async () => {
		const { calls } = serveMetadata(FAMILIES);
		const online = importedFamilies((await compile(SLOTS)).css);
		expect(calls()).toBe(1);

		// A second resolver, as a second process would have: it reads the cache
		// the first one wrote.
		vi.stubEnv("RI_OFFLINE", "1");
		const offline = await compile(SLOTS);
		expect(codesOf(offline)).toEqual([]);
		expect(importedFamilies(offline.css)).toEqual(online);
		expect(calls()).toBe(1);
	});

	it("loads the metadata once per resolver, and every build reads it", async () => {
		const { calls } = serveMetadata(FAMILIES);
		const shared = await resolver();
		const first = await compile(SLOTS, shared);
		const second = await compile(SLOTS, shared);
		expect(calls()).toBe(1);
		expect(second.css).toBe(first.css);
		expect(codesOf(second)).toEqual([]);
	});

	it("reads a cache written before it held weight lists as no cache", async () => {
		// Such a cache cannot say whether a family has italics, and narrowing on
		// it would drop them again, so the defaults stand and RI-1206 says why.
		writeFontCache(fonts, [{ family: "Inter", variable: true, category: "sans-serif", axes: [] }]);
		vi.stubEnv("RI_OFFLINE", "1");

		const result = await compile('@font { sans { family: "Inter"; from: google; } }');
		expect(importedFamilies(result.css)).toEqual(["Inter:ital,wght@0,100..900;1,100..900"]);
		expect(codesOf(result)).toEqual(["RI-1206"]);
	});
});

describe("font metadata warnings in the build's warning stream", () => {
	it("reports RI-1206 as a build warning, which ri-disable reaches", async () => {
		vi.stubEnv("RI_OFFLINE", "1");
		const out = consoleFromHere();
		const css = '@font { sans { family: "Inter"; from: google; } }';

		const loud = await compile(css);
		expect(codesOf(loud)).toEqual(["RI-1206"]);

		const quiet = await compile(`/* ri-disable RI-1206 */\n${css}`);
		expect(codesOf(quiet)).toEqual([]);
		expect(out.warns).toEqual([]);
	});

	it("turns the cache off for an absolute RI_CACHE_DIR, and says so offline", async () => {
		vi.stubEnv("RI_CACHE_DIR", `${fonts.cwd}/abs`);
		vi.stubEnv("RI_OFFLINE", "1");
		const result = await compile(SLOTS);
		expect(codesOf(result)).toEqual(["RI-1208", "RI-1206"]);
	});

	it("turns the cache off for a traversing RI_CACHE_DIR, and still loads the metadata online", async () => {
		// The metadata loads; nothing claims the fetch failed or that defaults apply.
		const { calls } = serveMetadata(FAMILIES);
		vi.stubEnv("RI_CACHE_DIR", "../outside");
		const result = await compile(SLOTS);
		expect(calls()).toBe(1);
		expect(codesOf(result)).toEqual(["RI-1209"]);
		expect(importedFamilies(result.css)[1]).toMatch(/^Lato:ital,wght@0,100;/);
	});
});
