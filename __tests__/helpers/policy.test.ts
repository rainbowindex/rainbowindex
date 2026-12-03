import { describe, expect, it } from "vitest";
import { copiesIn, ruleFailures } from "./policy.js";

const hit = (where: string, text?: string, line?: number) => ({ where, text, line });

describe("ruleFailures", () => {
	it("passes when every hit is allowed or counted exactly", () => {
		expect(
			ruleFailures([hit("a.ts", "x = 1"), hit("b.ts", "y"), hit("b.ts", "z")], {
				allowed: [{ where: "a.ts", text: "x =", why: "the owner" }],
				pending: [{ where: "b.ts", count: 2, to: "the owner" }],
			}),
		).toEqual({ unexpected: [], recount: [], stale: [] });
	});

	it("reports a hit no entry covers, with its line", () => {
		expect(ruleFailures([hit("c.ts", "w", 7)]).unexpected).toEqual(["c.ts:7: w"]);
	});

	it("allows every hit at a place when the entry names no text", () => {
		const { unexpected } = ruleFailures([hit("a.ts", "one"), hit("a.ts", "two")], {
			allowed: [{ where: "a.ts", why: "all of it" }],
		});
		expect(unexpected).toEqual([]);
	});

	it("reports a pending count that moved either way", () => {
		const pending = [{ where: "b.ts", count: 2, to: "the owner" }];
		expect(ruleFailures([hit("b.ts", "y", 3)], { pending }).recount).toEqual([
			"b.ts: 1 found, 2 pending (to the owner) — lower the count",
		]);
		expect(
			ruleFailures([hit("b.ts", "y", 3), hit("b.ts", "z", 4), hit("b.ts", "w", 9)], { pending })
				.recount,
		).toEqual([
			"b.ts: 3 found, 2 pending (to the owner) — move the new one (line 3, 4, 9) instead",
		]);
		expect(ruleFailures([], { pending }).recount).toEqual([
			"b.ts: 0 found, 2 pending (to the owner) — lower the count",
		]);
	});

	it("reports an allowed entry that matches nothing", () => {
		expect(
			ruleFailures([hit("a.ts", "x")], { allowed: [{ where: "a.ts", text: "gone", why: "old" }] })
				.stale,
		).toEqual(["a.ts: gone (old)"]);
	});

	it("does not count an allowed hit against its place's pending count", () => {
		const { recount } = ruleFailures([hit("a.ts", "keep"), hit("a.ts", "move")], {
			allowed: [{ where: "a.ts", text: "keep", why: "stands" }],
			pending: [{ where: "a.ts", count: 1, to: "the owner" }],
		});
		expect(recount).toEqual([]);
	});

	it("refuses a place pending twice, or a count below one", () => {
		const twice = [
			{ where: "a.ts", count: 1, to: "x" },
			{ where: "a.ts", count: 2, to: "x" },
		];
		expect(() => ruleFailures([], { pending: twice })).toThrow(/twice/);
		expect(() => ruleFailures([], { pending: [{ where: "a.ts", count: 0, to: "x" }] })).toThrow(
			/at least 1/,
		);
	});
});

describe("copiesIn", () => {
	const KEEP = ["(fonts)", "=> fonts"].join(" ");
	const text = [
		"// '@import \"x\";' in a comment is no copy",
		"const a = '@import \"x\";\\n.panel {}';",
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the line is a module's source, template and all.
		'const b = `@import "x";\\n${a}`;',
		"const exact = '@import \"x\";';",
		"vi.spyOn(console, 'warn');",
		"other.spyOn(console);",
		"const t = readTheme(css).theme;",
		"function themeOf() {}",
		"const { themeOf: renamed, codes } = x;",
		// Built, so this suite's own line holds no copy of the font-resolver shape.
		`const keep = ${KEEP}; const again = ${KEEP};`,
		'import { a as b } from "./a.js";',
		'const { a } = await import("./a.js");',
	].join("\n");
	const at = (shape: Parameters<typeof copiesIn>[0]) =>
		copiesIn(shape, text, "suite.ts").map(({ line }) => line);

	it("finds a written string that contains the text, a template head included", () => {
		expect(at({ literal: '@import "x"' })).toEqual([2, 3, 4]);
		expect(at({ literal: '@import "x";', match: "equals" })).toEqual([4]);
	});

	it("finds a call by its name, a dotted callee's last name, or a pattern, and its arguments", () => {
		expect(at({ call: "spyOn" })).toEqual([5, 6]);
		expect(at({ call: "vi.spyOn", args: (args) => args[0] === "console" })).toEqual([5]);
		expect(at({ call: /^readTheme$/ })).toEqual([7]);
	});

	it("finds a member access by how it ends, or a pattern", () => {
		expect(at({ member: /^readTheme\(.*\)\.theme$/ })).toEqual([7]);
		expect(at({ member: "theme" })).toEqual([7]);
	});

	it("finds a binding declared under a name, destructured ones by their local name", () => {
		expect(at({ declares: "themeOf" })).toEqual([8]);
		expect(at({ declares: "renamed" })).toEqual([9]);
	});

	it("finds an import that reads a name, by the exporting module's own name", () => {
		expect(at({ imports: "a" })).toEqual([11, 12]);
		expect(at({ imports: /^b$/ })).toEqual([]);
	});

	it("finds each match of a pattern on a line of code", () => {
		expect(at({ code: /\(fonts\) => fonts/ })).toEqual([10, 10]);
		expect(at({ code: /in a comment/ })).toEqual([]);
	});
});
