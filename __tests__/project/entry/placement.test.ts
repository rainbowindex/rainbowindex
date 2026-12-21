/**
 * Where a framework's template puts the entry, and where no candidate path
 * names it: every command finds the same file.
 */

import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createProjectShelf } from "../../../src/project/node/project.js";
import { ruleIn } from "../../helpers/engine/compiled-css.js";
import { entryOnDisk, findCSSEntry } from "../../helpers/engine/entry.js";
import { read, write } from "../../helpers/fs/test-project.js";
import { expectAnswers, projectSuite, ZEBRA_THEME } from "./surfaces.js";

const { root, build, command, lintSession } = projectSuite();

describe("every command finds the entry a framework's template makes", () => {
	it.each([
		["TanStack Start", "src/styles/app.css"],
		["React Router", "app/tailwind.css"],
		["Remix", "app/styles/app.css"],
		["Nuxt", "assets/css/main.css"],
		["Next.js with a src folder", "src/app/globals.css"],
		["Laravel", "resources/css/app.css"],
	])("%s: %s", async (_framework, entry) => {
		write(root(), entry, ZEBRA_THEME);
		write(root(), "src/App.tsx", '<div className="bg-zebra-500" />');

		const { value } = await build({ globs: ["src/**/*.tsx"] });
		expect(value.cssFile).toBe(join(root(), entry));
		expect(ruleIn(value.css, ".bg-zebra-500")).not.toBeNull();

		expect(findCSSEntry(root())).toBe(join(root(), entry));

		await command(["generate-tokens"]);
		const tokens = read(root(), "rainbowindex-tokens.ts");
		expect(tokens).toContain(`from ${entry}.`);
		expect(tokens).toContain("zebra");
	});
});

describe("an entry no candidate path names", () => {
	it("is found by build as it is by add, by walking the tree", async () => {
		write(root(), "src/css/theme/main.css", ZEBRA_THEME);
		expect((await build()).value.cssFile).toBe(join(root(), "src/css/theme/main.css"));
	});

	it("is found by the lint rules too, by the same walk", () => {
		// They used to stop at the candidate paths and answer null, so every lint
		// rule in a project whose entry lives here went silent while `build`
		// compiled it. The walk is read once per project and kept, which is what
		// makes it affordable for a question asked once per linted file.
		write(root(), "src/css/theme/main.css", ZEBRA_THEME);
		expect(findCSSEntry(root())).toBe(join(root(), "src/css/theme/main.css"));

		// What a new process reads, rather than the walk the lookup above kept.
		expectAnswers(lintSession(undefined, createProjectShelf()), "bg-zebra-500");
	});

	it("loses to a candidate path, which is probed first", async () => {
		write(root(), "aaa/first.css", ZEBRA_THEME);
		write(root(), "app/app.css", ZEBRA_THEME);
		expect(entryOnDisk(root()).value).toBe(join(root(), "app/app.css"));
	});
});
