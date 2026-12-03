/**
 * The parsed-body cache: one tree per custom utility object (custom-index.ts
 * `parsedBody`), read by the resolution and by the theme snapshot's root-info
 * extraction. The tree is shared and deep-frozen, so its readers hand out what
 * they hold; the tests here count the parses.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseRuleBody } from "../../../src/css/rule-body.js";
import { createThemeSnapshot } from "../../../src/engine/theme-snapshot.js";
import { parsedBody } from "../../../src/utilities/custom-index.js";
import { resolveClass } from "../../helpers/resolve.js";
import { themeOf } from "../../helpers/theme.js";

// The real parser, watched: custom-index.ts is its one caller in src/.
vi.mock("../../../src/css/rule-body.js", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../../../src/css/rule-body.js")>();
	return { ...actual, parseRuleBody: vi.fn(actual.parseRuleBody) };
});

/** How many times a body was parsed since the test began. */
const parsesOf = (body: string) =>
	vi.mocked(parseRuleBody).mock.calls.filter(([parsed]) => parsed === body).length;

beforeEach(() => {
	vi.mocked(parseRuleBody).mockClear();
});

describe("a custom utility's parsed body", () => {
	it("is parsed once for every resolution and root-info read of the utility", () => {
		const body = "background: red; @apply px-8; &:hover { color: blue; }";
		const theme = themeOf(`@utility card { ${body} }`);
		const [card] = theme.customUtilities;
		// card / hover:card / md:card each resolve the bare utility.
		const results = [1, 2, 3].map(() => resolveClass("card", theme).result);
		createThemeSnapshot(theme);
		expect(parsesOf(card.body)).toBe(1);

		for (const result of results) {
			expect(result).toEqual({
				declarations: [
					{ property: "background", value: "red" },
					{ property: "padding-inline", value: "calc(8 * var(--spacing))" },
				],
				nested: [
					{ selector: "&:hover", declarations: [{ property: "color", value: "blue" }], nested: [] },
				],
			});
		}
		// Every resolution emits the tree's own declaration object.
		const [first] = parsedBody(card).statements;
		expect(first.kind === "declaration" && first.declaration).toBe(results[0]?.declarations[0]);
		expect(results[1]?.declarations[0]).toBe(results[0]?.declarations[0]);
		// Shared, so frozen all the way down: a reader that wrote to it would throw.
		expect(Object.isFrozen(first)).toBe(true);
		expect(Object.isFrozen(first.kind === "declaration" && first.declaration)).toBe(true);
	});

	it("is parsed afresh for a rebuilt theme whose body changed", () => {
		expect(resolveClass("card", themeOf("@utility card { color: red; }")).decls).toEqual({
			color: "red",
		});
		// A watch rebuild: the same name, an edited body, a fresh theme.
		expect(resolveClass("card", themeOf("@utility card { color: blue; }")).decls).toEqual({
			color: "blue",
		});
		expect(
			createThemeSnapshot(themeOf("@utility card { color: blue; }")).customStaticProps.card,
		).toEqual({ kind: "props", props: ["color"] });
	});
});
