/**
 * Shorthand → longhand override closure: which properties a claim on a
 * shorthand claims with it.
 *
 * The relation itself is the vocabulary's (vocabulary/properties.ts,
 * `SHORTHANDS`), which the cascade reads too. The claim tables live next door:
 * static-props.generated.ts (keyed by whole class name), prefix-props.generated.ts (keyed by root
 * and reading).
 */

import { SHORTHANDS } from "../vocabulary/properties.js";

/**
 * Shorthand CSS properties → ALL longhand properties they override — the
 * transitive closure of {@link SHORTHANDS}, computed once at module init, so a
 * shorthand's claim set can never silently miss a transitive leaf
 * (merge/index.ts expands claims one level, by design). Null prototype, so a
 * bare lookup of a user-derived property name is own-key safe.
 */
const OVERRIDES: Record<string, readonly string[]> = (() => {
	const closed: Record<string, readonly string[]> = Object.create(null);
	for (const key of Object.keys(SHORTHANDS)) {
		const seen = new Set<string>();
		const stack = [...SHORTHANDS[key]];
		while (stack.length > 0) {
			const prop = stack.pop();
			if (prop === undefined || seen.has(prop)) continue;
			seen.add(prop);
			const next = SHORTHANDS[prop];
			if (next !== undefined) stack.push(...next);
		}
		closed[key] = Object.freeze([...seen]);
	}
	return closed;
})();

Object.freeze(OVERRIDES);

export { OVERRIDES };
