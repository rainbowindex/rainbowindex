/**
 * `styledClassNames` (editor/styled-classes.ts): the classes a stylesheet's own selectors
 * style, which the lint rules count as the author's rather than as unknown
 * utilities.
 */

import { describe, expect, it } from "vitest";
import { styledClassNames } from "../../src/editor/styled-classes.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";

const styled = (css: string): string[] => [...styledClassNames(css)].sort();

describe("styledClassNames", () => {
	it("reads class selectors, wherever the rule sits", () => {
		const css = [
			".card { border: 1px solid; }",
			"@media (min-width: 40rem) { .card-wide, .panel > .inner { display: grid; } }",
			"a.link:hover { color: red; }",
			".a .b { color: red; }",
		].join("\n");
		expect(styled(css)).toEqual(["a", "b", "card", "card-wide", "inner", "link", "panel"]);
	});

	it("reads selector text only, never a value, a string or a comment", () => {
		const css = [
			".icon { background: url(./sprite.svg); font-size: .5rem; }",
			'[data-state=".ghost"] { opacity: 0.5; }',
			"/* .commented { color: red; } */",
			".real { color: red; }",
		].join("\n");
		expect(styled(css)).toEqual(["icon", "real"]);
	});

	it.each([BRAND_COLOR, ""])("finds nothing in %j, which has no rule", (css) => {
		expect(styled(css)).toEqual([]);
	});

	it("reads a non-ASCII class name, which CSS reads too", () => {
		// `.ふわっ` is a selector CSS accepts, so a stylesheet that styles it has to
		// be seen to — otherwise the lint rules report the author's own class as an
		// unknown utility. A leading dash is a name's; a digit cannot open one.
		const css = [".ふわっ { opacity: 1; }", ".-ふわっ-2 .Ярлык { color: red; }"].join("\n");
		expect(styled(css)).toEqual(["-ふわっ-2", "Ярлык", "ふわっ"].sort());
		expect(styled(".2x { color: red; }")).toEqual([]);
	});
});
