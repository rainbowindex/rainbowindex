/**
 * The issue templates in `.github/ISSUE_TEMPLATE`, held to the package they ask
 * about: the bug report's "How is Rainbow Index invoked?" dropdown offers every
 * module entry `package.json` exports, so a report about a new entry has an
 * answer to pick.
 */

import { describe, expect, it } from "vitest";
import { readRepoJSON, readRepoYAML } from "../helpers/checkout/repo.js";

interface Field {
	readonly id?: string;
	readonly attributes?: { readonly options?: readonly string[] };
}

describe("the bug report template", () => {
	const { body } = readRepoYAML<{ body: readonly Field[] }>(".github/ISSUE_TEMPLATE/bug.yml");
	const options = body.find((field) => field.id === "surface")?.attributes?.options ?? [];

	it("offers every module entry the package exports", () => {
		const exports = Object.keys(readRepoJSON<{ exports: object }>("package.json").exports);
		const entries = exports
			.filter((subpath) => subpath !== "." && !/\.(?:css|json)$/.test(subpath))
			.map((subpath) => subpath.slice("./".length));
		const named = (entry: string) =>
			options.some((option) => option.toLowerCase().includes(entry.toLowerCase()));
		expect(options.length).toBeGreaterThan(0);
		expect(entries.filter((entry) => !named(entry))).toEqual([]);
	});
});
