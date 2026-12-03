// @ts-check

/**
 * What a module exports, read with the compiler's own parser
 * (`./ts-module.mjs`). The public API record (`scripts/public-api.mjs`) and the
 * policy tests ask it of the engine: each reader here is a
 * selection over one classifier, `exportBindings` (`./ts-module.mjs`, which the
 * reader of imports shares), so what `default`, `export *` and an unknown form
 * mean is decided there. A selection keeps the name a consumer imports,
 * `exported`.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { exportBindings, parseModule } from "./ts-module.mjs";

/**
 * What a module exports, values apart from types.
 *
 * @typedef {{ values: string[]; types: string[] }} Exports
 */

/** @typedef {import("./ts-module.mjs").ExportForm} ExportForm */
/** @typedef {import("./ts-module.mjs").ExportBinding} ExportBinding */

/**
 * @param {string} text
 * @param {string} source The module's path; its extension picks TS or TSX.
 * @returns {ExportBinding[]}
 */
const recordsOf = (text, source) => parseModule(text, source).statements.flatMap(exportBindings);

/**
 * The names `records` publish in any of `forms`, each once, in source order.
 *
 * @param {readonly ExportBinding[]} records
 * @param {readonly ExportForm[]} forms
 * @returns {Exports}
 */
function select(records, forms) {
	/** @type {Set<string>} */
	const values = new Set();
	/** @type {Set<string>} */
	const types = new Set();
	for (const { form, exported, typeOnly } of records) {
		if (forms.includes(form)) (typeOnly ? types : values).add(exported);
	}
	return { values: [...values], types: [...types] };
}

/**
 * The names a module publishes of its own, values apart from types: its
 * exported declarations, its `export { … }` lists with no `from` (an imported
 * binding passed on included), and `default`. What it re-exports `from`
 * another module is that module's, and left to it.
 *
 * @param {string} text
 * @param {string} [source] The module's path; its extension picks TS or TSX.
 * @returns {Exports}
 */
export function localExports(text, source = "module.ts") {
	return select(recordsOf(text, source), ["declared", "list", "default"]);
}

/**
 * The source file a relative specifier of `from` names: the file itself, or
 * for a `.js` specifier the `.ts` or `.tsx` TypeScript writes it from. One that
 * names no file throws, rather than leaving its names out.
 *
 * @param {string} specifier
 * @param {string} from The importing module's path.
 * @returns {string}
 */
function sourceOf(specifier, from) {
	const path = resolve(dirname(from), specifier);
	const candidates = path.endsWith(".js")
		? [`${path.slice(0, -".js".length)}.ts`, `${path.slice(0, -".js".length)}.tsx`]
		: [path];
	const found = candidates.find((candidate) => existsSync(candidate));
	if (found === undefined) throw new Error(`${from}: \`${specifier}\` names no module`);
	return found;
}

/**
 * A module read for what it publishes to a consumer: its records, and the
 * absolute paths of its `export *` statements. A form this does not read throws,
 * rather than leaving its names out of the public API.
 *
 * @param {string} source The module's path.
 * @returns {{ records: ExportBinding[]; stars: string[] }}
 */
function readPublished(source) {
	const records = recordsOf(readFileSync(source, "utf8"), source);
	for (const { form, exported } of records) {
		if (form === "unread") {
			throw new Error(`${source}: \`${exported}\` is an export this does not read`);
		}
	}
	const stars = records
		.filter(({ form }) => form === "star")
		.map(({ specifier = "" }) => sourceOf(specifier, source));
	return { records, stars };
}

/** What a module publishes by itself. @type {readonly ExportForm[]} */
const OWN = ["declared", "list", "from", "default"];

/**
 * The names a module exports, values apart from types, as `{ values, types }`.
 * `export *` is followed, so a module that fans out still reports what it
 * publishes, and carries no `default` across, as ES has it: a module's `default`
 * is its own.
 *
 * @param {string} file A path to a TypeScript module, such as an entry's `index.ts`.
 * @returns {Exports}
 */
export function entryExports(file) {
	/** @type {Set<string>} */
	const values = new Set();
	/** @type {Set<string>} */
	const types = new Set();
	/** @type {Set<string>} */
	const seen = new Set();
	/** @param {string} source */
	const read = (source) => {
		if (seen.has(source)) return;
		seen.add(source);
		const { records, stars } = readPublished(source);
		const published = select(records, OWN);
		for (const name of published.values) {
			if (source === file || name !== "default") values.add(name);
		}
		for (const name of published.types) types.add(name);
		for (const star of stars) read(star);
	};
	read(file);
	return { values: [...values], types: [...types] };
}
