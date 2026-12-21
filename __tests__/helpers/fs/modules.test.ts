import { describe, expect, it } from "vitest";
import { freshImport } from "./modules.js";

describe("freshImport", () => {
	it("loads a module from a reset graph, with the environment stubbed for the load", async () => {
		const first = await freshImport(() => import("../fixtures/fixture-css.js"));
		const second = await freshImport(() => import("../fixtures/fixture-css.js"), {
			env: { RI_FRESH_IMPORT_PROBE: "on" },
		});
		expect(second).not.toBe(first);
		expect(process.env.RI_FRESH_IMPORT_PROBE).toBe("on");
	});

	it("leaves no stub behind once the test that made it finished", () => {
		expect(process.env.RI_FRESH_IMPORT_PROBE).toBeUndefined();
	});
});
