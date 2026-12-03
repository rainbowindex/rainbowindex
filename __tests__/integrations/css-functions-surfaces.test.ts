import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeProjectCSS } from "../../src/compile/analyze.js";
import { renderStylesheet } from "../../src/compile/render.js";
import { diagnostic } from "../../src/diagnostics.js";
import { stripRIDirectives } from "../../src/directives/strip.js";
import { runPostcss } from "../helpers/postcss.js";
import { scannedBuild } from "../helpers/stylesheet.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";

/*
 * `--alpha()`, `--spacing()` and `--theme()` are compiled at build time, so no
 * surface may hand one to a browser. Every surface compiles the same input to
 * the same bytes: the PostCSS plugin (and the Vite plugin, which runs it) edits
 * the user's AST, and the CLI, `compileProject` and `renderStylesheet` join
 * text. Each way can miss a place the other reaches: resolving declarations
 * only ships a media query written with `--theme(… inline)` verbatim;
 * resolving the user's CSS only ships a function in a custom utility, an
 * arbitrary value or a theme value verbatim; and a surface that does not see
 * the variable a function resolves to prunes its token.
 */

/**
 * The comparison is of the CSS, not of the blank line between the generated
 * sections and the user's first rule, which the two ways of joining place
 * differently and which is not what these tests are about.
 */
function withoutBlankLines(css: string): string {
	return css.trim().replace(/\n\s*\n/g, "\n");
}

async function surfaces(css: string): Promise<{ plugin: string; text: string; codes: string[] }> {
	const cwd = testProject();
	const source = `${ACTIVATE}@preflight off;\n${css}`;
	const processed = await runPostcss(source, { cwd, from: "app.css" });
	const built = await scannedBuild(source, cwd, {
		cssPath: join(cwd, "app.css"),
		onInvalidPattern: (error) => diagnostic("RI-1015", error),
	});
	return {
		plugin: withoutBlankLines(processed.css),
		text: withoutBlankLines(built.css),
		codes: [...processed.codes],
	};
}

describe("CSS functions — every surface resolves them the same way", () => {
	it("resolves --theme() in the project's own at-rule preludes", async () => {
		const { plugin, text } = await surfaces(
			"@breakpoint { md: 48rem; }\n@duration { slow: 900ms; }\n@media (width >= --theme(--breakpoint-md inline)) {\n  .nav { transition-duration: --theme(--duration-slow inline); }\n}\n@container (width >= --theme(--breakpoint-md inline)) {\n  .card { padding: --spacing(2); }\n}",
		);
		expect(plugin).toBe(text);
		expect(plugin).toContain("@media (width >= 48rem) {");
		expect(plugin).toContain("@container (width >= 48rem) {");
		expect(plugin).not.toMatch(/--(theme|spacing|alpha)\(/);
	});

	it("resolves them in a custom utility and an arbitrary value, and keeps the tokens they read", async () => {
		const { plugin, text } = await surfaces(
			`@duration { slow: 900ms; }\n@breakpoint { md: 48rem; }\n@utility fade { transition-duration: --theme(--duration-slow); margin: --spacing(2); color: --alpha(red / 50%); @media (width >= --theme(--breakpoint-md inline)) { padding: --spacing(4); } }\n@source inline("fade [transition-duration:--theme(--duration-slow)]");`,
		);
		expect(plugin).toBe(text);
		expect(plugin).not.toMatch(/--(theme|spacing|alpha)\(/);
		expect(plugin).toContain("--duration-slow: 900ms;");
		expect(plugin).toContain("transition-duration: var(--duration-slow);");
		expect(plugin).toContain("margin: calc(2 * var(--spacing));");
		expect(plugin).toContain("color: color-mix(in oklab, red 50%, transparent);");
		expect(plugin).toContain("@media (width >= 48rem) {");
	});

	it("resolves them in a custom variant's at-rule", async () => {
		const { plugin, text } = await surfaces(
			`@breakpoint { md: 48rem; }\n@custom wide { @media (width >= --theme(--breakpoint-md inline)) { @slot; } }\n@source inline("wide:flex");`,
		);
		expect(plugin).toBe(text);
		expect(plugin).toContain("@media (width >= 48rem) {");
	});

	it("resolves them in theme values, and keeps the tokens those read", async () => {
		const { plugin, text, codes } = await surfaces(
			`@duration { base: 100ms; slow: --theme(--duration-base); }\n@shadow { glow: 0 0 --spacing(2) --alpha(red / 50%); }\n@animate { pop { animation: 1s ease both; @keyframes pop { from { margin: --spacing(3); } } } }\n@register --tone { syntax: "<color>"; inherits: false; initial-value: --alpha(red / 50%); }\n@weight { book: 380; }\n@font { display { family: "Satoshi"; face { src: url("/f.woff2"); weight: --theme(--weight-book inline); } } }\n.x { transition-duration: var(--duration-slow); }\n@source inline("shadow-glow animate-pop font-display");`,
		);
		expect(plugin).toBe(text);
		expect(plugin).not.toMatch(/--(theme|spacing|alpha)\(/);
		expect(plugin).toContain("--duration-slow: var(--duration-base);");
		expect(plugin).toContain("--duration-base: 100ms;");
		expect(plugin).toContain("from { margin: calc(3 * var(--spacing)); }");
		expect(plugin).toContain("initial-value: color-mix(in oklab, red 50%, transparent);");
		// A `@font` face descriptor is theme-authored text like any other: the
		// generated `@font-face` block is assembled, so only assembly can compile
		// it, and a `--theme()` reaching the browser there is what this file exists
		// to prevent.
		expect(plugin).toContain("font-weight: 380;");
		expect(codes).toEqual([]);
	});

	it("renders the same stylesheet through renderStylesheet", async () => {
		const css = `@duration { slow: 900ms; }\n@utility fade { transition-duration: --theme(--duration-slow); }\n@source inline("fade");`;
		const { text } = await surfaces(css);
		const { theme } = analyzeProjectCSS(`${ACTIVATE}@preflight off;\n${css}`);
		const rendered = renderStylesheet(theme, ["fade"], {
			userCSS: stripRIDirectives(css),
		});
		expect(withoutBlankLines(rendered.css)).toBe(text);
		expect(rendered.css).toContain("transition-duration: var(--duration-slow);");
		expect(rendered.css).toContain("--duration-slow: 900ms;");
	});
});
