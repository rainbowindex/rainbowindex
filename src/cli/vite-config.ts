/**
 * The Vite config with the Rainbow Index plugin registered: a transform of the
 * config's source text, and nothing else. `init` reads the file and writes the
 * result; this decides what the result is, and says why when it cannot.
 *
 * The config is read as code (js/scan.ts): a module named in a string is
 * imported, required or merely named, and a call in a comment registers nothing.
 * Its brackets, top-level entries and statements are the JavaScript walk's, and
 * the patterns below match its code alone (`codeOnly`), so no reader here keeps
 * a bracket count of its own.
 */

import { readImports } from "../js/imports.js";
import {
	codeOnly,
	findMatchingBracket,
	IDENTIFIER_SOURCE,
	identifierAt,
	keywordAt,
	skipTrivia,
	splitTopLevelArgs,
	walkCode,
	walkTopLevel,
} from "../js/scan.js";
import { escapeRegExp } from "../text.js";
import { insertImportStatement } from "./source-edit.js";

/** The module the plugin is imported from. */
const PLUGIN_MODULE = "rainbowindex/vite";

/** The statement that binds the plugin in a config with no binding of its own. */
const PLUGIN_IMPORT = `import rainbowindex from "${PLUGIN_MODULE}";`;

/** The config `init` writes for a project with none. */
export const VITE_CONFIG_SOURCE = `import { defineConfig } from "vite";
${PLUGIN_IMPORT}

export default defineConfig({
	plugins: [rainbowindex()],
});
`;

/** What a config `init` could not patch needs by hand. */
export const VITE_CONFIG_MANUAL_SNIPPET = `\n${VITE_CONFIG_SOURCE.replaceAll("\t", "  ").replace(/^(?=.)/gm, "  ")}`;

/** Why a config could not be patched: one clause, for the caller to set in a sentence. */
export interface ViteConfigRefusal {
	readonly reason: string;
}

/** Not inside a longer name, and not a property: what a word in code has to be to be that word. */
const WORD_START = "(?<![\\p{ID_Continue}$.])";

/** The default binding an import clause opens with: `vite` in `import vite, { x } from …`. */
const DEFAULT_BINDING = new RegExp(`^(${IDENTIFIER_SOURCE})`, "u");
/** A default import renamed in a list: `{ default as vite }`. */
const RENAMED_DEFAULT = new RegExp(`\\bdefault\\s+as\\s+(${IDENTIFIER_SOURCE})`, "u");
/** A `const x = require(` that ends just before a string literal. */
const REQUIRED_BINDING = new RegExp(
	`\\b(?:const|let|var)\\s+(${IDENTIFIER_SOURCE})\\s*=\\s*require\\(\\s*$`,
	"u",
);
/** What the module exports as its config: `export default`, or `module.exports =`. */
const EXPORTED_CONFIG = new RegExp(
	`${WORD_START}(?:export\\s+default\\s+|module\\.exports\\s*=\\s*)`,
	"u",
);
/** A call of `defineConfig`. */
const DEFINE_CONFIG_CALL = new RegExp(`${WORD_START}defineConfig\\s*\\(`, "u");

/**
 * `source` with the plugin imported and registered in the config's own `plugins`
 * array, or as it is when it already is. A config this cannot read its way into
 * gets a {@link ViteConfigRefusal} rather than a guess: a `plugins` that is not an
 * array literal, an array with no end, no config object at all, or the module
 * named with no binding to call.
 */
export function patchViteConfig(source: string): string | ViteConfigRefusal {
	const sourceCode = codeOnly(source);
	const literals = moduleLiterals(source);
	const binding = pluginBinding(source, sourceCode, literals);
	if (binding === null && literals.length > 0) {
		return { reason: `it names \`${PLUGIN_MODULE}\` with no binding to call` };
	}
	const name = binding ?? "rainbowindex";
	const next = binding === null ? insertImportStatement(source, PLUGIN_IMPORT) : source;
	const code = next === source ? sourceCode : codeOnly(next);

	if (new RegExp(`${WORD_START}${escapeRegExp(name)}\\s*\\(`, "u").test(code)) return next;

	const config = configObject(code);
	if (config === -1) {
		return { reason: "no `defineConfig({...})` or `export default {...}` found" };
	}
	const plugins = ownPlugins(next, config);
	if (plugins === -1) {
		return `${next.slice(0, config + 1)}\n\tplugins: [${name}()],${next.slice(config + 1)}`;
	}
	if (code[plugins] !== "[") return { reason: "its `plugins` isn't an array literal" };
	const arrayEnd = findMatchingBracket(code, plugins);
	if (arrayEnd === -1) return { reason: "couldn't find the end of the plugins array" };
	const empty = code.slice(plugins + 1, arrayEnd).trim().length === 0;
	return `${next.slice(0, plugins + 1)}${name}()${empty ? "" : ", "}${next.slice(plugins + 1)}`;
}

/** Where each string in the code of `source` that is exactly the plugin's module opens. */
function moduleLiterals(source: string): number[] {
	const literals: number[] = [];
	walkCode(source, {
		quoted(open, close) {
			if (source.slice(open + 1, close) === PLUGIN_MODULE) literals.push(open);
		},
	});
	return literals;
}

/**
 * The name the config binds the plugin to: from the clause of its `import`, or a
 * `const x = require(…)` — read in `code`, the source's code alone. `null` when
 * neither gives one a call could use: a namespace, a bare import, or no import
 * at all.
 */
