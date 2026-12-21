import { describe, expect, it } from "vitest";
import { dependency, installedEngine } from "./package-layout.js";

const MANIFEST = "node_modules/rainbowindex/package.json";
const exportsOf = (files: Readonly<Record<string, string>>) =>
	(JSON.parse(files[MANIFEST]) as { exports: Record<string, string> }).exports;

describe("installedEngine", () => {
	it("writes each sheet beside a manifest exporting it as the published package does", () => {
		const files = installedEngine({ "index.css": "/* base */", "themes/neutral.css": "/* t */" });
		expect(files["node_modules/rainbowindex/themes/neutral.css"]).toBe("/* t */");
		expect(exportsOf(files)).toEqual({
			".": "./index.css",
			"./index.css": "./index.css",
			"./themes/*.css": "./themes/*.css",
		});
	});

	it("exports only the sheets it carries", () => {
		expect(exportsOf(installedEngine({ "index.css": "", "tailwind.css": "" }))).toEqual({
			".": "./index.css",
			"./index.css": "./index.css",
			"./tailwind.css": "./tailwind.css",
		});
	});

	it("is a dependency named rainbowindex, with no safelist field", () => {
		const files = installedEngine({ "index.css": "" });
		expect(JSON.parse(files[MANIFEST])).not.toHaveProperty("rainbowindex");
		expect(Object.keys(files)).toEqual(
			Object.keys(dependency("rainbowindex", undefined, { files: { "index.css": "" } })),
		);
	});
});
