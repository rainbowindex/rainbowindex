/**
 * Why no file was read, said one way: the clause every diagnostic about an
 * unread file composes, and a host's `undefined` and throw read as a miss.
 */

import { describe, expect, it } from "vitest";
import {
	type FileMiss,
	hidesEntry,
	MISSING,
	missClause,
	readOrMiss,
} from "../../src/project/file-miss.js";

describe("missClause", () => {
	it.each<[FileMiss, string]>([
		[MISSING, "isn't there"],
		[{ reason: "not-a-file" }, "is a folder, not a file"],
		[{ reason: "too-large", bytes: 6_291_456 }, "is 6 MB, over the 5 MB a stylesheet may be"],
		[{ reason: "too-large" }, "is over the 5 MB a stylesheet may be"],
		[{ reason: "unreadable", message: "EACCES" }, "is there and couldn't be opened (EACCES)"],
	])("says %j as %j", (miss, clause) => {
		expect(missClause(miss)).toBe(clause);
	});
});

describe("hidesEntry", () => {
	it("is something on the path that cannot be read, never nothing or a file too large", () => {
		expect(hidesEntry({ reason: "not-a-file" })).toBe(true);
		expect(hidesEntry({ reason: "unreadable", message: "EACCES" })).toBe(true);
		expect(hidesEntry(MISSING)).toBe(false);
		expect(hidesEntry({ reason: "too-large" })).toBe(false);
	});
});

describe("readOrMiss", () => {
	it("reads a host's undefined as nothing there, and its throw as a file it cannot read", () => {
		expect(readOrMiss(() => "a {}", "/p/a.css")).toBe("a {}");
		expect(readOrMiss(() => undefined, "/p/a.css")).toBe(MISSING);
		expect(
			readOrMiss(() => {
				throw new Error("EACCES");
			}, "/p/a.css"),
		).toEqual({ reason: "unreadable", message: "EACCES" });
	});
});
