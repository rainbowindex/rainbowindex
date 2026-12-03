/**
 * What an `@import` specifier is, read from its text alone
 * (src/project/specifiers.ts): the project's own file a prelude names, and
 * whether a specifier is written the way an alias is.
 */

import { describe, expect, it } from "vitest";
import postcss from "postcss";
import { inputOf } from "../../src/integrations/postcss/decide.js";
import { inlinedTreeOf } from "../../src/integrations/postcss/tree.js";
import { aliasShape } from "../../src/project/specifiers.js";

/** The file the PostCSS plugin's tree inliner asks for, of `@import <prelude>;`, or null. */
function readLocalImport(prelude: string): string | null {
	const root = postcss.parse(`@import ${prelude};\n`, { from: "/p/src/index.css" });
	let asked: string | null = null;
	inlinedTreeOf(root, inputOf(root), (specifier) => {
		asked = specifier;
		return null;
	});
	return asked;
}

describe("the file an applying import names", () => {
	// The PostCSS plugin inlines an import into its output only when this names
	// a file, so it has to read a prelude exactly as the text inliner does.
	it.each([
		['"./card.css"', "./card.css"],
		["'../ui/card.css'", "../ui/card.css"],
		['url("./card.css")', "./card.css"],
		["url(./card.css)", "./card.css"],
		['"./card.css?v=1"', "./card.css"],
		['"/src/card.css"', "/src/card.css"],
	])("names the project's own file in %s", (prelude, target) => {
		expect(readLocalImport(prelude)).toBe(target);
	});

	it.each([
		['"./card.css" screen'],
		['"./card.css" layer(ui)'],
		['url("./card.css") supports(display: grid)'],
		['"pkg/card.css"'],
		['"rainbowindex"'],
		['"//cdn.example/a.css"'],
		['url("https://fonts.example/a.css")'],
	])("names nothing it may inline in %s", (prelude) => {
		expect(readLocalImport(prelude)).toBeNull();
	});
});

describe("aliasShape", () => {
	it.each(["@/x.css", "~/x.css", "#styles/x.css", "$lib/x.css", "@", "@scope", "~@/x.css"])(
		"%s is an alias",
		(specifier) => {
			expect(aliasShape(specifier)).toBe("alias");
		},
	);

	// A package's spelling, and a common alias's too.
	it.each(["@scope/pkg/x.css", "@styles/tokens.css", "~@scope/pkg/x.css"])(
		"%s may be either",
		(specifier) => {
			expect(aliasShape(specifier)).toBe("scoped");
		},
	);

	it.each(["pkg/x.css", "~pkg/x.css", "./x.css", "../x.css", "/x.css", "https://x.dev/a.css"])(
		"%s is not",
		(specifier) => {
			expect(aliasShape(specifier)).toBe("none");
		},
	);
});
