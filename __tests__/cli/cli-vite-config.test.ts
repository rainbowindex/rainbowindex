/**
 * `patchViteConfig`, the text transform behind `init`'s config edit, run on
 * source alone: what it registers where, what it leaves alone, and the three
 * shapes it refuses to guess about. The disk half — reading the file, writing
 * the result, the message the refusal becomes — is cli-vite-setup.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { patchViteConfig } from "../../src/cli/vite-config.js";
import { occurrences } from "../helpers/kit/text.js";

const IMPORT = 'import rainbowindex from "rainbowindex/vite";';

describe("patchViteConfig", () => {
	it("injects into a populated plugins array and adds the import after the last one", () => {
		const out = patchViteConfig(
			'import { defineConfig } from "vite";\nimport react from "@vitejs/plugin-react";\n\nexport default defineConfig({\n\tplugins: [react()],\n});\n',
		);
		expect(out).toContain("plugins: [rainbowindex(), react()]");
		expect(out).toMatch(/plugin-react";\nimport rainbowindex from "rainbowindex\/vite";/);
	});

	it("injects into an empty plugins array and imports at the top of a file with no imports", () => {
		expect(patchViteConfig("export default {\n\tplugins: [],\n};\n")).toBe(
			`${IMPORT}\n\nexport default {\n\tplugins: [rainbowindex()],\n};\n`,
		);
	});

	it("adds a plugins key to defineConfig, and to a plain default-exported object", () => {
		expect(
			patchViteConfig(
				'import { defineConfig } from "vite";\n\nexport default defineConfig({\n\tserver: { port: 3000 },\n});\n',
			),
		).toContain("defineConfig({\n\tplugins: [rainbowindex()],\n\tserver: { port: 3000 }");
		expect(patchViteConfig("export default {\n\tserver: {},\n};\n")).toContain(
			"export default {\n\tplugins: [rainbowindex()],\n\tserver: {}",
		);
	});

	it("returns a config that already registers the plugin unchanged", () => {
		const source = `${IMPORT}\n\nexport default { plugins: [rainbowindex()] };\n`;
		expect(patchViteConfig(source)).toBe(source);
	});

	it("adds the call to a config that imports the plugin and never calls it", () => {
		const out = patchViteConfig(`${IMPORT}\n\nexport default { plugins: [] };\n`);
		expect(out).toBe(`${IMPORT}\n\nexport default { plugins: [rainbowindex()] };\n`);
	});

	// Both probes read raw text, so a commented-out registration counted as one
	// and the config was left unwired.
	it("reads a call in a comment as no registration", () => {
		const out = patchViteConfig(
			`${IMPORT}\n// plugins: [rainbowindex()]\nexport default defineConfig({\n\tplugins: [react()],\n});\n`,
		);
		expect(out).toContain("plugins: [rainbowindex(), react()]");
	});

	it("reads the plugin's module named in a comment as not imported", () => {
		const out = patchViteConfig(
			`// ${IMPORT}\nimport react from "@vitejs/plugin-react";\nexport default { plugins: [react()] };\n`,
		);
		expect(out).toContain(`plugin-react";\n${IMPORT}\n`);
		expect(out).toContain("plugins: [rainbowindex(), react()]");
	});

	it("reads the module required rather than imported as there, and imports it once", () => {
		const source =
			'const rainbowindex = require("rainbowindex/vite");\nmodule.exports = { plugins: [rainbowindex()] };\n';
		expect(patchViteConfig(source)).toBe(source);
	});

	it("finds the config object in code, not in a comment above it", () => {
		// Found in the comment, the key went in after its `{` — and the newline
		// that ends a line comment left it standing in the module as code.
		const out = patchViteConfig(
			"// was: defineConfig({ server: {} })\nexport default {\n\tserver: {},\n};\n",
		);
		expect(out).toBe(
			`${IMPORT}\n\n// was: defineConfig({ server: {} })\nexport default {\n\tplugins: [rainbowindex()],\n\tserver: {},\n};\n`,
		);
	});

	it("skips brackets inside comments and strings when finding the array end", () => {
		const out = patchViteConfig(
			[
				'import { defineConfig } from "vite";',
				"",
				"export default defineConfig({",
				"\tplugins: [",
				"\t\t// ]",
				"\t\t/* ] */",
				'\t\tplugin({ label: "]", escaped: "\\\\]" }),',
				"\t\tother(`]`),",
				"\t],",
				"});",
				"",
			].join("\n"),
		);
		expect(out).toContain("plugins: [rainbowindex(), \n");
		expect(out).toContain("other(`]`)");
	});

	// A Vite config nests arrays that are also called `plugins` — Rollup's,
	// esbuild's, PostCSS's, a worker's — and a Vite plugin registered in one of
	// them never runs.
	it.each([
		["build.rollupOptions", "build: { rollupOptions: { plugins: [visualizer()] } },"],
		["optimizeDeps.esbuildOptions", "optimizeDeps: { esbuildOptions: { plugins: [] } },"],
		["css.postcss", "css: { postcss: { plugins: [autoprefixer()] } },"],
		["worker", "worker: { plugins: () => [worker()] },"],
	])("registers the plugin in the config's own array, not %s.plugins", (_label, nested) => {
		const out = patchViteConfig(
			`import { defineConfig } from "vite";\n\nexport default defineConfig({\n\t${nested}\n\tplugins: [react()],\n});\n`,
		);
		expect(out).toContain(`\t${nested}\n`);
		expect(out).toContain("plugins: [rainbowindex(), react()]");
	});

	it("adds the config's own plugins key when only a nested array has that name", () => {
		const out = patchViteConfig(
			"export default defineConfig({\n\tbuild: { rollupOptions: { plugins: [visualizer()] } },\n});\n",
		);
		expect(out).toContain("plugins: [visualizer()]");
		expect(out).toContain("defineConfig({\n\tplugins: [rainbowindex()],\n\tbuild:");
	});

	it("finds the plugins array of a config returned from a function", () => {
		const out = patchViteConfig(
			"export default defineConfig(({ mode }) => ({\n\tbuild: { rollupOptions: { plugins: [] } },\n\tplugins: [react()],\n}));\n",
		);
		expect(out).toContain("rollupOptions: { plugins: [] }");
		expect(out).toContain("plugins: [rainbowindex(), react()]");
	});

	it.each([
		[
			"a call",
			"export default defineConfig({\n\tplugins: getPlugins(),\n});\n",
			"its `plugins` isn't an array literal",
		],
		[
			"shorthand",
			"export default defineConfig({\n\tplugins,\n});\n",
			"its `plugins` isn't an array literal",
		],
		[
			"an unterminated array",
			"export default defineConfig({\n\tplugins: [react()\n",
			"couldn't find the end of the plugins array",
		],
		[
			"no config object",
			'import { defineConfig } from "vite";\n\nexport default config;\n',
			"no `defineConfig({...})` or `export default {...}` found",
		],
	])("refuses %s with a reason the caller can set in a sentence", (_label, source, reason) => {
		expect(patchViteConfig(source)).toEqual({ reason });
	});

	describe("reads the plugin's name from the import that binds it", () => {
		it("takes a config that registers the plugin under another name as registered", () => {
			const source =
				'import ri from "rainbowindex/vite";\nexport default defineConfig({ plugins: [ri()] });\n';
			expect(patchViteConfig(source)).toBe(source);
		});

		it("registers it under the name the config imported it by", () => {
			expect(
				patchViteConfig(
					'import ri from "rainbowindex/vite";\nexport default defineConfig({ plugins: [react()] });\n',
				),
			).toBe(
				'import ri from "rainbowindex/vite";\nexport default defineConfig({ plugins: [ri(), react()] });\n',
			);
		});

		it.each([
			'import { default as ri } from "rainbowindex/vite";',
			'const ri = require("rainbowindex/vite");',
			'const ri = require("rainbowindex/vite").default;',
		])("reads the name out of %s", (binding) => {
			expect(patchViteConfig(`${binding}\nexport default { plugins: [] };\n`)).toBe(
				`${binding}\nexport default { plugins: [ri()] };\n`,
			);
		});

		it("does not take a property of the same name for a call of the plugin", () => {
			expect(
				patchViteConfig(
					'import ri from "rainbowindex/vite";\nimport x from "x";\nexport default { base: x.ri(), plugins: [] };\n',
				),
			).toContain("plugins: [ri()]");
		});

		it.each([
			[
				"named in a string",
				'export default { optimizeDeps: { exclude: ["rainbowindex/vite"] } };\n',
			],
			[
				"imported for its effects",
				'import "rainbowindex/vite";\nexport default { plugins: [] };\n',
			],
			["imported as a namespace", 'import * as ri from "rainbowindex/vite";\nexport default {};\n'],
		])("refuses a config with the module %s, and no name to call", (_label, source) => {
			expect(patchViteConfig(source)).toEqual({
				reason: "it names `rainbowindex/vite` with no binding to call",
			});
		});

		it("adds the import a config that calls the plugin is missing", () => {
			expect(patchViteConfig("export default { plugins: [rainbowindex()] };\n")).toBe(
				`${IMPORT}\n\nexport default { plugins: [rainbowindex()] };\n`,
			);
		});
	});

	describe("reads the config object once", () => {
		it("does not take a call's argument for it, wherever the call is", () => {
			const out = patchViteConfig(
				"const pwa = VitePWA({ plugins: [a()] });\nexport default defineConfig({ plugins: [react(), pwa] });\n",
			);
			expect(out).toContain("VitePWA({ plugins: [a()] })");
			expect(out).toContain("defineConfig({ plugins: [rainbowindex(), react(), pwa] })");
		});

		it("reads a quoted key as the key it is, in either quote", () => {
			for (const key of ['"plugins"', "'plugins'"]) {
				const out = patchViteConfig(`export default defineConfig({ ${key}: [react()] });\n`);
				expect(out).toContain(`${key}: [rainbowindex(), react()]`);
				expect(occurrences(String(out), "plugins")).toBe(1);
			}
		});

		it.each([
			[
				"a default-exported function's return",
				"export default () => {\n\tconst x = { plugins: [] };\n\treturn { plugins: [] };\n};\n",
				"return { plugins: [rainbowindex()] }",
			],
			[
				"a function's body through defineConfig",
				"export default defineConfig(async function ({ mode }) {\n\tconst helper = () => {\n\t\treturn { plugins: [] };\n\t};\n\treturn { plugins: [] };\n});\n",
				"\treturn { plugins: [rainbowindex()] };\n});",
			],
			[
				"a typed arrow's parenthesized body",
				"export default defineConfig(({ mode }): UserConfig => ({ plugins: [] }));\n",
				"({ plugins: [rainbowindex()] })",
			],
			[
				"a name it is declared under",
				"const config: UserConfig = { plugins: [] };\nexport default config;\n",
				"const config: UserConfig = { plugins: [rainbowindex()] };",
			],
			[
				"module.exports",
				"module.exports = { plugins: [] };\n",
				"module.exports = { plugins: [rainbowindex()] };",
			],
			[
				"defineConfig, under a call it does not know",
				"export default mergeConfig(base, defineConfig({ plugins: [] }));\n",
				"defineConfig({ plugins: [rainbowindex()] })",
			],
		])("finds it in %s", (_label, source, expected) => {
			expect(patchViteConfig(source)).toContain(expected);
		});

		it("refuses a call it cannot read into, rather than a guess at an argument", () => {
			expect(patchViteConfig("export default mergeConfig(base, { plugins: [] });\n")).toEqual({
				reason: "no `defineConfig({...})` or `export default {...}` found",
			});
		});
	});
});
