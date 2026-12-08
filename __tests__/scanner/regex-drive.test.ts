/**
 * The scanner's regex drive (scanner/regex-drive.ts): a global regular
 * expression driven over a text with a position of its own, so a regex shared
 * at module level carries nothing between two drives, nor from a drive nested
 * in another's visit.
 */

import { describe, expect, test } from "vitest";
import { forEachMatch } from "../../src/scanner/regex-drive.js";

describe("forEachMatch", () => {
	const WORD = /\w+/g;

	test("starts every drive at the start, whatever another left behind", () => {
		WORD.lastIndex = 5;
		const seen: string[] = [];
		forEachMatch(WORD, "ab cd", (match) => {
			seen.push(match[0]);
			return undefined;
		});
		expect(seen).toEqual(["ab", "cd"]);
	});

	test("is not moved by a drive of the same regex nested in its visit", () => {
		const outer: string[] = [];
		forEachMatch(WORD, "ab cd ef", (match) => {
			outer.push(match[0]);
			forEachMatch(WORD, "xyz", () => undefined);
			return undefined;
		});
		expect(outer).toEqual(["ab", "cd", "ef"]);
	});

	test("resumes where a visit says, and steps past an empty match", () => {
		const seen: string[] = [];
		forEachMatch(WORD, "ab cd ef", (match) => {
			seen.push(match[0]);
			return match.index === 0 ? 6 : undefined;
		});
		expect(seen).toEqual(["ab", "ef"]);

		const empties: number[] = [];
		forEachMatch(/x*/g, "ab", (match) => {
			empties.push(match.index);
			return undefined;
		});
		expect(empties).toEqual([0, 1, 2]);
	});
});
