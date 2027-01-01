/**
 * `renderStylesheet` — the stylesheet renderer an editor session's `render()`
 * runs (compile/render.ts).
 *
 * The claim worth testing is parity, not "it produced some CSS": this is the
 * production compile and assembly with two steps removed, so anything a
 * project does that touches neither font resolution nor `@apply` must come
 * out byte-identical to `compileProject`. That is what makes a playground an
 * honest preview rather than an approximation, so parity is asked of the
 * session's own `render()`, wired as an editor wires it, and the rest of the
 * renderer of `renderStylesheet` itself.
 */

import { describe, expect, test } from "vitest";
import { renderStylesheet } from "../../src/compile/render.js";
import { createEditorSession } from "../../src/editor/session.js";
import {
	atRules,
	declarationsOf,
	readRules,
	rootVariables,
	rulesFor,
} from "../helpers/engine/compiled-css.js";
import { parseError } from "../helpers/kit/css-parse.js";
import { codesOf, withCode } from "../helpers/kit/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixtures/fixture-css.js";
import { expectInOrder } from "../helpers/kit/order.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { themeOf } from "../helpers/engine/theme.js";

const THEME_CSS = `
@color { brand: 0.18 330; ink: oklch(0.2 0.02 260); }
@text { lg: 1.125rem, 1.5; }
@rounded { card: 0.75rem; }
`;

describe("renderStylesheet", () => {
	test("matches compileProject byte for byte", async () => {
		const classNames = ["flex", "bg-brand-500", "text-lg", "rounded-card", "hover:text-ink"];
		const rendered = createEditorSession({ css: THEME_CSS }).render(classNames);
		expect(rendered.css).toBe((await compileStylesheet(THEME_CSS, classNames)).css);
	});

	test("matches compileProject when the project has CSS of its own", async () => {
		const css = `${THEME_CSS}\n.hero { color: var(--color-ink); padding: --spacing(4); }`;
		const classNames = ["flex"];
		const rendered = createEditorSession({ css }).render(classNames);
		expect(rendered.css).toBe((await compileStylesheet(css, classNames)).css);
		// The two things the userCSS pass is for: the `--spacing()` call was
		// compiled, and the token the rule names survived pruning.
		expect(declarationsOf(rendered.userCSS, ".hero").padding).toBe("calc(4 * var(--spacing))");
		expect(rootVariables(rendered.css)).toHaveProperty("--color-ink");
	});

	test("generated sections come first, the project's own CSS last", () => {
		const theme = themeOf(THEME_CSS);
		const rendered = renderStylesheet(theme, ["flex"], { userCSS: ".hero { color: red; }" });
		expect(readRules(rendered.css).at(-1)?.selector).toBe(".hero");
		expectInOrder(rendered.css, [".flex {", ".hero {"]);
		expect(rulesFor(rendered.sections.join("\n"), "hero")).toEqual([]);
	});

	test("the project's leading statements stay above the generated sections", async () => {
		// Below a rule a browser drops an `@import` and a `@namespace`, and below a
		// `@namespace` it drops an `@import`, so the font's goes between the two.
		const css = `@charset "utf-8";\n@layer reset;\n@import url("https://x.example/a.css");\n@namespace svg url(http://s.example);\n@font { sans: "Inter" from google; }\n.hero { color: red; }`;
		const rendered = createEditorSession({ css }).render(["flex", "font-sans"]);
		expectInOrder(rendered.css, [
			"@charset",
			"@layer reset;",
			"https://x.example/a.css",
			"fonts.googleapis.com",
			"@namespace",
			":root {",
			".flex {",
			".hero {",
		]);
		expect(parseError(rendered.css)).toBeNull();
		expect(rendered.css).toBe((await compileStylesheet(css, ["flex", "font-sans"])).css);
		expect(rendered.userCSS).toContain("@charset");
	});

	test("reports compile warnings with their codes", () => {
		const theme = themeOf(THEME_CSS);
		const rendered = renderStylesheet(theme, ["flurb:flex"]);
		expect(withCode(rendered, "RI-1004")).toEqual([expect.stringContaining('"flurb"')]);
	});

	test("authoredClassNames gates the warnings that are only for hand-written classes", () => {
		const theme = themeOf(THEME_CSS);
		const scanned = renderStylesheet(theme, ["xyzunknown-[notavalue]"], {
			authoredClassNames: new Set(),
		});
		const written = renderStylesheet(theme, ["xyzunknown-[notavalue]"]);
		expect(codesOf(scanned)).toEqual([]);
		expect(codesOf(written)).toEqual(["RI-1002"]);
	});

	test("is pure: two themes rendered in either order give the same answer", () => {
		const a = themeOf(BRAND_COLOR);
		const b = themeOf(`@color { brand: 0.12 90; }`);
		const first = renderStylesheet(a, ["bg-brand-500"]).css;
		const second = renderStylesheet(b, ["bg-brand-500"]).css;
		expect(renderStylesheet(a, ["bg-brand-500"]).css).toBe(first);
		expect(first).not.toBe(second);
	});

	test("a google font slot still emits its @import and its variable", () => {
		// Font *resolution* is the IO this renderer skips; emission is not.
		const theme = themeOf(`@font { sans: "Inter" from google; weight: 400 700; }`);
		const rendered = renderStylesheet(theme, ["font-sans"]);
		expect(atRules(rendered.css, "import").map(({ params }) => params)).toEqual([
			expect.stringContaining("fonts.googleapis.com"),
		]);
		expect(rootVariables(rendered.css)).toHaveProperty("--font-sans");
	});

	test("an @apply in the user's CSS passes through untouched", () => {
		// Documented: the rewrite is PostCSS's job. Passing through beats
		// silently dropping the rule.
		const theme = themeOf(THEME_CSS);
		const rendered = renderStylesheet(theme, ["flex"], { userCSS: ".btn { @apply flex; }" });
		expect(atRules(rendered.css, "apply").map(({ params }) => params)).toEqual(["flex"]);
	});
});
