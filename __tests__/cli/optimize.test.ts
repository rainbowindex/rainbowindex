/**
 * The optimize pass (src/cli/optimize.ts): a failure reads as the pass's own,
 * with no path from the machine that ran it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { freshImport } from "../helpers/fs/modules.js";

describe("optimizeCSS", () => {
	afterEach(() => {
		vi.doUnmock("lightningcss");
	});

	it("reports a transformer's own error with the paths in it hidden", async () => {
		const { optimizeCSS } = await freshImport(() => {
			vi.doMock("lightningcss", () => ({
				transform: () => {
					throw new Error("failed to read /Users/dorian/Desktop/trying/secret/file.css");
				},
			}));
			return import("../../src/cli/optimize.js");
		});
		expect(() => optimizeCSS(".x{color:red}")).toThrow(/CSS optimization failed: .*<path>/);
	});
});
