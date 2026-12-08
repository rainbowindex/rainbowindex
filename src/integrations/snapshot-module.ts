/**
 * The theme snapshot a client bundle reads, and the pieces every bundler
 * integration needs to deliver it.
 *
 * `ri()` decides whether `text-lg` is a size or a color by asking the published
 * snapshot what properties the class sets. A compile publishes one; a browser
 * bundle never runs a compile, so without help every project-defined size,
 * weight, font slot and color name is unknown and `ri("text-lg text-white")`
 * reads `text-lg` as a color and drops it.
 *
 * Whatever publishes a snapshot publishes the theme of the project's entry as
 * `clientTheme` (compile/client-theme.ts) reads it — two answers to "what is
 * the theme" is how two integrations come to publish different themes for the
 * same stylesheet, and that bug is invisible until a class silently vanishes.
 * This module holds what the bundler integrations share besides: the module's
 * ids and how one resolves, its body, and which modules import it.
 *
 * Both integrations run this after every framework compiler (`enforce: "post"`):
 * at the other end of the pipeline a `.svelte`, `.vue` or `.astro` component is
 * still markup, and a prepended `import` line lands in the template, where
 * Svelte renders it as text and publishes nothing.
 */

import type { ClientTheme } from "../compile/client-theme.js";
import { snapshotFromTheme } from "../compile/snapshot.js";

/** The ids one bundler's snapshot module goes by: the one a module imports, and the one it resolves to. */
export interface SnapshotIds {
	readonly id: string;
	readonly resolvedId: string;
}

/** A resolved virtual id leads with NUL: Rollup's convention, which Vite and esbuild keep and unplugin encodes for the rest. */
function snapshotIds(id: string): SnapshotIds {
	return Object.freeze({ id, resolvedId: `\0${id}` });
}

/** The snapshot module's ids under each integration. */
export const SNAPSHOT_IDS = Object.freeze({
	/**
	 * Under Vite. `virtual:` is Vite's convention and it is load-bearing there:
	 * without a recognisable non-file prefix the dependency scanner can mistake
	 * a bare id for a package to pre-bundle.
	 */
	vite: snapshotIds("virtual:rainbowindex/snapshot"),
	/**
	 * Under every other bundler, spelled without a scheme. Webpack and Rspack
	 * parse `foo:` as a URI scheme and reject the request with
	 * `UnhandledSchemeError` before any plugin's resolve hook runs, so the Vite
	 * id cannot be reused there. Nothing else distinguishes them: both resolve
	 * to a module built by {@link snapshotModule} from the same theme.
	 */
	unplugin: snapshotIds("virtual-rainbowindex-snapshot"),
});

/**
 * An import of an entry that merges through the module-level `ri()`: the package
 * itself, and its `/recipe`, whose `recipe()` calls that same `ri()` unless it is
 * handed a merge of its own. A module that names one in a string it never imports
 * by gets an import it does not need, which does nothing.
 */
const ESM_IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*)["']rainbowindex(?:\/recipe)?["']/;

/** The same, in a module compiled to CommonJS, where an `import` statement would make Webpack read it as ESM and take `exports` from it. */
const REQUIRE_RE = /\brequire\s*\(\s*["']rainbowindex(?:\/recipe)?["']/;

/** The file a module id names: an id keeps its query (`?raw`, `?url`) under Vite and Webpack alike. */
export function moduleFile(id: string): string {
	return id.split("?")[0];
}

/**
 * The snapshot of `theme` as the module embeds it, serialized: the one text
 * two reads of the theme can be compared by, since the module's body is a
 * function of nothing else.
 */
export function serializedSnapshot(theme: ClientTheme): string {
	return JSON.stringify(snapshotFromTheme(theme.analysis.theme));
}

/** What the snapshot module's `load` answers: its body, and the snapshot it embeds, serialized. */
export interface SnapshotLoad {
	readonly code: string;
	readonly snapshot: string;
}

/** The snapshot module under one bundler: its id resolved, which modules import it, and its body. */
export interface SnapshotModule {
	/** The module's resolved id for its own id, as a `resolveId` hook answers; null for any other. */
	resolveId(id: string): string | null;
	/**
	 * `code` with the module imported ahead of it, when `code` reaches `ri()`;
	 * null when it does not, or is the snapshot module itself.
	 *
	 * No newline after the injected import: every line of the original keeps its
	 * number, so a stack trace and a breakpoint still point where the author
	 * looks. Only line 1's columns shift, which is why the empty map is still
	 * declared. Imports evaluate in order, so the snapshot is published before the
	 * module's body runs and no `ri()` call can see an empty one.
	 */
	inject(code: string, id: string): { code: string; map: { mappings: "" } } | null;
	/**
	 * The module for `theme`, with every file the theme rests on declared to the
	 * bundler through `context.addWatchFile` — the entry, each stylesheet its
	 * `@import`s reached, each config file an alias was read from. Nothing in the
	 * JavaScript graph imports those files, and Webpack and Rspack watch only what a
	 * plugin declares; Vite records them as the module's own dependencies, so a
	 * change to one invalidates the module it published.
	 *
	 * `hot` adds Vite's HMR accept call; a bundler without `import.meta.hot` must
	 * not receive it, because `import.meta` is a syntax error in a CommonJS output
	 * and Webpack's parser reads the property access before any guard can run.
	 */
	load(
		theme: ClientTheme,
		context: { addWatchFile(file: string): void },
		options?: { hot?: boolean },
	): SnapshotLoad;
}

/** The snapshot module under the bundler `ids` name it for. */
export function snapshotModule(ids: SnapshotIds): SnapshotModule {
	return {
		resolveId: (id) => (id === ids.id ? ids.resolvedId : null),
		inject(code, id) {
			if (id === ids.resolvedId) return null;
			const esm = ESM_IMPORT_RE.test(code);
			if (!esm && !REQUIRE_RE.test(code)) return null;
			const imported = JSON.stringify(ids.id);
			const line = esm ? `import ${imported};` : `require(${imported});`;
			return { code: `${line}${code}`, map: { mappings: "" } };
		},
		load(theme, context, options = {}) {
			for (const file of theme.files) context.addWatchFile(file);
			const snapshot = serializedSnapshot(theme);
			const code =
				`import { hydrateSnapshot, publishSnapshot } from "rainbowindex";\n` +
				`publishSnapshot(hydrateSnapshot(${snapshot}));\n` +
				(options.hot ? `if (import.meta.hot) import.meta.hot.accept();\n` : "");
			return { code, snapshot };
		},
	};
}
