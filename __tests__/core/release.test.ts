/**
 * The release rules `scripts/release.mjs` holds for `.github/workflows/release.yml`:
 * the notes a GitHub release carries, whether a version is a prerelease, the
 * dist-tag it goes out under, and what a push has left to release. The
 * workflow's jobs only read the plan, so these are checked here rather than by
 * a real release.
 */

import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { distTag, isPrerelease, releaseNotes, releasePlan } from "../../scripts/release.mjs";
import { readRepoFile } from "../helpers/repo.js";

/** js-yaml ships no types, and only `load` is read. */
const { load } = createRequire(import.meta.url)("js-yaml") as { load(text: string): unknown };

const CHANGELOG = [
	"# Changelog",
	"",
	"## [Unreleased]",
	"",
	"- Not yet.",
	"",
	"## [1.0.0-beta.1] - 2026-12-01",
	"",
	"- The beta.",
	"",
	"## [1.0.0] - 2026-12-02",
	"",
	"",
	"### Added",
	"",
	"- A thing.",
	"",
	"### Fixed",
	"",
	"- Another.",
	"",
	"## [0.9.0] - 2026-11-01",
	"",
	"## [0.8.0] - 2026-10-01",
	"",
	"- The last section.",
	"",
].join("\n");

describe("releaseNotes", () => {
	it("is the version's section, without its heading or the blank lines around it", () => {
		expect(releaseNotes(CHANGELOG, "1.0.0")).toBe(
			["### Added", "", "- A thing.", "", "### Fixed", "", "- Another."].join("\n"),
		);
	});

	it("names the version whole: 1.0.0 is not 1.0.0-beta.1", () => {
		expect(releaseNotes(CHANGELOG, "1.0.0-beta.1")).toBe("- The beta.");
	});

	it("runs to the end of the file in the last section", () => {
		expect(releaseNotes(CHANGELOG, "0.8.0")).toBe("- The last section.");
	});

	it("reads CRLF line endings", () => {
		expect(releaseNotes(CHANGELOG.replaceAll("\n", "\r\n"), "0.8.0")).toBe("- The last section.");
	});

	it("is null for a version with no section, or an empty one", () => {
		expect(releaseNotes(CHANGELOG, "2.0.0")).toBeNull();
		expect(releaseNotes(CHANGELOG, "0.9.0")).toBeNull();
	});
});

describe("isPrerelease and distTag", () => {
	it("reads semver's hyphen after the patch number, and not one in build metadata", () => {
		const cases: Array<[string, boolean, string]> = [
			["1.0.0", false, "latest"],
			["1.0.0-beta.1", true, "next"],
			["1.0.0-rc.1+build.5", true, "next"],
			["1.0.0+build-5", false, "latest"],
		];
		for (const [version, prerelease, tag] of cases) {
			expect(isPrerelease(version), version).toBe(prerelease);
			expect(distTag(version), version).toBe(tag);
		}
	});
});

describe("releasePlan", () => {
	const nothing = { release: false, npm: false };
	const everything = { release: true, npm: true };

	it("has nothing pending once every registry has the version, and reads no notes", () => {
		expect(releasePlan("2.0.0", everything, CHANGELOG)).toEqual({
			outputs: {
				version: "2.0.0",
				prerelease: "false",
				tag: "latest",
				release: "false",
				npm: "false",
				pending: "false",
				notes: "",
			},
		});
	});

	it("carries the notes when the GitHub release is pending", () => {
		const plan = releasePlan("1.0.0-beta.1", nothing, CHANGELOG);
		expect(plan).toMatchObject({
			outputs: { release: "true", pending: "true", prerelease: "true", tag: "next" },
		});
		expect("outputs" in plan && plan.outputs.notes).toBe("- The beta.");
	});

	it("is pending for npm alone, with no notes needed", () => {
		expect(releasePlan("2.0.0", { ...everything, npm: false }, CHANGELOG)).toMatchObject({
			outputs: { release: "false", npm: "true", pending: "true" },
		});
	});

	it("is an error, before anything is built, when the release has no notes", () => {
		expect(releasePlan("2.0.0", nothing, CHANGELOG)).toEqual({
			error: 'No "## [2.0.0]" section found in CHANGELOG.md. Add one before releasing v2.0.0.',
		});
	});

	it("outputs exactly what release.yml's plan job passes on", () => {
		const workflow = load(readRepoFile(".github/workflows/release.yml")) as {
			jobs: { plan: { outputs: Record<string, string> } };
		};
		const plan = releasePlan("1.0.0", nothing, CHANGELOG);
		expect(Object.keys(workflow.jobs.plan.outputs).sort()).toEqual(
			Object.keys("outputs" in plan ? plan.outputs : {}).sort(),
		);
		for (const [key, value] of Object.entries(workflow.jobs.plan.outputs)) {
			expect(value, key).toBe(`\${{ steps.plan.outputs.${key} }}`);
		}
	});
});
