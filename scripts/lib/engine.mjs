// @ts-check

/**
 * The engine's sources, for a generator that derives what it writes from them.
 *
 * The claim tables, the root names and the Tailwind preset read `src/`, not
 * `dist/`, so a generated file never waits on a build. Node runs the `.ts` files
 * through type stripping, which is why those generators need Node >= 22.18; the
 * sources import each other by the `.js` specifiers TypeScript writes, so this
 * module installs a resolve hook that loads the file each one names
 * (`sourceOfSpecifier`): the `.ts` beside it.
 *
 * It is preloaded, before the script's module graph is linked:
 *
 *   node --import ./scripts/lib/engine.mjs scripts/generate-claims.mjs
 *
 * which is how `scripts/generators.mjs` runs every generator. A script that reads the engine then imports
 * its modules statically, `import { prefixKey } from "../src/merge/claim-codec.js"`,
 * as any module imports another: the hook is in place before those specifiers
 * are resolved. Run without the flag, such a script fails at link time on the
 * first `.js` it cannot find.
 *
 * A script that reads the engine only on one path can still import this module
 * there instead (`scripts/public-api.mjs` does); the hook then covers the
 * imports that follow. Either way it is
 * installed once per process, because a module is evaluated once.
 *
 * Off where it can do nothing: under vitest, where vite resolves those
 * specifiers itself and a Node hook would never see them, and on a Node without
 * `module.registerHooks` (20.19), where nothing could load a `.ts` file anyway.
 * So preloading it is harmless everywhere; a generator that reads no engine
 * source runs the same with it or without. CI runs every generator under vitest
 * (`__tests__/core/generated.test.ts`) on each Node it tests, where vite resolves the
 * sources and this hook stays off — which is also why `generated.mjs` stays
 * free of it.
 */

import * as nodeModule from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { sourceOfSpecifier } from "./repo.mjs";

if (!process.env.VITEST && typeof nodeModule.registerHooks === "function") {
	nodeModule.registerHooks({
		resolve(specifier, context, next) {
			const parent = context.parentURL;
			if (parent?.startsWith("file:")) {
				const from = fileURLToPath(parent);
				const source = sourceOfSpecifier(from, specifier);
				// Only a specifier that names another file than its own path is
				// redirected: the rest resolve as Node resolves them.
				if (source !== null && source !== resolve(dirname(from), specifier)) {
					return next(pathToFileURL(source).href, context);
				}
			}
			return next(specifier, context);
		},
	});
}
