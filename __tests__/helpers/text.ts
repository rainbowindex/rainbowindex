/**
 * Plain text, counted: how many times a needle occurs in a text a test
 * compared — a migrated stylesheet, a compiled one, what a command printed.
 *
 * A count written `.match(/…/g)` is `null`, not 0, where there is none, and
 * one written with a pattern that lacks the `g` flag counts the first alone;
 * {@link occurrences} is one count, whichever needle it is handed.
 */

/**
 * How many times `needle` occurs in `text`, without overlap: a string read
 * literally, or a pattern, global or not — each match counted, so a pattern
 * written for one line (`/^@keyframes /m`) counts every line it matches.
 *
 *     expect(occurrences(css, "@charset")).toBe(1);
 *     expect(occurrences(css, /^@keyframes /m)).toBe(0);
 */
export function occurrences(text: string, needle: string | RegExp): number {
	if (typeof needle === "string") return text.split(needle).length - 1;
	const global = needle.flags.includes("g") ? needle : new RegExp(needle, `${needle.flags}g`);
	return [...text.matchAll(global)].length;
}
