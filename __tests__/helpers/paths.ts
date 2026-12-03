/**
 * The two path rules every helper that touches files stands on, once.
 *
 * `repoPath` keeps a test inside the checkout, `write` keeps one inside its
 * project, and both list files back with `/` separators whatever the platform.
 * Each used to spell the containment test and the separator swap itself, and
 * the two containment tests had already come to differ on the root itself — so
 * a path one helper refused, the other wrote.
 */

import { isAbsolute, relative, resolve, sep } from "node:path";

/**
 * The absolute path of `rel` under `root`, or null when `rel` leaves it: an
 * absolute `rel`, or one that climbs out. `root` itself (`""`, `"."`) is under
 * it only with `allowRoot` — a file is never the folder it is written in, and a
 * walk may start at the root.
 */
export function pathUnder(
	root: string,
	rel: string,
	{ allowRoot = false }: { readonly allowRoot?: boolean } = {},
): string | null {
	if (isAbsolute(rel)) return null;
	const path = resolve(root, rel);
	const back = relative(root, path);
	if (back === "") return allowRoot ? path : null;
	if (back === ".." || back.startsWith(`..${sep}`) || isAbsolute(back)) return null;
	return path;
}

/** `to` relative to `from`, with `/` separators on every platform. */
export function posixRelative(from: string, to: string): string {
	return relative(from, to).split(sep).join("/");
}
