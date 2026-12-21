/**
 * A read session (src/project/read-session.ts): one span of reading — a
 * PostCSS pass, one entry lookup — and the one owner of what it read. What is
 * counted here is what proves the reads are shared: how often the resolver is
 * asked, and which stylesheet comes back for a text already read.
 */

import { describe, expect, it, vi } from "vitest";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { readSession } from "../../src/project/read-session.js";
import { stylesheetOf, wholeStylesheet } from "../../src/project/stylesheet.js";
import { messagesOf } from "../helpers/kit/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { memoryTree } from "../helpers/fs/memory-tree.js";
import { MISS_REASONS } from "./miss-reasons.js";

/** A project whose `parts.css` imports its `tokens.css`, every `@import` its resolver is asked logged. */
const partsAndTokens = () =>
	memoryTree(
		{
			"/p/src/tokens.css": BRAND_COLOR,
			"/p/src/parts.css": '@import "./tokens.css";\n',
		},
		{ root: "/p" },
	);

describe("a read session", () => {
	it("asks each specifier from each importer once, and keeps the reasons it was given", () => {
		const resolve = vi.fn(MISS_REASONS);
		const session = readSession(resolve, stylesheetOf);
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
		expect(resolve).toHaveBeenCalledTimes(2);
	});

	it("holds one stylesheet for each path and text, and reads a file two of them reach once", () => {
		const tree = partsAndTokens();
		const session = readSession(tree.resolve, stylesheetOf);
		const css = '@import "./parts.css";\n';
		const sheet = session.sheet(css, "/p/src/app.css");
		expect(session.sheet(css, "/p/src/app.css")).toBe(sheet);
		expect(session.sheet(css, "/p/src/other.css")).not.toBe(sheet);
		expect(session.sheet(`${css}\n`, "/p/src/app.css")).not.toBe(sheet);

		expect(sheet.inlined.files).toEqual(["/p/src/parts.css", "/p/src/tokens.css"]);
		expect(session.sheet(css, "/p/src/other.css").inlined.files).toEqual(sheet.inlined.files);
		// Each importer's `@import` once: parts.css's own, reached from both, too.
		const from = (importer: string) => tree.asked.filter((ask) => ask.from === importer);
		expect(from("/p/src/parts.css")).toEqual([
			{ specifier: "./tokens.css", from: "/p/src/parts.css" },
		]);
		expect(from("/p/src/app.css")).toEqual([{ specifier: "./parts.css", from: "/p/src/app.css" }]);
	});

	it("reads a pass's stylesheet on first use, and a lookup's whole now", () => {
		const css = '@import "./parts.css";\n';
		const pass = partsAndTokens();
		const passSheet = readSession(pass.resolve, stylesheetOf).sheet(css, "/p/src/app.css");
		expect(pass.asked, "nothing asked yet").toEqual([]);
		expect(passSheet.relation.imported).toEqual(["/p/src/parts.css", "/p/src/tokens.css"]);
		expect(pass.asked).toHaveLength(2);

		const lookup = partsAndTokens();
		const lookupSheet = readSession(lookup.resolve, wholeStylesheet).sheet(css, "/p/src/app.css");
		expect(lookup.asked, "read as it is met").toHaveLength(2);
		expect(Object.isFrozen(lookupSheet)).toBe(true);
		expect(lookupSheet.relation).toEqual(passSheet.relation);
	});

	it("reads a settling `@reference`'s imports whole in a lookup, though its relation reads none", () => {
		const css =
			'@reference "./tokens.css";\n@import "./parts.css";\n.b {\n\t@apply bg-brand-500;\n}\n';
		const lookup = partsAndTokens();
		const sheet = readSession(lookup.resolve, wholeStylesheet).sheet(css, "/p/src/b.css");
		expect(sheet.relation.declares).toBe(false);
		expect(sheet.relation.imported).toEqual([]);
		expect(sheet.inlined.files).toEqual(["/p/src/parts.css", "/p/src/tokens.css"]);
		expect(lookup.asked).toHaveLength(2);
	});

	it("adopts a stylesheet another span read, unless it already holds one for that path and text", () => {
		const tree = partsAndTokens();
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
