import { describe, expect } from "vitest";
import { validateGlobPattern } from "../../src/scanner/glob-utils.js";
import { rows } from "../helpers/kit/rows.js";

describe("validateGlobPattern", () => {
	describe("rejects", () => {
		rows(
			{
				"an absolute POSIX path": ["/Users/me/src/**/*.tsx", "must be relative"],
				"an absolute Windows path": ["C:\\repo\\src\\**\\*.tsx", "must be relative"],
				// A drive is a root of its own, as paths.ts reads one.
				"a drive alone": ["C:", "must be relative"],
				"a leading parent traversal": ["../src/**/*.tsx", '(".."'],
				"a parent traversal mid-path": ["src/../../escape/**", '(".."'],
				"a Windows parent traversal": ["..\\..\\src\\**\\*.tsx", '(".."'],
				"an empty pattern": ["", "is empty"],
				"a pattern of whitespace": ["  ", "is empty"],
				"a null byte": ["src/\0/*.tsx", "null byte"],
			},
			(_case, [pattern, reason]) => {
				expect(validateGlobPattern(pattern)).toContain(reason);
			},
		);
	});

	describe("allows", () => {
		rows(
			[
				"./src/**/*.tsx",
				"src/**/*.tsx",
				"**/*.ts",
				// A segment that only starts with dots climbs nowhere.
				"src/..hidden/**",
			].map((pattern) => [pattern, pattern] as const),
			(_name, pattern) => {
				expect(validateGlobPattern(pattern)).toBeNull();
			},
		);
	});
});
