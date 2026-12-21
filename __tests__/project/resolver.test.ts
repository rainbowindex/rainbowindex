/**
 * The resolver (src/project/resolver.ts): one shape for a host and for the
 * compiler, which answers the file or why there is none — or `null`, read as
 * nothing there in one place, `lookUpImport`.
 */

import { describe, expect, it } from "vitest";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { MISSING } from "../../src/project/file-miss.js";
import { lookUpImport } from "../../src/project/resolver.js";
import { messagesOf } from "../helpers/kit/diagnostics.js";
import { DECLARED_ALIAS, MISS_REASONS } from "./miss-reasons.js";

describe("one resolver shape", () => {
	it("reads every reason a resolver answers with, and a `null` as nothing there", () => {
		for (const specifier of ["./big.css", "./locked.css", "@/gone.css", "./a.css", "./x.css"]) {
			expect(lookUpImport(MISS_REASONS, specifier, "/p/index.css")).toEqual(
				MISS_REASONS(specifier, "/p/index.css"),
			);
		}
		expect(lookUpImport(() => null, "./x.css", "/p/index.css")).toEqual(MISSING);
	});

	it("reads the aliases a host's own resolver answers with, the documented form", () => {
		const read = inlineDirectiveImports('@import "@/gone.css";', {
			resolve: MISS_REASONS,
			from: "/p/index.css",
		});
		expect(read.unreadImports).toEqual([{ specifier: "@/gone.css", aliases: [DECLARED_ALIAS] }]);
		expect(messagesOf(read)[0]).toContain('the alias "@/*", declared in "/p/tsconfig.json"');
	});
});
