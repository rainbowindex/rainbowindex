/**
 * A named entry that replaces a built-in class (directives/builtin-shadowing.ts,
 * RI-1124): `@rounded { full: … }` takes `rounded-full` over, which is worth
 * saying — unless the entry is a token the built-in class already reads, which
 * is ordinary theming.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { readTheme } from "../helpers/engine/theme.js";

/** The RI-1124 warnings reading `css` raises. */
const shadowing = (css: string): string[] => withCode(readTheme(css), "RI-1124");

describe("RI-1124", () => {
	it.each([
		["@rounded { full: 30px; }", "rounded-full"],
		["@shadow { none: 0 0 9px lime; }", "shadow-none"],
		["@blur { none: 7px; }", "blur-none"],
		["@z { auto: 42; }", "z-auto"],
		["@duration { initial: 5s; }", "duration-initial"],
		["@ease { linear: steps(3); }", "ease-linear"],
		["@color { transparent: #fff; }", "bg-transparent"],
	])("is raised once for %s, naming %s", (css, shadowed) => {
		expect(shadowing(css)).toEqual([expect.stringContaining(`"${shadowed}"`)]);
	});

	it("says the built-in still wins when the clash crosses families", () => {
		// `blur-in` is an enter-animation utility that only shares the `blur-`
		// prefix, so `@blur { in: … }` cannot take that class.
		expect(shadowing("@blur { in: 3px; }")).toEqual([
			expect.stringMatching(/still wins.*never applies|never applies.*still wins/),
		]);
	});

	it.each([
		["a name that is not built in", "@rounded { roof: 24px; }\n@shadow { glow: 0 0 2px red; }"],
		// The palette is the one scale that ships tokens, and `red` is one of
		// them — replacing it is ordinary theming, not a built-in takeover.
		["a shipped token replaced", "@color { red: #f00; }"],
		["a default the stylesheet never wrote", "@blur { soft: 3px; }"],
		// `bg-paper` is `background-color: var(--color-paper)` either way, so a
		// later `@color { paper: … }` reaches it — theming.md's "redeclare a token
		// after the import, later blocks win". Comparing declarations, which are
		// identical on both sides, told the author their value never applied.
		[
			"paper, whose built-in class reads the variable the entry declares",
			"@color { paper: oklch(0.15 0 0); }",
		],
		["ink, likewise", "@color { ink: oklch(0.15 0 0); }"],
	])("is not raised for %s", (_case, css) => {
		expect(readTheme(css).codes).toEqual([]);
	});

	it("reads the names a directive declared, written as a nested entry or as a declaration", () => {
		// The check read its names from each body again, and only the `key:`
		// entries — so the nested form, the canonical one, was never checked.
		const flat = readTheme("@color { white: #fff; }");
		expect(flat.codes).toEqual(["RI-1124"]);
		expect(readTheme("@color { white { value: #fff; } }").warnings).toEqual(flat.warnings);
	});
});
