// @ts-check

/**
 * How a generated module lays out what a reader may want to grep or skim: names
 * packed into string literals, and prose wrapped into comments. `biome.json`
 * excludes every file a generator writes whole, so these answer to no formatter:
 * the width is a choice, for short diffs and readable lines.
 */

/** The columns a generated line is wrapped at. */
const WIDTH = 100;

/**
 * `names` as a generated module lists them: space-separated, packed into as few
 * string literals as the width allows, so a list costs its names and little else
 * in a browser bundle, and every name is still a literal a grep finds. The reader
 * joins the strings with a space and splits them.
 *
 * @param {readonly string[]} names
 * @param {{ readonly indent?: number }} [options] The tab depth of each string.
 * @returns {string[]} Lines: each string literal, indented, with its comma.
 */
export function packNames(names, { indent = 1 } = {}) {
	const tabs = "\t".repeat(indent);
	/** @param {string} packed */
	const lineOf = (packed) => `${tabs}${JSON.stringify(packed)},`;
	/** @type {string[]} */
	const lines = [];
	let line = "";
	for (const name of names) {
		const longer = line === "" ? name : `${line} ${name}`;
		if (line !== "" && lineOf(longer).length > WIDTH) {
			lines.push(lineOf(line));
			line = name;
		} else {
			line = longer;
		}
	}
	if (line !== "") lines.push(lineOf(line));
	return lines;
}

/**
 * A generated module's list constant: its doc comment, then
 * `export const <name>: readonly string[] = [`, the names packed
 * ({@link packNames}), and `];`. Every list of names a generator writes is
 * spelled this way, so a reader of one reads them all.
 *
 * @param {{ readonly name: string; readonly doc: string | readonly string[]; readonly names: readonly string[] }} list
 *   `doc` is the comment as written: one `/** … *\/` line, or its lines.
 * @returns {string[]}
 */
export function constList({ name, doc, names }) {
	return [
		...(typeof doc === "string" ? [doc] : doc),
		`export const ${name}: readonly string[] = [`,
		...packNames(names),
		"];",
	];
}

/**
 * `text` as `//` comment lines at a tab depth, wrapped at word boundaries.
 *
 * @param {string} text
 * @param {number} indent
 * @returns {string[]}
 */
export function wrapComment(text, indent) {
	return wrapWords(text, `${"\t".repeat(indent)}// `, WIDTH);
}

/**
 * `text` as the ` * ` lines of a top-level `/**` comment, wrapped at word
 * boundaries to 80 columns, as the repository's prose comments are; each line
 * indented by `indent` after its ` * `.
 *
 * @param {string} text
 * @param {string} [indent]
 * @returns {string[]}
 */
export function wrapDocComment(text, indent = "") {
	return wrapWords(text, ` * ${indent}`, 80);
}

/**
 * @param {string} text
 * @param {string} prefix
 * @param {number} width
 * @returns {string[]}
 */
function wrapWords(text, prefix, width) {
	/** @type {string[]} */
	const lines = [];
	let line = "";
	for (const word of text.split(" ")) {
		if (line === "") line = word;
		else if (`${prefix}${line} ${word}`.length <= width) line += ` ${word}`;
		else {
			lines.push(prefix + line);
			line = word;
		}
	}
	if (line !== "") lines.push(prefix + line);
	return lines;
}
