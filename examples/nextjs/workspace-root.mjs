import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve, sep } from "node:path";

/**
 * This workspace's concern. A Next project of your own does not need this file.
 *
 * Turbopack resolves nothing outside its root, which it infers from the
 * workspace's lockfile. pnpm's global virtual store (`enableGlobalVirtualStore`
 * in pnpm-workspace.yaml) links `next` and its dependencies from the user's
 * store, outside the workspace, so the root is the nearest folder holding both.
 * Without that store — in CI, or a plain install — `next` is inside the
 * workspace and the root is the workspace, which is the root Next infers on its
 * own.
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
