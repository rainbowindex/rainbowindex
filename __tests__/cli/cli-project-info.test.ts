/**
 * What a command reads of the project root (`readProjectFacts`): one probe,
 * so every Vite config name `init` accepts is one the facts report, and `init`
 * and `create` cannot disagree about the same project.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readProjectFacts } from "../../src/cli/project-info.js";
import { testProject } from "../helpers/test-project.js";

const REACT = JSON.stringify({ dependencies: { react: "^19.0.0" } });

/** The project's facts, as a command reads them. */
const factsOf = (root: string) => readProjectFacts(root, { env: {} });

describe("a Vite project", () => {
	it.each(["vite.config.cjs", "vite.config.cts", "vite.config.ts"])(
		"is found with only %s",
		(config) => {
			const root = testProject({ [config]: "module.exports = {};\n", "package.json": REACT });
			expect(factsOf(root).viteConfig).toBe(join(root, config));
		},
	);
});

describe("the project's facts", () => {
	it("take the first Vite config by init's order, and say whether there is a src/", () => {
		const root = testProject({
			"vite.config.js": "export default {};\n",
			"vite.config.ts": "export default {};\n",
			"src/main.tsx": "",
			"package.json": REACT,
		});
		const facts = factsOf(root);
		expect(facts.viteConfig).toBe(join(root, "vite.config.ts"));
		expect(facts.hasSrc).toBe(true);
	});

	it("say a project with no Vite config, no src/ and no manifest has none of them", () => {
		const facts = factsOf(testProject());
		expect(facts.viteConfig).toBeNull();
		expect(facts.hasSrc).toBe(false);
		expect(facts.manifest).toBeUndefined();
	});
});
