/**
 * What asking a stylesheet's kind costs (`isEntry`, project/entry-kind.ts),
 * which the entry lookup pays for each candidate and an editor host for each
 * open stylesheet. What the kind is is the entry model's to pin
 * (entry-model.test.ts, entry-lookup.test.ts); this is the price: a read only
 * where the answer depends on one.
 */

import { describe, expect, test } from "vitest";
import { hasEntryActivation } from "../../src/directives/activation.js";
import { isEntry } from "../../src/project/entry-kind.js";
import type { ImportResolver } from "../../src/project/resolver.js";
import { stylesheetOf } from "../../src/project/stylesheet.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { memoryTree } from "../helpers/memory-tree.js";
import { ACTIVATE } from "../helpers/test-project.js";

/** Whether the compiler builds a stylesheet *for* `css`, its imports read through `resolve`, with no entry known. */
const builtFor = (css: string, resolve: ImportResolver, from?: string): boolean =>
	isEntry(stylesheetOf(css, from, resolve), null);

describe("a stylesheet's kind", () => {
	test("costs a read only where the answer depends on one", () => {
		// A theme kept in partials makes the file that imports them the entry,
		// which only the resolver can say…
		const authored = '@import "./tokens.css";\n.btn {\n\t@apply px-4;\n}\n';
		const tree = memoryTree({ "/p/src/tokens.css": BRAND_COLOR }, { root: "/p" });
		expect(hasEntryActivation(authored)).toBe(false);
		expect(builtFor(authored, tree.resolve, "/p/src/app.css")).toBe(true);
		expect(builtFor(authored, () => null, "/p/src/app.css")).toBe(false);

		// …so a host pays a read only where the answer depends on one: never for
		// the documented entry, and never for a stylesheet that imports nothing.
		let reads = 0;
		const counting: ImportResolver = (specifier, from) => {
			reads++;
			return tree.resolve(specifier, from);
		};
		expect(builtFor(ACTIVATE, counting)).toBe(true);
		expect(builtFor(".plain {\n\tcolor: red;\n}\n", counting)).toBe(false);
		expect(reads).toBe(0);
	});
});
