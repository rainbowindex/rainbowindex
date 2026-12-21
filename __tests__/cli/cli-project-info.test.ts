/**
 * What a command reads of the project root (`readProjectFacts`): one probe,
 * so every Vite config name `init` accepts is one the facts report, and `init`
 * and `create` cannot disagree about the same project; and one reading of its
 * manifest, for every "does the project have X". Which package manager the
 * facts name is cli-package-manager.test.ts's.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readProjectFacts } from "../../src/cli/project-info.js";
import { type ProjectFiles, testProject } from "../helpers/fs/test-project.js";

const REACT = JSON.stringify({ dependencies: { react: "^19.0.0" } });

/** The facts of a project with `files`, as a command reads them, and the project's root. */
function factsOf(files: ProjectFiles = {}) {
	const root = testProject(files);
	return { root, ...readProjectFacts(root, { env: {} }) };
}

describe("a Vite project", () => {
	it.each(["vite.config.cjs", "vite.config.cts", "vite.config.ts"])(
		"is found with only %s",
		(config) => {
			const facts = factsOf({ [config]: "module.exports = {};\n", "package.json": REACT });
			expect(facts.viteConfig).toBe(join(facts.root, config));
		},
	);
});

describe("the project's facts", () => {
	it("take the first Vite config by init's order, and say whether there is a src/", () => {
		const facts = factsOf({
			"vite.config.js": "export default {};\n",
			"vite.config.ts": "export default {};\n",
			"src/main.tsx": "",
			"package.json": REACT,
		});
		expect(facts.viteConfig).toBe(join(facts.root, "vite.config.ts"));
		expect(facts.hasSrc).toBe(true);
	});

	it("say a project with no Vite config, no src/ and no manifest has none of them", () => {
		const facts = factsOf();
		expect(facts.viteConfig).toBeNull();
		expect(facts.hasSrc).toBe(false);
		expect(facts.manifest).toBeUndefined();
		expect(facts.dependencies).toEqual(new Set());
	});
});

describe("the project's manifest", () => {
	it.each(["{ not json", "null"])("is undefined for a package.json of %j", (text) => {
		expect(factsOf({ "package.json": text }).manifest).toBeUndefined();
	});

	it("reads the manifest as written", () => {
		const manifest = { type: "module", devDependencies: { vite: "^8.0.0" } };
		expect(factsOf({ "package.json": JSON.stringify(manifest) }).manifest).toEqual(manifest);
	});

	it("counts every field a package can be declared in", () => {
		// The one answer to "does the project have X": a peer or an optional
		// dependency is declared as surely as a plain one, so the CLI neither
		// installs it again nor reads the framework past it.
		const manifest = {
			dependencies: { react: "^19" },
			devDependencies: { vite: "^7" },
			peerDependencies: { rainbowindex: "^0.7" },
			optionalDependencies: { fsevents: "^2" },
		};
		expect(factsOf({ "package.json": JSON.stringify(manifest) }).dependencies).toEqual(
			new Set(["react", "vite", "rainbowindex", "fsevents"]),
		);
	});
});
