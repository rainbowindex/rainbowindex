import { describe, expect, it } from "vitest";
import { spanned, spanOf, spanText } from "./spans.js";

const CSS = "@color { a: 1; }\n@text { b: 2; }";

describe("spanned", () => {
	it("is the text a span covers, and nothing for no span", () => {
		expect(spanned(CSS, [0, 6])).toBe("@color");
		expect(spanned(CSS, null)).toBe("");
		expect(spanned(CSS, undefined)).toBe("");
	});

	it("reads a span carried as { start, end } as it reads the tuple", () => {
		expect(spanned(CSS, { start: 17, end: 22 })).toBe("@text");
		const candidate = { value: "@color", start: 0, end: 6 };
		expect(spanned(CSS, candidate)).toBe(candidate.value);
	});
});

describe("spanText", () => {
	it("is the text a diagnostic spans", () => {
		expect(spanText(CSS, { message: "m", span: [17, 22] })).toBe("@text");
	});

	it("throws for a diagnostic that is missing or has no span", () => {
		expect(() => spanText(CSS, undefined)).toThrow(/no such diagnostic/);
		expect(() => spanText(CSS, { message: "said", span: null })).toThrow(/"said" has no span/);
	});
});

describe("spanOf", () => {
	it("is where a text is, end exclusive", () => {
		expect(spanOf(CSS, "a: 1;")).toEqual([9, 14]);
		expect(spanned(CSS, spanOf(CSS, "@text"))).toBe("@text");
	});

	it("throws for a text that is not there, or is there twice", () => {
		expect(() => spanOf(CSS, "nope")).toThrow(/is not in the text/);
		expect(() => spanOf(CSS, " { ")).toThrow(/more than once/);
	});
});
