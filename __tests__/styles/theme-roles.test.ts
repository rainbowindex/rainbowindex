/**
 * The colour-role table's own readers (theme-roles.ts): which roles and which
 * families a kind of measure names, as the contract and contrast suites read
 * them.
 */

import { describe, expect, it } from "vitest";
import {
	ALL_COLOR_ROLES,
	contractClass,
	measuredFamilies,
	rolesMeasuredAs,
} from "./theme-roles.js";

describe("measuredFamilies", () => {
	it("answers the families a kind of measure names, the solids' inverted among them", () => {
		expect(measuredFamilies("solid")).toContain("inverted");
		expect(measuredFamilies("tone-tint")).not.toContain("inverted");
		expect(measuredFamilies("surface")).toEqual([]);
	});
});

describe("rolesMeasuredAs", () => {
	it("lists each role measured so once, in the table's order", () => {
		const surfaces = rolesMeasuredAs("surface");
		expect(surfaces).toContain("page");
		expect(new Set(surfaces).size).toBe(surfaces.length);
		const order = ALL_COLOR_ROLES.map(({ role }) => role).filter((role) => surfaces.includes(role));
		expect(surfaces).toEqual(order);
	});
});

describe("contractClass", () => {
	it("names a role by the class that paints it", () => {
		const page = ALL_COLOR_ROLES.find(({ role }) => role === "page");
		expect(page && contractClass(page)).toBe("bg-page");
	});
});
