/**
 * How the claim tables are spelled: what scripts/lib/claims.mjs writes into
 * static-props.generated.ts and prefix-props.generated.ts, and what claim-tables.ts reads back.
 *
 * Pure functions with no generated import, so a generator can load this while
 * the file it is about to replace is broken.
 */

/** One group: the claim's properties, `|`, then the keys that claim exactly those. */
export function encodeClaimGroup(claim: readonly string[], keys: readonly string[]): string {
	return `${claim.join(" ")}|${keys.join(" ")}`;
}

/** Each key of each group, with the frozen claim it shares with the rest of its group. */
export function* decodeClaimGroups(
	groups: readonly string[],
): Generator<readonly [key: string, claim: readonly string[]]> {
	for (const group of groups) {
		const bar = group.indexOf("|");
		const claim = Object.freeze(group.slice(0, bar).split(" "));
		for (const key of group.slice(bar + 1).split(" ")) yield [key, claim];
	}
}

/** A prefix table's key: the root alone for its `value` reading, `root:reading` otherwise. */
export function prefixKey(root: string, reading: string): string {
	return reading === "value" ? root : `${root}:${reading}`;
}

/** The root and reading a {@link prefixKey} names. */
export function readPrefixKey(key: string): { root: string; reading: string } {
	const colon = key.indexOf(":");
	return colon === -1
		? { root: key, reading: "value" }
		: { root: key.slice(0, colon), reading: key.slice(colon + 1) };
}

/**
 * `property` claimed under the `family` merge key. It partitions the property
 * rather than renaming it: `~space:margin-inline-start` is claimed apart from
 * the margin a `mx-*` sets.
 */
export function namespacedClaim(family: string, property: string): string {
	return `~${family}:${property}`;
}

/** The family and property a claim names: a {@link namespacedClaim}'s two parts, or the claim alone as the property. */
export function readNamespacedClaim(claim: string): { family: string | null; property: string } {
	const at = /^~([^:]*):/.exec(claim);
	return at === null
		? { family: null, property: claim }
		: { family: at[1], property: claim.slice(at[0].length) };
}
