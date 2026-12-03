// @ts-check

/**
 * What a push to main has to release, asked before anything is built: the
 * first job of `.github/workflows/release.yml` runs this, and every later job
 * reads its answer rather than asking again.
 *
 * A version is released twice — a GitHub release and npm — and each is
 * pending until it has the version. A run where neither is pending stops here, before CI's gate and the build. The rules a release follows (the
 * notes it carries, whether it is a prerelease, the dist-tag it goes out under)
 * are the exported functions, which `__tests__/core/release.test.ts` holds; the
 * workflow keeps only the calls.
 *
 * Plain Node, importing only its builtins and `lib/repo.mjs`, so the job needs
 * no install.
 *
 * Usage:
 *   node scripts/release.mjs   # write the plan to $GITHUB_OUTPUT, or print it
 */

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isMain, ROOT } from "./lib/repo.mjs";

/** The name npm publishes the engine under. */
const NAME = "rainbowindex";

/**
 * The CHANGELOG section for `version`, without its heading and without the
 * blank lines around it, or null when there is none or it is empty.
 *
 * A section is a `## ` heading that names the version in brackets
 * (`## [0.7.0] - 2026-11-30`), and runs to the next `## ` heading: a `### `
 * subsection is part of it.
 *
 * @param {string} changelog
 * @param {string} version
 * @returns {string | null}
 */
export function releaseNotes(changelog, version) {
	const lines = changelog.split(/\r?\n/);
	const heading = (/** @type {string} */ line) => line.startsWith("## ");
	const start = lines.findIndex((line) => heading(line) && line.includes(`[${version}]`));
	if (start === -1) return null;
	const end = lines.findIndex((line, i) => i > start && heading(line));
	const body = lines.slice(start + 1, end === -1 ? undefined : end);
	const blank = (/** @type {string | undefined} */ line) =>
		line !== undefined && line.trim() === "";
	while (blank(body[0])) body.shift();
	while (blank(body.at(-1))) body.pop();
	return body.length === 0 ? null : body.join("\n");
}

/**
 * Whether `version` is a prerelease: semver's hyphen after the patch number.
 * A hyphen in build metadata (`1.0.0+build-5`) is not one.
 *
 * @param {string} version
 * @returns {boolean}
 */
export function isPrerelease(version) {
	return version.split("+", 1)[0].includes("-");
}

/**
 * The npm dist-tag a version goes out under. npm refuses a prerelease without
 * one, and `next` keeps it from becoming what `npm install rainbowindex` gets.
 *
 * @param {string} version
 * @returns {"latest" | "next"}
 */
export function distTag(version) {
	return isPrerelease(version) ? "next" : "latest";
}

/**
 * @typedef {object} Found
 *   What already exists for the version.
 * @property {boolean} release a GitHub release `v<version>`
 * @property {boolean} npm the version on npm
 */

/**
 * The plan, as the job outputs the workflow reads: `"true"` / `"false"` for
 * each place the version is still to go, and `pending` for any of them.
 *
 * The notes are read only when the GitHub release is pending, and a missing
 * section is an error then, before anything is built: it is what the release
 * says.
 *
 * @param {string} version
 * @param {Found} found
 * @param {string} changelog
 * @returns {{ outputs: Record<string, string> } | { error: string }}
 */
export function releasePlan(version, found, changelog) {
	const pending = { release: !found.release, npm: !found.npm };
	const notes = pending.release ? releaseNotes(changelog, version) : "";
	if (notes === null) {
		return {
			error: `No "## [${version}]" section found in CHANGELOG.md. Add one before releasing v${version}.`,
		};
	}
	return {
		outputs: {
			version,
			prerelease: String(isPrerelease(version)),
			tag: distTag(version),
			release: String(pending.release),
			npm: String(pending.npm),
			pending: String(Object.values(pending).some(Boolean)),
			notes,
		},
	};
}

/**
 * Whether a command answers with something: `gh release view` exits 0 for a
 * release that exists, and `npm view` prints the version when it is published
 * (it exits 0 with nothing printed for a package without it). A failure of
 * either reads as "not there", and the job that then creates it says why.
 *
 * @param {string} command
 * @param {string[]} args
 * @returns {boolean}
 */
function answers(command, args) {
	try {
		return (
			execFileSync(command, args, {
				encoding: "utf8",
				stdio: ["ignore", "pipe", "ignore"],
			}).trim() !== ""
		);
	} catch {
		return false;
	}
}

/**
 * The outputs as `$GITHUB_OUTPUT` reads them: every value through a delimiter,
 * so a multi-line one (the notes) arrives whole.
 *
 * @param {Record<string, string>} outputs
 * @returns {string}
 */
function outputFile(outputs) {
	return Object.entries(outputs)
		.map(([key, value]) => {
			let delimiter = `EOF_${randomUUID()}`;
			while (value.includes(delimiter)) delimiter = `EOF_${randomUUID()}`;
			return `${key}<<${delimiter}\n${value}\n${delimiter}\n`;
		})
		.join("");
}

if (isMain(import.meta.url)) {
	const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
	const repository = process.env.GITHUB_REPOSITORY ?? "";
	/** @type {Found} */
	const found = {
		release: answers("gh", ["release", "view", `v${version}`, "--repo", repository]),
		npm: answers("npm", ["view", `${NAME}@${version}`, "version"]),
	};
	const plan = releasePlan(version, found, readFileSync(join(ROOT, "CHANGELOG.md"), "utf8"));
	if ("error" in plan) {
		console.error(`::error file=CHANGELOG.md::${plan.error}`);
		process.exit(1);
	}
	const { notes, ...flags } = plan.outputs;
	console.log(
		Object.entries(flags)
			.map(([key, value]) => `${key}=${value}`)
			.join("\n"),
	);
	const target = process.env.GITHUB_OUTPUT;
	if (target) appendFileSync(target, outputFile(plan.outputs));
	else if (notes !== "") console.log(`\n${notes}`);
}
