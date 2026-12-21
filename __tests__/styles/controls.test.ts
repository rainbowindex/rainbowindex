/**
 * The controls every theme imports (src/styles/controls.css), whole: each
 * `@utility` its sections declare compiles, applied to a part of its own after
 * the default theme, with nothing to report. The utilities are read from the
 * controls' own blocks, so a utility added there is checked by being added;
 * what each binds is its section's suite, under `controls/`.
 */

import { describe, expect, it } from "vitest";
import { compileAfterTheme } from "../helpers/engine/shipped-styles.js";
import { SHARED } from "./controls/reader.js";

describe("every utility of the controls", () => {
	const UTILITIES = SHARED.customUtilities.map(({ name }) => name);

	it("is read from the controls the theme imports", () => {
		expect(UTILITIES).toContain("field-control");
	});

	it.each(UTILITIES)("%s compiles with no warning", async (utility) => {
		// Its own compile, for the warnings: a colour a nested state reads must
		// not be measured as text for RI-1106, and every class it applies has to
		// resolve against the theme alone. The one warning, that no sources were
		// scanned (RI-1401), is this test's own setup, not the utility's.
		const { codes, warnings } = await compileAfterTheme(`.part { @a ${utility}; }`);
		expect(codes, warnings.join("\n")).toEqual(["RI-1401"]);
	});
});
