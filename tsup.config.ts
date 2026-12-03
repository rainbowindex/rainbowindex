import { defineConfig } from "tsup";
import { cpSync, readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync("package.json", "utf-8"));
const external = [
	...Object.keys(pkg.dependencies || {}),
	...Object.keys(pkg.peerDependencies || {}),
];

export default defineConfig([
	{
		// One file per built entry: `src/entries/<name>.ts` → `dist/<name>.mjs`.
		// `scripts/public-api.mjs` reads the surface through the same pairing.
		entry: ["src/entries/*.ts"],
		format: ["esm"],
		outExtension: () => ({ js: ".mjs", dts: ".d.ts" }),
		dts: {
			compilerOptions: {
				// tsup injects a default `baseUrl` into its DTS build, which TS 6 rejects (TS5101).
				ignoreDeprecations: "6.0",
			},
		},
		splitting: true,
		outDir: "dist",
		clean: true,
		external,
		target: "node20",
		define: {
			__RI_VERSION__: JSON.stringify(pkg.version),
		},
		onSuccess: async () => {
			// The shipped stylesheets — the base, the optional Tailwind-default
			// preset and the semantic themes — are plain CSS, copied rather than
			// bundled. `src/styles/` mirrors `dist/`, so adding a theme is a single
			// new file; `__tests__/artifacts/package.test.ts` checks they all shipped.
			cpSync("src/styles", "dist", { recursive: true });
		},
	},
]);
