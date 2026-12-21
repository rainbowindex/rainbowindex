/**
 * A module loaded afresh, for a test of state a module reads as it loads.
 *
 * The development console's throttle, `NODE_ENV` read at import time, a
 * registry filled on first use: a test of any of these needs a virgin module
 * graph, which is the only state a real client bundle is ever in. The suites
 * that needed one each wrote their own "stub the environment, reset the
 * modules, import" — five shapes of it — and one undid its stub in the test
 * body, where a failed assertion leaves it stubbed for the next test.
 */

import { onTestFinished, vi } from "vitest";

/** What a fresh load sets first. */
export interface FreshImportOptions {
	/** Environment variables to stub before the module loads, `NODE_ENV` above all. */
	readonly env?: Readonly<Record<string, string | undefined>>;
}

/**
 * `load()`'s module, from a module graph reset just before it, with `env`
 * stubbed for the load. Call it in a test: when the test finishes, pass or
 * fail, the stubs are undone and the graph is reset again, so the next test
 * neither reads the environment nor gets the module this one loaded.
 *
 * `load` is the caller's own `import()`, so the specifier resolves from the
 * suite and the module keeps its type:
 *
 *     const { ri } = await freshImport(() => import("../../../src/merge/index.js"), {
 *     	env: { NODE_ENV: "development" },
 *     });
 */
export async function freshImport<M>(
	load: () => Promise<M>,
	{ env = {} }: FreshImportOptions = {},
): Promise<M> {
	onTestFinished(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});
	for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
	vi.resetModules();
	return load();
}
