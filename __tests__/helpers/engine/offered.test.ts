import { describe, expect, it } from "vitest";
import { enumerateClassNames } from "../../../src/utilities/enumerate.js";
import { offered } from "./offered.js";
import { shippedDefaults, themeOf } from "./theme.js";

const CARD = "@utility card { padding: 1rem; }";

describe("offered", () => {
	it("is the theme's enumeration, each class by name, and the names", () => {
		const { classes, templates, byName, names } = offered();
		const { classes: enumerated, templates: open } = enumerateClassNames(shippedDefaults());
		expect([classes, templates]).toEqual([enumerated, open]);
		expect(byName.get("p-4")?.name).toBe("p-4");
		expect(names.has("p-4")).toBe(true);
		expect(names.size).toBe(classes.length);
	});

	it("is read once per theme, and once per stylesheet", () => {
		expect(offered("")).toBe(offered(shippedDefaults()));
		expect(offered(CARD)).toBe(offered(CARD));
		expect(offered(CARD).byName.get("card")?.kind).toBe("custom");
		const theme = themeOf(CARD);
		expect(offered(theme)).toBe(offered(theme));
		expect(offered(theme)).not.toBe(offered(CARD));
	});
});
