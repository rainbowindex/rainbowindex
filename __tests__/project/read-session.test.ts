/**
 * A read session (src/project/read-session.ts): one span of reading — a
 * PostCSS pass, one entry lookup — and the one owner of what it read. What is
 * counted here is what proves the reads are shared: how often the resolver is
 * asked, and which stylesheet comes back for a text already read.
 */

import { describe, expect, it } from "vitest";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { readSession } from "../../src/project/read-session.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { stylesheetOf, wholeStylesheet } from "../../src/project/stylesheet.js";
import { messagesOf } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { memoryTree } from "../helpers/memory-tree.js";

const declared = { key: "@/*", declaredIn: "/p/tsconfig.json", files: ["/p/src/gone.css"] };

/** A resolver that gives a reason for each miss, by specifier. */
const reasons: ImportResolver = (specifier) => {
	if (specifier === "./big.css")
		return { reason: "too-large", path: "/p/big.css", bytes: 6_291_456 };
	if (specifier === "@/gone.css") return { reason: "alias", matches: [declared] };
	return { reason: "missing" };
};

/** `resolve`, with how often each `from\0specifier` was asked of it. */
function counted(resolve: ImportResolver) {
	const asked = new Map<string, number>();
	const counting: ImportResolver = (specifier, from) => {
		const key = `${from ?? ""}\0${specifier}`;
		asked.set(key, (asked.get(key) ?? 0) + 1);
		return resolve(specifier, from);
	};
	return { counting, asked, total: () => [...asked.values()].reduce((a, b) => a + b, 0) };
}

const tree = memoryTree(
	{
		"/p/src/tokens.css": BRAND_COLOR,
		"/p/src/parts.css": '@import "./tokens.css";\n',
	},
	{ root: "/p" },
);

describe("a read session", () => {
	it("asks each specifier from each importer once, and keeps the reasons it was given", () => {
		const { counting, total } = counted(reasons);
		const session = readSession(counting, stylesheetOf);
		const said = () =>
			messagesOf(
				inlineDirectiveImports('@import "./big.css";\n@import "@/gone.css";', {
					resolve: session.imports,
					from: "/p/index.css",
				}),
			);
		const first = said();
		expect(first[0]).toMatch(/is 6 MB, over the 5 MB/);
		expect(first[1]).toMatch(/the alias "@\/\*", declared in "\/p\/tsconfig\.json"/);
		expect(said()).toEqual(first);
		expect(total()).toBe(2);
	});

	it("holds one stylesheet for each path and text, and reads a file two of them reach once", () => {
		const { counting, asked } = counted(tree.resolve);
		const session = readSession(counting, stylesheetOf);
		const css = '@import "./parts.css";\n';
		const sheet = session.sheet(css, "/p/src/app.css");
		expect(session.sheet(css, "/p/src/app.css")).toBe(sheet);
		expect(session.sheet(css, "/p/src/other.css")).not.toBe(sheet);
		expect(session.sheet(`${css}\n`, "/p/src/app.css")).not.toBe(sheet);

		expect(sheet.inlined.files).toEqual(["/p/src/parts.css", "/p/src/tokens.css"]);
		expect(session.sheet(css, "/p/src/other.css").inlined.files).toEqual(sheet.inlined.files);
		// Each importer's `@import` once: parts.css's own, reached from both, too.
		expect(asked.get("/p/src/parts.css\0./tokens.css")).toBe(1);
		expect(asked.get("/p/src/app.css\0./parts.css")).toBe(1);
	});

	it("reads a pass's stylesheet on first use, and a lookup's whole now", () => {
		const css = '@import "./parts.css";\n';
		const pass = counted(tree.resolve);
		const passSheet = readSession(pass.counting, stylesheetOf).sheet(css, "/p/src/app.css");
		expect(pass.total(), "nothing asked yet").toBe(0);
		expect(passSheet.relation.imported).toEqual(["/p/src/parts.css", "/p/src/tokens.css"]);
		expect(pass.total()).toBe(2);

		const lookup = counted(tree.resolve);
		const lookupSheet = readSession(lookup.counting, wholeStylesheet).sheet(css, "/p/src/app.css");
		expect(lookup.total(), "read as it is met").toBe(2);
		expect(Object.isFrozen(lookupSheet)).toBe(true);
		expect(lookupSheet.relation).toEqual(passSheet.relation);
	});

	it("reads a settling `@reference`'s imports whole in a lookup, though its relation reads none", () => {
		const css =
			'@reference "./tokens.css";\n@import "./parts.css";\n.b {\n\t@apply bg-brand-500;\n}\n';
		const lookup = counted(tree.resolve);
		const sheet = readSession(lookup.counting, wholeStylesheet).sheet(css, "/p/src/b.css");
		expect(sheet.relation.declares).toBe(false);
		expect(sheet.relation.imported).toEqual([]);
		expect(sheet.inlined.files).toEqual(["/p/src/parts.css", "/p/src/tokens.css"]);
		expect(lookup.total()).toBe(2);
	});

	it("adopts a stylesheet another span read, unless it already holds one for that path and text", () => {
		const entry = wholeStylesheet(BRAND_COLOR, "/p/src/index.css", tree.resolve);
		const session = readSession(tree.resolve, stylesheetOf);
		session.adopt(entry);
		expect(session.sheet(BRAND_COLOR, "/p/src/index.css")).toBe(entry);

		const own = readSession(tree.resolve, stylesheetOf);
		const read = own.sheet(BRAND_COLOR, "/p/src/index.css");
		own.adopt(entry);
		expect(own.sheet(BRAND_COLOR, "/p/src/index.css")).toBe(read);
	});
});
