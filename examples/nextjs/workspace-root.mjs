import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve, sep } from "node:path";

/**
 * This workspace's concern, not a Next project's: see "This workspace's pnpm
 * store" in examples/README.md.
 *
 * Turbopack resolves nothing outside its root, so the root is the nearest
 * folder that holds both the workspace and `next`. Where `next` is inside the
 * workspace, that is the workspace, which is the root Next infers on its own.
 */
const workspace = resolve(import.meta.dirname, "../..");
const nextPackage = dirname(
	realpathSync(createRequire(import.meta.url).resolve("next/package.json")),
);

/**
 * The nearest folder that holds both paths.
 *
 * @param {string} a
 * @param {string} b
 */
function commonAncestor(a, b) {
	const left = a.split(sep);
	const right = b.split(sep);
	let shared = 0;
	while (shared < left.length && left[shared] === right[shared]) shared++;
	return left.slice(0, shared).join(sep) || sep;
}

export const workspaceRoot = commonAncestor(workspace, nextPackage);
