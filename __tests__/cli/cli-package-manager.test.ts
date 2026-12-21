/**
 * Which package manager a project uses, as a command's facts read it
 * (cli/project-info.ts), and each manager's spelling of an install and a
 * scaffold. What else the facts read of the project is
 * cli-project-info.test.ts's.
 *
 * `init`, `create` and `add` install through this, and every one of their
 * suites injects the manager, so the detection and the commands are covered
 * here, against real files in a temp project — and the commands' suites keep
 * one case each that the answer reaches their runner.
 */

import { describe, expect, it } from "vitest";
import {
	getCreateCommand,
	getInstallCommand,
	type PackageManager,
} from "../../src/cli/package-manager.js";
import { readProjectFacts } from "../../src/cli/project-info.js";
import { type ProjectFiles, testProject } from "../helpers/fs/test-project.js";

/** The manager a project with `files` uses, run where the agent is `agent`: as a command reads it. */
function managerOf(files: ProjectFiles, agent?: string): PackageManager {
	const env = agent === undefined ? {} : { npm_config_user_agent: agent };
	return readProjectFacts(testProject(files), { env }).packageManager;
}

describe("detectPackageManager", () => {
	it.each([
		["pnpm-lock.yaml", "pnpm"],
		["yarn.lock", "yarn"],
		["bun.lock", "bun"],
		["bun.lockb", "bun"],
		["package-lock.json", "npm"],
		["npm-shrinkwrap.json", "npm"],
	])("reads %s as %s", (lockfile, manager) => {
		expect(managerOf({ [lockfile]: "" })).toBe(manager);
	});

	it("reads a lockfile first, whatever package.json and the environment say", () => {
		const files = {
			"yarn.lock": "",
			"package.json": JSON.stringify({ packageManager: "pnpm@10.21.0" }),
		};
		expect(managerOf(files, "bun/1.2.0")).toBe("yarn");
	});

	it("reads package.json#packageManager when there is no lockfile", () => {
		const files = { "package.json": JSON.stringify({ packageManager: "bun@1.2.0" }) };
		expect(managerOf(files, "pnpm/10.21.0")).toBe("bun");
	});

	it("falls back to the agent that ran the CLI, then to npm", () => {
		expect(managerOf({}, "pnpm/10.21.0 node/v22")).toBe("pnpm");
		expect(managerOf({})).toBe("npm");
	});

	it.each([
		["does not parse", "{ not json"],
		["gives a number for `packageManager`", JSON.stringify({ packageManager: 7 })],
	])("carries on past a package.json that %s", (_what, manifest) => {
		expect(managerOf({ "package.json": manifest }, "yarn/4.0.0")).toBe("yarn");
		expect(managerOf({ "package.json": manifest })).toBe("npm");
	});
});

describe("getInstallCommand", () => {
	it.each([
		["pnpm", ["add", "-D", "rainbowindex"]],
		["yarn", ["add", "-D", "rainbowindex"]],
		["bun", ["add", "-d", "rainbowindex"]],
		["npm", ["install", "-D", "rainbowindex"]],
	] as const)("installs a dev dependency in %s's spelling", (manager, args) => {
		expect(getInstallCommand(manager, ["rainbowindex"], { dev: true })).toEqual({
			command: manager,
			args,
		});
	});

	it("installs runtime dependencies when asked", () => {
		expect(getInstallCommand("pnpm", ["motion@^13.2.0"], { dev: false })).toEqual({
			command: "pnpm",
			args: ["add", "motion@^13.2.0"],
		});
	});
});

describe("getCreateCommand", () => {
	it.each([
		["pnpm", ["create", "vite", "app", "--template", "react-ts"]],
		["yarn", ["create", "vite", "app", "--template", "react-ts"]],
		["bun", ["create", "vite", "app", "--template", "react-ts"]],
		// npm passes a flag on to the scaffolder only after `--`.
		["npm", ["create", "vite@latest", "app", "--", "--template", "react-ts"]],
	] as const)("scaffolds a Vite app in %s's spelling", (manager, args) => {
		expect(getCreateCommand(manager, "app", "react-ts")).toEqual({ command: manager, args });
	});
});
