/**
 * The Node range each published package declares admits no version its own
 * runtime dependencies refuse.
 *
 * `engines` is the promise an install checks. When it is wider than a
 * dependency's, a Node version the package claims to support fails at install
 * under `engine-strict`, on a transitive package the user never chose, and the
 * README's `require("rainbowindex")` promise is false there: `>=20.19` would
 * admit Node 22.0–22.11, where `require()` of an ES module is still behind a
 * flag and `unplugin` and `vite` declare no support.
 */

import { existsSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { holdKnown } from "../helpers/checkout/policy.js";
import { readRepoJSON, readRepoYAML, repoFiles, repoPath } from "../helpers/checkout/repo.js";

interface Manifest {
	name: string;
	engines?: { node?: string };
	dependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
}

/** The manifest of the package in `dir`, relative to the checkout's root. */
const readManifest = (dir: string): Manifest => readRepoJSON<Manifest>(`${dir}/package.json`);

type Version = readonly [number, number, number];

function parseVersion(text: string): Version {
	const parts = text.split(".").map(Number);
	if (parts.length > 3 || parts.some((n) => !Number.isInteger(n))) {
		throw new Error(`unsupported version "${text}"`);
	}
	return [parts[0], parts[1] ?? 0, parts[2] ?? 0];
}

function compare(a: Version, b: Version): number {
	return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * The part of the semver range grammar the manifests under test use: `||`
 * alternatives of `^x.y.z` or `>=x.y.z`. Anything else throws, so a
 * dependency that starts writing another form fails this test loudly instead
 * of passing it unread.
 */
function admits(range: string, version: Version): boolean {
	return range.split("||").some((alternative) => {
		const clause = alternative.replace(/\s+/g, "");
		if (clause.startsWith(">=")) return compare(version, parseVersion(clause.slice(2))) >= 0;
		if (clause.startsWith("^")) {
			const floor = parseVersion(clause.slice(1));
			return version[0] === floor[0] && compare(version, floor) >= 0;
		}
		throw new Error(`unsupported range clause "${alternative.trim()}" in "${range}"`);
	});
}

/** Every Node minor from 10.0 to 30.40: the ranges above only ever bound a minor. */
const NODE_VERSIONS: Version[] = Array.from({ length: 21 }, (_, i) => i + 10).flatMap((major) =>
	Array.from({ length: 41 }, (_, minor): Version => [major, minor, 0]),
);

/** The published packages, by directory relative to the repository root: each declares a range. */
const PUBLISHED = ["."];

/** Every workspace package, by directory relative to the root, as `pnpm-workspace.yaml` lists them. */
const WORKSPACE: readonly string[] = readRepoYAML<{ packages: string[] }>(
	"pnpm-workspace.yaml",
).packages.flatMap((pattern) =>
	repoFiles(posix.join(pattern, "package.json")).map((manifest) => posix.dirname(manifest)),
);

/**
 * Every workspace package that declares `engines.node`, published or not.
 *
 * `bench/` is never published, but it is installed by the same
 * `pnpm install --frozen-lockfile` as the packages above, so a range it gets
 * wrong is a contributor's install that claims to work on a Node the harness
 * cannot run on. It sat at `>=20.19` after the published packages had narrowed
 * to `^20.19.0 || >=22.12.0`, which is the drift the third test now catches.
 */
const DECLARING = WORKSPACE.filter((dir) => readManifest(dir).engines?.node !== undefined);

describe("engines.node", () => {
	it("is declared by every published package", () => {
		holdKnown(DECLARING, PUBLISHED);
	});

	it.each(DECLARING)("%s admits only versions its runtime dependencies support", (relative) => {
		const manifest = readManifest(relative);
		const range = manifest.engines?.node ?? "";

		// Not vacuous: the supported lines are admitted.
		for (const supported of ["20.19.0", "22.12.0", "24.0.0"]) {
			expect(admits(range, parseVersion(supported)), `${manifest.name} admits ${supported}`).toBe(
				true,
			);
		}

		const runtime = { ...manifest.dependencies, ...manifest.peerDependencies };
		for (const dependency of Object.keys(runtime)) {
			const installed = `${relative}/node_modules/${dependency}`;
			if (!existsSync(repoPath(installed))) continue;
			const theirs = readManifest(installed).engines?.node;
			if (theirs === undefined) continue;
			const refused = NODE_VERSIONS.filter((v) => admits(range, v) && !admits(theirs, v)).map((v) =>
				v.join("."),
			);
			expect(refused, `${manifest.name} "${range}" vs ${dependency} "${theirs}"`).toEqual([]);
		}
	});

	it("is one range across the workspace, not one per package", () => {
		const ranges = new Map(
			DECLARING.map((relative) => [relative, readManifest(relative).engines?.node]),
		);
		expect(new Set(ranges.values()).size, `ranges: ${JSON.stringify([...ranges])}`).toBe(1);
	});
});
