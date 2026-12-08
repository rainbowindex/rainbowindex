import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ruleIn } from "./compiled-css.js";
import {
	CONTROLS,
	compileAfterTheme,
	controlsTheme,
	DEFAULT_THEME,
	inlinedSheet,
	PRESET,
	presetTheme,
	readShippedTheme,
	shippedThemes,
	THEMES,
	themeText,
} from "./shipped-styles.js";
import { shippedDefaults } from "./theme.js";

describe("shippedThemes", () => {
	it("lists the themes folder's stylesheets by file name, the default among them", () => {
		const themes = shippedThemes();
		expect(themes).toContain(DEFAULT_THEME);
		expect(themes).toEqual([...themes].sort());
		expect(themes.every((name) => name.endsWith(".css") && !name.includes("/"))).toBe(true);
	});
});

describe("themeText and inlinedSheet", () => {
	it("read a theme by its name with the controls it imports inlined", () => {
		const text = themeText();
		expect(text).toBe(inlinedSheet(join(THEMES, DEFAULT_THEME)));
		expect(text).not.toMatch(/^@import/m);
		expect(text).toContain("@utility");
	});
});

describe("readShippedTheme", () => {
	it("is the theme a build reads, with what reading it reported", () => {
		const read = readShippedTheme(DEFAULT_THEME);
		expect(read.codes).toEqual([]);
		expect(read.theme.customUtilities.length).toBeGreaterThan(0);
	});
});

describe("controlsTheme", () => {
	it("reads the controls alone: their utilities, which every theme imports", () => {
		const names = controlsTheme().customUtilities.map(({ name }) => name);
		expect(names.length).toBeGreaterThan(0);
		expect(readShippedTheme().theme.customUtilities.map(({ name }) => name)).toEqual(
			expect.arrayContaining(names),
		);
		expect(inlinedSheet(CONTROLS)).not.toMatch(/^@import/m);
	});
});

describe("compileAfterTheme", () => {
	it("compiles CSS after the theme as an entry does, and says what the run reported", async () => {
		const run = await compileAfterTheme(".card { color: red; }");
		// No sources are scanned, which the run reports, and nothing else.
		expect(run.codes).toEqual(["RI-1401"]);
		expect(ruleIn(run.css, ".card")).not.toBeNull();
		expect(run.result.root.type).toBe("root");
	});
});

describe("PRESET and presetTheme", () => {
	it("are the Tailwind-default preset, read as an entry that imports it", () => {
		expect(PRESET).toMatch(/^@shadow/m);
		expect(shippedDefaults().customUtilities).toEqual([]);
		expect(presetTheme().customUtilities.length).toBeGreaterThan(0);
		expect(presetTheme("@breakpoint { tablet: 50rem; }").breakpoints.tablet).toBe("50rem");
	});
});
