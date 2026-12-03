/**
 * The claim tables `ri()` reads, decoded from the groups the generators write
 * (claim-codec.ts). Each key in a group shares the group's frozen array.
 */

import { wordList } from "../text.js";
import { decodeClaimGroups, readPrefixKey } from "./claim-codec.js";
import { PREFIX_CLAIM_GROUPS } from "./prefix-props.generated.js";
import { NO_NEGATIVE_NAMES, STATIC_CLAIM_GROUPS } from "./static-props.generated.js";

/**
 * Static class name → the properties it claims. Null prototype: the resolve
 * path indexes this table with user-derived names, so a single bare lookup must
 * miss for a key like "constructor" instead of resolving through
 * Object.prototype.
 */
const BUILTIN_STATIC_PROPS: Record<string, readonly string[]> = Object.create(null);
for (const [name, claim] of decodeClaimGroups(STATIC_CLAIM_GROUPS))
	BUILTIN_STATIC_PROPS[name] = claim;
Object.freeze(BUILTIN_STATIC_PROPS);

/** Root → reading → the properties it claims. Null prototype at both levels: the
 *  lookup runs on names from markup. */
const PREFIX_CLAIMS: Record<string, Record<string, readonly string[]>> = Object.create(null);
for (const [key, claim] of decodeClaimGroups(PREFIX_CLAIM_GROUPS)) {
	const { root, reading } = readPrefixKey(key);
	PREFIX_CLAIMS[root] ??= Object.create(null);
	PREFIX_CLAIMS[root][reading] = claim;
}

/**
 * Class names whose `-` spelling compiles to nothing although their root
 * negates: `-inset-auto`, `-order-first`, `-zoom-in`. `acceptsNegative` admits
 * the root, which is all a table can decide; whether a particular value has a
 * negative is the generator's answer, and the generators do not ship to the
 * browser, so it is carried here.
 */
const NAMES_WITH_NO_NEGATIVE: ReadonlySet<string> = new Set(wordList(NO_NEGATIVE_NAMES));

export { BUILTIN_STATIC_PROPS, NAMES_WITH_NO_NEGATIVE, PREFIX_CLAIMS };
