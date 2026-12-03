// @ts-check

/**
 * Where this workspace installs Tailwind CSS v4, and its `theme.css`, read
 * offline. Side-effect free: no engine source, no resolve hook, so a test and a
 * script alike may import it (scripts/lib/tailwind-theme.mjs, which reads the
 * engine's migrator, is the one that needs `./engine.mjs` preloaded).
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { ROOT } from "./repo.mjs";

/**
 * The `theme.css` of the `tailwindcss` this workspace installs, and its
 * version, read offline. The bench depends on Tailwind, so it is resolved from
 * there: one install, one version, and nothing fetched. Throws when the bench
 * has no Tailwind installed.
 *
 * @returns {{ source: string; version: string }}
 */
export function installedTailwindTheme() {
	const dir = dirname(
		createRequire(join(ROOT, "bench/package.json")).resolve("tailwindcss/package.json"),
	);
	return {
		source: readFileSync(join(dir, "theme.css"), "utf8"),
		version: JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version,
	};
}
