import { configDefaults, defineConfig } from "vitest/config";

/**
 * The formatter round-trip suite spawns Prettier, Oxfmt and Biome over every
 * directive spelling; it runs in `pnpm check` and CI, not in `pnpm test`.
 */
const COMPAT = "__tests__/directives/syntax-compat.test.ts";

export default defineConfig({
	test: {
		projects: [
			{
				extends: true,
				test: {
					name: "unit",
					include: ["__tests__/**/*.test.ts"],
					exclude: [...configDefaults.exclude, "__tests__/artifacts/**", COMPAT],
				},
			},
			{ extends: true, test: { name: "compat", include: [COMPAT] } },
			{ extends: true, test: { name: "artifacts", include: ["__tests__/artifacts/**/*.test.ts"] } },
		],
		testTimeout: 30_000,
		// Every spy, stubbed environment variable and stubbed global is undone,
		// and every mock's record of calls emptied, before the next test, so no
		// test passes on what another left behind.
		restoreMocks: true,
		clearMocks: true,
		unstubEnvs: true,
		unstubGlobals: true,
		coverage: {
			provider: "v8",
			reporter: ["text", "html", "json-summary"],
			exclude: ["dist/**", "__tests__/**"],
		},
	},
});
