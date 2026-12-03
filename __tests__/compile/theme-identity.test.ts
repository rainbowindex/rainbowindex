/**
 * One text, one theme: the identity contract every theme-keyed cache rests on
 * (compile/analyze.ts, above `analyzeProjectCSSMemo`). An entry's compile and a
 * module that references the same text — the entry's own inlined CSS, most of
 * the time — must hold the same object, whichever asked first.
 */

import { describe, expect, it } from "vitest";
import { analyzeEntryMemo, referencedThemeOf } from "../../src/compile/analyze.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";

/** The theme an entry's build compiles against: its analysis through the entry memo, as `compileEntry` reads it. */
const entryTheme = (css: string) => analyzeEntryMemo(stylesheetOf(css, undefined, null)).theme;

describe("a text's theme", () => {
	it("is the entry's object when a module references it after the entry compiled", () => {
		const css = `${BRAND_COLOR}/* entry first */`;
		expect(referencedThemeOf(css)).toBe(entryTheme(css));
	});

	it("is the module's object when the entry compiles after a module referenced it", () => {
		const css = `${BRAND_COLOR}/* module first */`;
		const referenced = referencedThemeOf(css);
		expect(entryTheme(css)).toBe(referenced);
	});

	it("stays the entry's while modules reference other texts", () => {
		const entry = `${BRAND_COLOR}/* the entry */`;
		const theme = entryTheme(entry);
		for (let i = 0; i < 20; i++) referencedThemeOf(`${BRAND_COLOR}/* module ${i} */`);
		expect(entryTheme(entry)).toBe(theme);
	});
});