function pluginBinding(source: string, code: string, literals: readonly number[]): string | null {
	const statement = readImports(source).find(({ specifier }) => specifier === PLUGIN_MODULE);
	if (statement !== undefined) {
		const { clause } = statement;
		const name = DEFAULT_BINDING.exec(clause) ?? RENAMED_DEFAULT.exec(clause);
		return name?.[1] ?? null;
	}
	for (const open of literals) {
		const name = REQUIRED_BINDING.exec(code.slice(0, open))?.[1];
		if (name !== undefined) return name;
	}
	return null;
}

/**
 * Where the config object opens, or -1: what the module exports, read through a
 * name, a function and `defineConfig`, or else the first `defineConfig(` for one
 * wrapped in a call this does not know.
 */
function configObject(code: string): number {
	const exported = EXPORTED_CONFIG.exec(code);
	const read = exported === null ? -1 : objectOf(code, exported.index + exported[0].length);
	if (read !== -1) return read;
	const call = DEFINE_CONFIG_CALL.exec(code);
	return call === null ? -1 : objectOf(code, call.index + call[0].length);
}

/** Past how many names `const a = b` is followed. */
const MAX_NAME_HOPS = 4;

/**
 * Where the object the expression at `at` comes to opens, or -1 when it comes
 * to none this reads. The shapes it reads through, each to what it gives:
 *
 * | Written                          | Read as                                                  |
 * | -------------------------------- | -------------------------------------------------------- |
 * | `{ … }`                          | the object                                               |
 * | `( … )`                          | what the parentheses hold                                |
 * | `(…) => …`, `(…): T => …`        | what the arrow returns ({@link arrowResult})             |
 * | `async …`                        | what follows the keyword                                 |
 * | `function (…) { … }`             | what its body returns ({@link returnedObject})           |
 * | `name => …`                      | what the arrow returns                                   |
 * | `defineConfig(…)`                | its argument                                             |
 * | `name`                           | its `const`/`let`/`var` value, {@link MAX_NAME_HOPS} names deep |
 *
 * Any other call, and anything else, comes to no object.
 */
function objectOf(code: string, at: number, hops = 0): number {
	const start = skipTrivia(code, at);
	if (code[start] === "{") return start;
	if (code[start] === "(") {
		const close = findMatchingBracket(code, start);
		if (close === -1) return -1;
		const after = skipTrivia(code, close + 1);
		const typed = code[after] === ":";
		if (typed || code.startsWith("=>", after)) {
			const arrow = typed ? code.indexOf("=>", after) : after;
			return arrow === -1 ? -1 : arrowResult(code, arrow, hops);
		}
		return objectOf(code, start + 1, hops);
	}
	const name = identifierAt(code, start);
	if (name === null) return -1;
	const end = start + name.length;
	if (name === "async") return objectOf(code, end, hops);
	if (name === "function") {
		const params = code.indexOf("(", end);
		const close = params === -1 ? -1 : findMatchingBracket(code, params);
		const body = close === -1 ? -1 : code.indexOf("{", close);
		return body === -1 ? -1 : returnedObject(code, body, hops);
	}
	const after = skipTrivia(code, end);
	if (code.startsWith("=>", after)) return arrowResult(code, after, hops);
	if (code[after] === "(") return name === "defineConfig" ? objectOf(code, after + 1, hops) : -1;
	if (hops === MAX_NAME_HOPS) return -1;
	const declared = new RegExp(
		`${WORD_START}(?:const|let|var)\\s+${escapeRegExp(name)}(?![\\p{ID_Continue}$])[^=;]*=(?![=>])`,
		"u",
	).exec(code);
	return declared === null ? -1 : objectOf(code, declared.index + declared[0].length, hops + 1);
}

/** What the arrow at `arrow` returns: its parenthesized or bare object, or its block's `return`. */
function arrowResult(code: string, arrow: number, hops: number): number {
	const body = skipTrivia(code, arrow + "=>".length);
	return code[body] === "{" ? returnedObject(code, body, hops) : objectOf(code, body, hops);
}

/**
 * The object the function body opening at `open` returns from its own level: a
 * `return` inside a nested function or block is not the config's. The last one is
 * the one every path that returns early falls through to.
 */
function returnedObject(code: string, open: number, hops: number): number {
	const close = findMatchingBracket(code, open);
	let found = -1;
	walkTopLevel(code, open + 1, close === -1 ? code.length : close, (start, end) => {
		for (
			let i = code.indexOf("return", start);
			i !== -1 && i < end;
			i = code.indexOf("return", i + 1)
		) {
			if (keywordAt(code, i, "return")) found = objectOf(code, i + "return".length, hops);
		}
	});
	return found;
}

/**
 * Where the value of the `plugins` key of the object opening at `open` starts, or
 * -1 when it has none: its own key only, quoted or not, read entry by entry
 * (`splitTopLevelArgs`). A Vite config nests options also called `plugins` —
 * under `build.rollupOptions`, `optimizeDeps.esbuildOptions`, `css.postcss`,
 * `worker` — and a Vite plugin registered in one of them never runs. Shorthand
 * and a method leave the index on something other than `[`, which the caller
 * refuses to guess about.
 */
function ownPlugins(source: string, open: number): number {
	const key = /plugins(?![\p{ID_Continue}$])|"plugins"|'plugins'/uy;
	const close = findMatchingBracket(source, open);
	for (const entry of splitTopLevelArgs(source, open + 1, close === -1 ? source.length : close)) {
		// A comment before the key is the entry's own, or the last one's.
		key.lastIndex = skipTrivia(source, entry.start);
		if (!key.test(source)) continue;
		const after = skipTrivia(source, key.lastIndex);
		return source[after] === ":" ? skipTrivia(source, after + 1) : after;
	}
	return -1;
}
