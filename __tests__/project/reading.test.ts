/**
 * A project reading (src/project/project.ts): the folder, how an `@import` is
 * followed, and the project held through that — the one contract every
 * integration reads a project by. That each integration gives the same answer
 * through it is __tests__/integrations/project-reading.test.ts; these are the
 * two ways one is made.
 */

import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { heldReading, KEPT_FOR_LINTING, nodeReading } from "../../src/project/project.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";
import { entrySheetOf } from "../../src/project/entry-lookup.js";
import { entryPathOf } from "../helpers/entry-lookup.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { ACTIVATE, testProject, write } from "../helpers/test-project.js";

let root: string;

beforeEach(() => {
	root = testProject({ "src/index.css": ACTIVATE }, { perTest: true });
});

describe("the Node reading", () => {
	it("opens the project the model keeps for the same options, so two surfaces share one lookup", () => {
		const reading = nodeReading(root, KEPT_FOR_LINTING);
		expect(reading.project()).toBe(nodeReading(root, KEPT_FOR_LINTING).project());
		expect(entryPathOf(reading.project().lookup)).toBe(join(root, "src/index.css"));
		expect(nodeReading(root).project()).not.toBe(reading.project());
	});

	it("follows the aliases given in code, and its project reads through them too", () => {
		const tokens = write(root, "theme/tokens.css", BRAND_COLOR);
		write(root, "src/index.css", `${ACTIVATE}@import "#tokens";\n`);
		const reading = nodeReading(root, { aliases: { "#tokens": tokens } });
		expect(reading.imports("#tokens", join(root, "src/index.css"))).toMatchObject({ path: tokens });
		expect(entrySheetOf(reading.project().lookup)?.inlined.files).toEqual([tokens]);
		expect(entrySheetOf(nodeReading(root).project().lookup)?.inlined.files).toEqual([]);
	});
});

describe("a held reading", () => {
	it("reads its project once, through the resolver it is given, until it is forgotten", () => {
		const imports = createNodeImportResolver({ cwd: root });
		const reading = heldReading(root, imports);
		const first = reading.project();
		expect(first.imports).toBe(imports);
		expect(reading.project()).toBe(first);
		reading.forget();
		expect(reading.project()).not.toBe(first);
		expect(entryPathOf(reading.project().lookup)).toBe(join(root, "src/index.css"));
	});
});
