// @ts-check

/**
 * How the bench writes what it writes: a number for a reader (a duration, a
 * size, a count, a share), in the results table and on the console alike, and
 * a document as JSON on disk.
 */

/**
 * A duration, in milliseconds.
 *
 * @param {number} value
 */
export function ms(value) {
	if (value >= 1000) return `${(value / 1000).toFixed(2)} s`;
	if (value >= 10) return `${value.toFixed(0)} ms`;
	return `${value.toFixed(2)} ms`;
}

/**
 * A size, in bytes: in KB, or in MB from a megabyte up.
 *
 * @param {number} bytes
 */
export function kb(bytes) {
	if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
	return `${(bytes / 1024).toFixed(0)} KB`;
}

/**
 * A peak RSS, which the OS reports in KB, in whole MB.
 *
 * @param {number} kilobytes
 */
export function rss(kilobytes) {
	return `${(kilobytes / 1024).toFixed(0)} MB`;
}

/**
 * A count, with thousands separators.
 *
 * @param {number} value
 */
export function thousands(value) {
	return value.toLocaleString("en-US");
}

/**
 * `part` as a percentage of `whole`, to `digits` places.
 *
 * @param {number} part
 * @param {number} whole
 * @param {number} digits
 */
export function percent(part, whole, digits) {
	return `${((100 * part) / whole).toFixed(digits)}%`;
}

/**
 * `value` as the JSON the bench writes to disk, one spelling for every file, a
 * tree's manifest and a results document alike: tab-indented, with a final
 * newline.
 *
 * @param {unknown} value
 * @returns {string}
 */
export function asJson(value) {
	return `${JSON.stringify(value, null, "\t")}\n`;
}
