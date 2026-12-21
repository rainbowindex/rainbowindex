/**
 * The differences from Tailwind that `rainbowindex/tailwind.css` lists in its
 * header (scripts/preset/differences.mjs), held to what the engine compiles:
 * every class a difference names, with the preset or without it, emits what
 * the difference says it does. The header ships in every build that imports
 * the preset, so a difference that closes or changes fails here first.
 */

import { describe, expect, it } from "vitest";
import { DIFFERENCES } from "../../scripts/preset/differences.mjs";
import { presetTheme } from "../helpers/engine/shipped-styles.js";
import { compileClasses } from "../helpers/engine/rules.js";
import { entry } from "../helpers/fs/test-project.js";
import { themeOf } from "../helpers/engine/theme.js";

describe("each difference from Tailwind the preset's header lists", () => {
	for (const { says, examples } of DIFFERENCES) {
		const [lead] = says;
		describe(typeof lead === "string" ? lead.slice(0, lead.indexOf(".") + 1) : lead.code, () => {
			for (const { class: name, emits, lacks = [], with: extra = "", preset = true } of examples) {
				const under = `${extra === "" ? "" : ` under ${extra}`}${preset ? "" : ", without the preset"}`;
				it(`${name}${under}`, () => {
					const theme = preset ? presetTheme(extra) : themeOf(entry(extra));
					const { css, rules, codes } = compileClasses([name], theme);
					expect(codes).toEqual([]);
					if (emits.length === 0) expect(rules).toEqual([]);
					for (const text of emits) expect(css).toContain(text);
					for (const text of lacks) expect(css).not.toContain(text);
				});
			}
		});
	}
});
