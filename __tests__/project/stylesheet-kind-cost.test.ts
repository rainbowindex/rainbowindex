/**
 * What asking a stylesheet's kind costs (`isEntry`, project/entry-kind.ts),
 * which the entry lookup pays for each candidate and an editor host for each
 * open stylesheet. What the kind is, is the entry model's to pin; this is
 * the price: a read only where the answer depends on one.
 */

import { describe, expect, test } from "vitest";
import { hasEntryActivation } from "../../src/directives/activation.js";
import { isEntry } from "../../src/project/entry-kind.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { memoryTree } from "../helpers/fs/memory-tree.js";
import { entry } from "../helpers/fs/test-project.js";

/** Whether the compiler builds a stylesheet *for* `css`, its imports read through `resolve`, with no entry known. */
const builtFor = (css: string, resolve: ImportResolver, from?: string): boolean =>
	isEntry(stylesheetOf(css, from, resolve), null);

describe("a stylesheet's kind", () => {
	test("costs a read only where the answer depends on one", () => {
		// A theme kept in partials makes the file that imports them the entry,
		// which only the resolver can say…
		const authored = '@import "./tokens.css";\n.btn {\n\t@apply px-4;\n}\n';
		const tokens = () => memoryTree({ "/p/src/tokens.css": BRAND_COLOR }, { root: "/p" });
		expect(hasEntryActivation(authored)).toBe(false);
		expect(builtFor(authored, tokens().resolve, "/p/src/app.css")).toBe(true);
		expect(builtFor(authored, () => null, "/p/src/app.css")).toBe(false);

		// …so a host pays a read only where the answer depends on one: never for
		// the documented entry, and never for a stylesheet that imports nothing.
		const host = tokens();
		expect(builtFor(entry(), host.resolve)).toBe(true);
		expect(builtFor(".plain {\n\tcolor: red;\n}\n", host.resolve)).toBe(false);
		expect(host.asked).toEqual([]);
	});
});
