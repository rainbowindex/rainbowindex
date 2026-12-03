// @ts-check

/**
 * Tailwind CSS v4's own `theme.css`: where it is installed, and what it says.
 *
 * It is read by the Tailwind migrator's reader (`readTailwindTheme`,
 * src/migrate/theme.ts), the one reading of a Tailwind theme, so the preset and
 * a migrated project agree on what every declaration says. What this module
 * adds is the preset's policy over it (where Tailwind is installed is
 * `./tailwind-install.mjs`'s, which loads no engine source): the live tokens and the deprecated ones
 * are the two `@theme` rules upstream writes, and a lookup that finds nothing
 * throws rather than lose a scale.
 */

// The engine's source, which a script that imports this reads with
// `./engine.mjs` preloaded.
import { readTailwindTheme } from "../../src/migrate/theme.js";

/**
 * The preludes of upstream's two `@theme` rules. The live tokens are in the
 * first; the second is `reference`, so Tailwind emits none of it — its
 * deprecated aliases, which hold the bare DEFAULT forms (`--shadow`, `--blur`,
 * `--radius`, `--drop-shadow`) and `--shadow-inner`.
 */
const LIVE_THEME = "default";
const DEPRECATED_THEME = "default inline reference";

/**
 * One upstream `@theme` rule, held to what the preset reads: `--name: value`
 * tokens and the `@keyframes` nested among them. Anything else throws, because
 * a statement the preset does not read is one it would silently drop.
 *
 * @param {string} prelude
 * @param {import("../../src/migrate/theme.js").TailwindThemeRule | undefined} rule
 */
function tokensOf(prelude, rule) {
	if (rule === undefined) throw new Error(`upstream theme.css has no \`@theme ${prelude}\``);
	const [carried] = rule.carried;
	if (carried !== undefined) {
		throw new Error(
			`upstream theme.css has \`${carried}\` inside \`@theme ${prelude}\`, which this script does not read. ` +
				"Read the upstream file and teach the reader.",
		);
	}
	for (const name of rule.declarations.keys()) {
		if (!name.startsWith("--")) {
			throw new Error(
				`upstream theme.css has a \`@theme\` declaration that is not a token: ${name}`,
			);
		}
	}
	return rule;
}

/**
 * Upstream's theme.css, read: its live tokens, its deprecated ones, its
 * keyframes, and the lookups a translation goes through, each of which throws
 * rather than read nothing — a renamed or reworked upstream fails loudly
 * instead of losing a scale.
 *
 * @param {string} source
 */
export function readPresetTheme(source) {
	const themes = readTailwindTheme(source);
	if (themes.size !== 2 || !themes.has(LIVE_THEME) || !themes.has(DEPRECATED_THEME)) {
		// The split this script relies on: read everything as live, and the
		// deprecated aliases (`--shadow-inner`, the bare `--shadow`/`--blur`/
		// `--radius`) would be promoted into the emitted blocks. Fail rather than
		// emit a preset that is quietly wrong.
		throw new Error(
			`upstream theme.css has @theme rules [${[...themes.keys()].join("; ")}], not ` +
				`\`@theme ${LIVE_THEME}\` and \`@theme ${DEPRECATED_THEME}\` — the split this ` +
				"script relies on is gone. Read the upstream file and update the reader.",
		);
	}
	const main = tokensOf(LIVE_THEME, themes.get(LIVE_THEME));
	const aliases = tokensOf(DEPRECATED_THEME, themes.get(DEPRECATED_THEME)).declarations;

	/**
	 * Entries under `--<prefix>-…`, in upstream order, as [suffix, value].
	 *
	 * Throws on an empty result. A renamed upstream namespace would otherwise
	 * delete a whole scale from the preset and still exit 0 — the failure mode
	 * this script exists to prevent.
	 *
	 * @param {string} prefix
	 * @returns {[string, string][]}
	 */
	function namespace(prefix) {
		/** @type {[string, string][]} */
		const out = [];
		for (const [name, value] of main.declarations) {
			if (name.startsWith(`--${prefix}-`)) out.push([name.slice(prefix.length + 3), value]);
		}
		if (out.length === 0) {
			throw new Error(
				`upstream theme.css has no \`--${prefix}-*\` declarations. Tailwind renamed ` +
					"or removed the namespace; update this script rather than shipping a " +
					"preset that is missing the scale.",
			);
		}
		return out;
	}

	/**
	 * A deprecated alias the emitter depends on — the bare `DEFAULT` forms.
	 *
	 * @param {string} name
	 * @returns {string}
	 */
	function deprecatedValue(name) {
		const value = aliases.get(name);
		if (value === undefined) {
			throw new Error(
				`upstream theme.css no longer defines \`${name}\` in its deprecated block. ` +
					"That value is a bare DEFAULT the preset needs; find its new home.",
			);
		}
		return value;
	}

	/**
	 * The body of `@keyframes <name>`, as written.
	 *
	 * @param {string} name
	 * @returns {string}
	 */
	function keyframes(name) {
		const body = main.keyframes.get(name);
		if (body === undefined) throw new Error(`@animate ${name}: no @keyframes found upstream`);
		return body;
	}

	return { live: main.declarations, namespace, deprecatedValue, keyframes };
}

/** @typedef {ReturnType<typeof readPresetTheme>} TailwindTheme */
