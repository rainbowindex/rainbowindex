/**
 * rainbowindex.json, read — the one validation the CLI, the entry lookup and an
 * editor host hold the file to.
 */

import { describe, expect, it } from "vitest";
import { aliasNames, readAliasMap, readProjectConfig } from "../../src/project/config.js";
import { DiagnosticError } from "../../src/diagnostics.js";
import { throwsDiagnostic } from "../helpers/kit/diagnostics.js";
import { json } from "../helpers/fixtures/fixture-configs.js";

/** What `readProjectConfig` reads of `text`, its RI-1613 thrown, as a build stops on it. */
function parseProjectConfig(text: string, path: string) {
	const read = readProjectConfig(text, path);
	if (read.problem !== null) throw new DiagnosticError(read.problem);
	return read.config;
}

/** What the entry lookup reads of a `rainbowindex.json` holding `value`. */
const lookupReads = (value: unknown) => parseProjectConfig(json(value), "/p/rainbowindex.json");

describe("readProjectConfig", () => {
	const EVERYTHING = {
		// A `$schema` line an older file still carries is read past like any other.
		$schema: "https://rainbowindex.dev/schema/rainbowindex.v1.json",
		css: "src/app.css",
		aliases: { "@": "src", "~/": "src", shared: "../shared" },
	};

	it("reads `css` and `aliases`, and no other field, so no other field can stop a build", () => {
		expect(lookupReads(EVERYTHING)).toEqual({
			css: "src/app.css",
			aliases: { "@": "src", "~": "src", shared: "../shared" },
		});
		// Fields the file once held for the component installer: read past.
		const retired = { icons: "fontawesome", components: "../outside", skins: 42 };
		expect(lookupReads({ css: "src/app.css", ...retired })).toEqual({ css: "src/app.css" });
	});

	it("reads JSON with comments and trailing commas, as tsconfig is written", () => {
		const text =
			'{\n\t// the barrel is the entry\n\t"css": "src/index.css",\n\t/* for Vite */ "aliases": { "@": "src", },\n}\n';
		expect(parseProjectConfig(text, "/p/rainbowindex.json")).toEqual({
			css: "src/index.css",
			aliases: { "@": "src" },
		});
	});

	it("keeps the first of two keys that name one alias", () => {
		expect(lookupReads({ aliases: { "~/": "first", "~": "second" } }).aliases).toEqual({
			"~": "first",
		});
	});

	it("answers a file it cannot use with RI-1613 as a diagnostic, for a reader that does not stop", () => {
		expect(readProjectConfig("{ nope", "/p/rainbowindex.json")).toEqual({
			config: null,
			problem: expect.objectContaining({
				code: "RI-1613",
				message: "[RI-1613] /p/rainbowindex.json: isn't JSON.",
			}),
		});
		expect(readProjectConfig('{ "css": "src/app.css" }', "/p/rainbowindex.json")).toEqual({
			config: { css: "src/app.css", aliases: undefined },
			problem: null,
		});
	});

	it("stops at a file that is not JSON, or not an object", () => {
		expect(() => parseProjectConfig("{ nope", "/p/rainbowindex.json")).toThrow(
			throwsDiagnostic("RI-1613", /^\[RI-1613\] \/p\/rainbowindex\.json: isn't JSON\.$/),
		);
		expect(() => lookupReads([])).toThrow(throwsDiagnostic("RI-1613", /isn't an object/));
	});

	it.each([
		[{ css: "" }, /`css` isn't a path/],
		[{ css: "../elsewhere.css" }, /`css` leaves the project/],
		[{ css: "/abs/app.css" }, /`css` leaves the project/],
		[{ css: "C:\\abs\\app.css" }, /`css` leaves the project/],
		[{ aliases: "src" }, /`aliases` isn't an object of paths/],
		[{ aliases: ["src"] }, /`aliases` isn't an object of paths/],
		[
			{ aliases: { "@/*": "src/*" } },
			/`aliases` has a key, "@\/\*", no specifier can be written with/,
		],
		[{ aliases: { "/": "src" } }, /`aliases` has a key, "\/"/],
		[{ aliases: { "@": 1 } }, /`aliases` maps "@" to something that isn't a path/],
		[{ aliases: { "@": "/abs/src" } }, /`aliases` maps "@" to an absolute path/],
		[{ aliases: { "@": "C:\\abs\\src" } }, /`aliases` maps "@" to an absolute path/],
		[{ aliases: { "@": "C:/abs/src" } }, /`aliases` maps "@" to an absolute path/],
	])("stops at %j", (value, message) => {
		expect(() => lookupReads(value)).toThrow(message);
	});

	it("lets an alias climb out of the project, which `css` may not", () => {
		expect(lookupReads({ aliases: { "@shared": "../../packages/styles" } }).aliases).toEqual({
			"@shared": "../../packages/styles",
		});
	});
});

describe("an alias map", () => {
	const keys = (written: string) => {
		const read = readAliasMap({ [written]: "src" }, false);
		return "aliases" in read ? Object.keys(read.aliases) : null;
	};

	it("drops a trailing slash, and refuses a key no specifier can match", () => {
		expect(keys("~/")).toEqual(["~"]);
		expect(keys("@")).toEqual(["@"]);
		expect(keys("#styles")).toEqual(["#styles"]);
		expect(keys("")).toBeNull();
		expect(keys("//")).toBeNull();
		expect(keys("@/*")).toBeNull();
	});

	it("keeps the first of two keys naming one specifier", () => {
		expect(readAliasMap({ "~/": "a", "~": "b" }, false)).toEqual({ aliases: { "~": "a" } });
	});

	// The file is read on every machine that checks it out; code is run where it
	// is, and writes `path.resolve(…)`.
	it("refuses an absolute value in a file, and takes one from code", () => {
		expect(readAliasMap({ "@": "/abs/src" }, false)).toHaveProperty("problem");
		expect(readAliasMap({ "@": "/abs/src" }, true)).toEqual({ aliases: { "@": "/abs/src" } });
	});

	it("names a specifier that is the key, or the key and a slash", () => {
		expect(aliasNames("@", "@")).toBe(true);
		expect(aliasNames("@", "@/a.css")).toBe(true);
		expect(aliasNames("@", "@scope/pkg")).toBe(false);
	});
});
