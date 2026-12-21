import { describe, expect, it } from "vitest";
import {
	importersOf,
	moduleGraph,
	namesReadBy,
	runtimeImportsReachableFrom,
	sourceGraph,
	underSrc,
} from "./module-graph.js";

describe("moduleGraph", () => {
	const edges = moduleGraph(["__tests__/helpers/checkout/module-graph.ts"]);
	const to = (specifier: string) => edges.find((edge) => edge.specifier === specifier)?.to;

	it("resolves a `.js` specifier to the source it is compiled from", () => {
		expect(to("./repo.js")).toBe("__tests__/helpers/checkout/repo.ts");
	});

	it("keeps a module named by its own extension, and no path for a package or a builtin", () => {
		expect(to("../../../scripts/lib/repo.mjs")).toBe("scripts/lib/repo.mjs");
		expect(to("node:fs")).toBeNull();
	});

	it("labels each edge as a failure prints it", () => {
		expect(edges.find((edge) => edge.specifier === "./repo.js")?.where).toBe(
			"__tests__/helpers/checkout/module-graph.ts → __tests__/helpers/checkout/repo.ts",
		);
		expect(edges.find((edge) => edge.specifier === "node:fs")?.where).toBe(
			"__tests__/helpers/checkout/module-graph.ts → node:fs",
		);
	});
});

describe("sourceGraph and underSrc", () => {
	it("name both ends under src/", () => {
		expect(underSrc("src/diagnostics.ts")).toBe("diagnostics.ts");
		const edge = sourceGraph().find(({ to }) => to === "diagnostics.ts");
		expect(edge?.from.startsWith("src/")).toBe(false);
	});
});

describe("importersOf", () => {
	it("lists the modules that read a name, by its owner's name, each once and sorted", () => {
		const edges = moduleGraph([
			"__tests__/helpers/checkout/module-graph.ts",
			"__tests__/helpers/checkout/policy.ts",
		]);
		expect(importersOf("__tests__/helpers/checkout/imports.ts", "importsOf", edges)).toEqual([
			"__tests__/helpers/checkout/module-graph.ts",
			"__tests__/helpers/checkout/policy.ts",
		]);
		expect(importersOf("__tests__/helpers/checkout/imports.ts", "lineOf", edges)).toEqual([]);
	});

	it("reads the engine's own graph by default, paths under src/", () => {
		expect(importersOf("cascade/apply-plan.ts", "planApply")).toContain("cascade/custom-body.ts");
	});
});

describe("namesReadBy", () => {
	it("names each module#name the files read, by the owner's own name", () => {
		const read = namesReadBy(["__tests__/helpers/checkout/module-graph.ts"]);
		expect(read).toContain("__tests__/helpers/checkout/imports.ts#importsOf");
		expect(read).toContain("scripts/lib/repo.mjs#sourceOfSpecifier");
		expect([...read].some((key) => key.startsWith("node:"))).toBe(false);
	});
});

describe("runtimeImportsReachableFrom", () => {
	it("follows runtime imports only, the start included", () => {
		const reached = runtimeImportsReachableFrom("__tests__/helpers/checkout/module-graph.ts");
		expect(reached).toContain("__tests__/helpers/checkout/module-graph.ts");
		expect(reached).toContain("__tests__/helpers/checkout/paths.ts");
		expect(reached).toContain("scripts/lib/repo.mjs");
	});
});
