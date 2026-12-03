/**
 * `renderStylesheet` — the stylesheet renderer an editor session's `render()`
 * runs (compile/render.ts).
 *
 * The claim worth testing is parity, not "it produced some CSS": this is the
 * production compile and assembly with two steps removed, so anything a
 * project does that touches neither font resolution nor `@apply` must come
 * out byte-identical to `compileProject`. That is what makes a playground an
 * honest preview rather than an approximation.
 */

import { describe, expect, test } from "vitest";
import { renderStylesheet } from "../../src/compile/render.js";
import { stripRIDirectives } from "../../src/directives/strip.js";
import { codesOf, withCode } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { compileStylesheet } from "../helpers/stylesheet.js";
import { themeOf } from "../helpers/theme.js";

const THEME_CSS = `
@color { brand: 0.18 330; ink: oklch(0.2 0.02 260); }
@text { lg: 1.125rem, 1.5; }
@rounded { card: 0.75rem; }
`;

describe("renderStylesheet", () => {
	test("matches compileProject byte for byte", async () => {
		const classNames = ["flex", "bg-brand-500", "text-lg", "rounded-card", "hover:text-ink"];
		const rendered = renderStylesheet(themeOf(THEME_CSS), classNames, {
			userCSS: stripRIDirectives(THEME_CSS),
		});
		expect(rendered.css).toBe((await compileStylesheet(THEME_CSS, classNames)).css);
	});

	test("matches compileProject when the project has CSS of its own", async () => {
		const css = `${THEME_CSS}\n.hero { color: var(--color-ink); padding: --spacing(4); }`;
		const classNames = ["flex"];
		const rendered = renderStylesheet(themeOf(css), classNames, {
			userCSS: stripRIDirectives(css),
		});
		expect(rendered.css).toBe((await compileStylesheet(css, classNames)).css);
		// The two things the userCSS pass is for: the `--spacing()` call was
		// compiled, and the token the rule names survived pruning.
		expect(rendered.userCSS).toContain("padding: calc(4 * var(--spacing))");
		expect(rendered.css).toContain("--color-ink:");
	});

	test("generated sections come first, the project's own CSS last", () => {
		const theme = themeOf(THEME_CSS);
		const rendered = renderStylesheet(theme, ["flex"], { userCSS: ".hero { color: red; }" });
		expect(rendered.css.endsWith(".hero { color: red; }")).toBe(true);
		expect(rendered.css.indexOf(".flex")).toBeLessThan(rendered.css.indexOf(".hero"));
		expect(rendered.sections.join("\n")).not.toContain(".hero");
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
		expect(rendered.css).toContain("fonts.googleapis.com");
		expect(rendered.css).toContain("--font-sans:");
	});

	test("an @apply in the user's CSS passes through untouched", () => {
		// Documented: the rewrite is PostCSS's job. Passing through beats
		// silently dropping the rule.
		const theme = themeOf(THEME_CSS);
		const rendered = renderStylesheet(theme, ["flex"], { userCSS: ".btn { @apply flex; }" });
		expect(rendered.css).toContain("@apply flex;");
	});
});
