/**
 * The resolver (src/project/resolver.ts): one shape for a host and for the
 * compiler, which answers the file or why there is none — or `null`, read as
 * nothing there in one place, `lookUpImport`.
 */

import { describe, expect, it } from "vitest";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { MISSING } from "../../src/project/file-miss.js";
import { type ImportResolver, lookUpImport } from "../../src/project/resolver.js";
import { messagesOf } from "../helpers/diagnostics.js";

const declared = { key: "@/*", declaredIn: "/p/tsconfig.json", files: ["/p/src/gone.css"] };

/** A resolver that gives every reason there is, by specifier. */
const lookup: ImportResolver = (specifier) => {
	if (specifier === "./big.css")
		return { reason: "too-large", path: "/p/big.css", bytes: 6_291_456 };
	if (specifier === "./locked.css") {
		return { reason: "unreadable", path: "/p/locked.css", message: "EACCES: permission denied" };
	}
	if (specifier === "@/gone.css") return { reason: "alias", matches: [declared] };
	return specifier === "./a.css" ? { path: "/p/a.css", content: ".a {}" } : { reason: "missing" };
};

describe("one resolver shape", () => {
	it("reads every reason a resolver answers with, and a `null` as nothing there", () => {
		for (const specifier of ["./big.css", "./locked.css", "@/gone.css", "./a.css", "./x.css"]) {
			expect(lookUpImport(lookup, specifier, "/p/index.css")).toEqual(
				lookup(specifier, "/p/index.css"),
			);
		}
		expect(lookUpImport(() => null, "./x.css", "/p/index.css")).toEqual(MISSING);
	});

	it("reads the aliases a host's own resolver answers with, the documented form", () => {
		const resolve: ImportResolver = () => ({ reason: "alias", matches: [declared] });
		const read = inlineDirectiveImports('@import "@/gone.css";', { resolve, from: "/p/index.css" });
		expect(read.unreadImports).toEqual([{ specifier: "@/gone.css", aliases: [declared] }]);
		expect(messagesOf(read)[0]).toContain('the alias "@/*", declared in "/p/tsconfig.json"');
	});
});
