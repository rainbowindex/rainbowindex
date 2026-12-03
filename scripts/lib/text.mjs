// @ts-check

/**
 * Text helpers for scripts that run on plain Node. `compareCodeUnits` and
 * `escapeRegExp` have twins in `src/text.ts`, which the engine imports and which
 * these cannot, because a script that runs without the type-stripping hook cannot
 * load a `.ts` file. `__tests__/core/text-parity.test.ts` holds each pair together.
 */

/**
 * Orders strings by UTF-16 code unit, as `<` compares them: the comparator for
 * sorting by a key (`entries.sort(([a], [b]) => compareCodeUnits(a, b))`). A plain
 * `sort()` of strings already sorts in this order, whatever the machine's
 * locale; `localeCompare` is what does not. Total, so a sort with it is
 * deterministic.
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export const compareCodeUnits = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * `text` with every regular-expression metacharacter escaped, for building a
 * pattern from a literal.
 *
 * @param {string} text
 * @returns {string}
 */
export function escapeRegExp(text) {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The source of a pattern for a path with `*` in it: the path taken literally,
 * and `star` for each `*`.
 *
 * @param {string} path
 * @param {string} star The pattern a `*` stands for, such as `[^/]*`.
 * @returns {string}
 */
export function globPattern(path, star) {
	return path.split("*").map(escapeRegExp).join(star);
}
