// @ts-check

/**
 * The theme snapshots a client bundle publishes, read back as the data each
 * embeds.
 *
 * A snapshot reaches a bundle as the object literal its module hands
 * `hydrateSnapshot`, and a minifier rewrites that literal as JavaScript:
 * unquoted keys, requoted or template strings, a long string array as one
 * `split`. So it is not JSON, and it is found as JavaScript: an object literal
 * that opens with one of a snapshot's keys, whichever the serializer writes
 * first, and that carries a numeric `format` and a `customStaticProps`. The
 * literal is then evaluated, which is safe because it is plain data, with
 * nothing in scope to call. A literal that is not, one that names a variable,
 * throws.
 */

import { runInNewContext } from "node:vm";

/**
 * Every key a snapshot has. A key `SerializedSnapshot` gains and this lacks is a
 * type error, so a snapshot is found whichever key it opens with.
 *
 * @type {Readonly<Record<keyof import("rainbowindex").SerializedSnapshot, true>>}
 */
const SNAPSHOT_KEYS = Object.freeze({
	format: true,
	customStaticProps: true,
	customFunctionalProps: true,
	textSizes: true,
	fontFamilies: true,
	colorNames: true,
	movingVariants: true,
});

/**
 * `name` as a key in a literal, after the `{` or `,` before it: unquoted, or
 * quoted by any of the three quotes a minifier may choose.
 *
 * @param {string} name A pattern.
 */
const keyed = (name) => `\\s*(["'\`]?)(?:${name})\\1\\s*:`;

/** An object literal that opens with one of a snapshot's keys. */
const SNAPSHOT_START = new RegExp(`\\{${keyed(Object.keys(SNAPSHOT_KEYS).join("|"))}`, "g");

/** The two keys that tell a snapshot from other data: a numeric format, and its claims. */
const SNAPSHOT_FORMAT = new RegExp(`[{,]${keyed("format")}\\s*\\d+\\s*[,}]`);
const SNAPSHOT_CLAIMS = new RegExp(`[{,]${keyed("customStaticProps")}`);

/**
 * The index of the brace that closes the object literal whose opening brace is
 * at `start`, or -1. Strings are read as strings, which is all a data literal
 * holds besides its punctuation: a brace inside one closes nothing.
 *
 * @param {string} text
 * @param {number} start
 */
function objectLiteralEnd(text, start) {
	let depth = 0;
	for (let i = start; i < text.length; i++) {
		const char = text[i];
		if (char === '"' || char === "'" || char === "`") {
			for (i++; i < text.length && text[i] !== char; i++) if (text[i] === "\\") i++;
		} else if (char === "{") depth++;
		else if (char === "}" && --depth === 0) return i;
	}
	return -1;
}

/**
 * Every theme snapshot `js` publishes, as the data it embeds, in the order they
 * appear.
 *
 * @param {string} js A client file's JavaScript.
 * @returns {unknown[]}
 */
export function publishedSnapshots(js) {
	return [...js.matchAll(SNAPSHOT_START)].flatMap((match) => {
		const end = objectLiteralEnd(js, match.index);
		if (end === -1) return [];
		const literal = js.slice(match.index, end + 1);
		if (!SNAPSHOT_FORMAT.test(literal) || !SNAPSHOT_CLAIMS.test(literal)) return [];
		return [runInNewContext(`(${literal})`, {}, { timeout: 1000 })];
	});
}
