/**
 * An editor session (editor/session.ts): one lazily analyzed theme behind the
 * inspector, the enumeration, the tokens, the merge analysis and `render()`,
 * forgotten together when the CSS changes or the host says so.
 * compile/render.test.ts holds the renderer `render()` runs.
 */

import { describe, expect, test } from "vitest";
import { diagnostic } from "../../src/diagnostics.js";
import { createEditorSession } from "../../src/editor/session.js";
import { codesOf, ownCodes } from "../helpers/diagnostics.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { memoryTree } from "../helpers/memory-tree.js";

/** A palette and a custom utility the inspector, the enumeration and the merge can name. */
const BRAND_AND_CARD = `${BRAND_COLOR}@utility card { background: red; padding: 1rem; }
`;

describe("createEditorSession", () => {
	test("everything runs off one lazily analyzed theme", () => {
		const session = createEditorSession({ css: BRAND_AND_CARD });
		expect(session.inspector.validate("bg-brand-500")).toEqual({ ok: true });
		expect(session.enumerate().classes.some((c) => c.name === "card")).toBe(true);
		expect(session.tokens().colors.some((c) => c.name === "brand")).toBe(true);
		expect(session.swatch("brand", 500)?.light.hex).toMatch(/^#[0-9a-f]{6}$/);
		expect(session.diagnostics).toEqual([]);
	});

	test("merge analysis is bound to the session theme", () => {
		const session = createEditorSession({ css: BRAND_AND_CARD });
		// card claims background/padding/border-radius via the snapshot; a
		// partial override keeps it.
		expect(session.analyzeMerge(["card", "p-8"]).dropped).toEqual([]);
		expect(session.analyzeMerge(["px-2", "px-4"]).dropped).toHaveLength(1);
	});

	test("caches hold identity until setCss invalidates them", () => {
		const session = createEditorSession({ css: BRAND_AND_CARD });
		const inspector = session.inspector;
		const enumeration = session.enumerate();
		expect(session.inspector).toBe(inspector);
		expect(session.enumerate()).toBe(enumeration);

		session.setCss(BRAND_AND_CARD); // unchanged text — no invalidation
		expect(session.inspector).toBe(inspector);

		session.setCss(`@color { ocean: 0.12 220; }`);
		expect(session.inspector).not.toBe(inspector);
		expect(session.inspector.validate("bg-brand-500").ok).toBe(false);
		expect(session.inspector.validate("bg-ocean-500")).toEqual({ ok: true });
		expect(session.enumerate().classes.some((c) => c.name === "bg-ocean-500")).toBe(true);
	});

	// The session is the only thing that can forget: `setCss` short-circuits on
	// identical text, so a host whose token file changed under an unchanged entry
	// had no way in. `invalidate` forgets exactly what `setCss` forgets.
	test.each([
		["invalidate", (session: ReturnType<typeof createEditorSession>) => session.invalidate()],
		[
			"setCss with `reread`",
			(session: ReturnType<typeof createEditorSession>) =>
				session.setCss(session.css, { reread: true }),
		],
	] as const)("%s drops every cache with the text unchanged", (_name, reread) => {
		const tree = memoryTree({ "/tokens.css": BRAND_COLOR });
		let reads = 0;
		const session = createEditorSession({
			css: '@import "./tokens.css";',
			cssPath: "/index.css",
			resolveImport: (specifier, from) => {
				reads++;
				return tree.resolve(specifier, from);
			},
		});
		const inspector = session.inspector;
		const enumeration = session.enumerate();
		const tokens = session.tokens();
		const snapshot = session.snapshot();
		expect(reads).toBe(1);

		tree.write("/tokens.css", "@color { ocean: 0.12 220; }");
		session.setCss('@import "./tokens.css";'); // unchanged text — still a no-op
		expect(session.inspector).toBe(inspector);
		expect(reads).toBe(1);

		reread(session);
		expect(session.inspector).not.toBe(inspector);
		expect(session.enumerate()).not.toBe(enumeration);
		expect(session.tokens()).not.toBe(tokens);
		expect(session.snapshot()).not.toBe(snapshot);
		expect(reads).toBe(2);
		expect(session.css).toBe('@import "./tokens.css";');
		expect(session.inspector.validate("bg-ocean-500")).toEqual({ ok: true });
		expect(session.inspector.validate("bg-brand-500").ok).toBe(false);
	});

	test("diagnostics flow through with spans", () => {
		const css = `@color { brand: banana fruit; }`;
		const session = createEditorSession({ css });
		expect(session.diagnostics.length).toBeGreaterThan(0);
		const [first] = session.diagnostics;
		expect(first.span, "a diagnostic about the input spans it").not.toBeNull();
		const [start, end] = first.span ?? [];
		expect(css.slice(start, end).startsWith("@color")).toBe(true);
	});

	test("an empty session still works on the default theme", () => {
		const session = createEditorSession();
		expect(session.css).toBe("");
		expect(session.inspector.validate("flex")).toEqual({ ok: true });
	});
});

/** The theme the render cases compile against: a palette, a text size and a radius. */
const RENDER_THEME = `
@color { brand: 0.18 330; ink: oklch(0.2 0.02 260); }
@text { lg: 1.125rem, 1.5; }
@rounded { card: 0.75rem; }
`;

describe("a session's diagnostics", () => {
	test("a session lists the diagnostics a host hands it first, one list per analysis", () => {
		const lookup = diagnostic("RI-1620", '"/p/src/index.css" was passed over as the CSS entry.');
		const session = createEditorSession({
			css: "@color {\n\tbrand: nonsense;\n}\n",
			diagnostics: [lookup],
		});
		const first = session.diagnostics;
		expect(first[0]).toBe(lookup);
		expect(first.length).toBeGreaterThan(1);
		expect(session.diagnostics, "the same list while the analysis stands").toBe(first);
		session.invalidate();
		expect(session.diagnostics).not.toBe(first);
		expect(session.diagnostics[0]).toBe(lookup);
	});
});

describe("EditorSession.render", () => {
	test("defaults the project CSS to the session's own entry", () => {
		const session = createEditorSession({ css: `${RENDER_THEME}\n.hero { color: red; }` });
		const rendered = session.render(["bg-brand-500"]);
		expect(rendered.css).toContain(".hero { color: red; }");
		expect(rendered.css).toContain("--color-brand-500");
		// Directives are not part of the output — they were consumed.
		expect(rendered.css).not.toContain("@color");
	});

	test("compiles the classes the entry's own @apply names, as a build does", () => {
		// The render core collects them (compile/render.ts), so the preview keeps
		// every token they read, and the class's rule, like `compileProject`.
		const session = createEditorSession({
			css: `${RENDER_THEME}\n.hero { @apply bg-brand-500; }`,
		});
		const rendered = session.render([]);
		expect(rendered.css).toContain("--color-brand-500");
		expect(rendered.css).toContain(".bg-brand-500");
		expect(rendered.css).toContain("@apply bg-brand-500;");
	});

	test('userCSS: "" asks for the generated output alone', () => {
		const session = createEditorSession({ css: `${RENDER_THEME}\n.hero { color: red; }` });
		expect(session.render(["flex"], { userCSS: "" }).css).not.toContain(".hero");
	});

	test("renders against the theme an @import contributed", () => {
		const tree = memoryTree({
			"/p/tokens.css": `${BRAND_COLOR}.imported { color: red; }`,
		});
		const session = createEditorSession({
			css: `@import "./tokens.css";`,
			cssPath: "/p/app.css",
			resolveImport: tree.resolve,
		});
		const rendered = session.render(["bg-brand-500"]);
		expect(rendered.css).toContain("--color-brand-500");
		// The imported file's own CSS is part of the entry once inlined.
		expect(rendered.css).toContain(".imported");
	});

	test("follows setCss", () => {
		const session = createEditorSession({ css: BRAND_COLOR });
		expect(session.render(["bg-brand-500"]).css).toContain("--color-brand-500");
		session.setCss(`@color { ocean: 0.12 220; }`);
		const after = session.render(["bg-brand-500", "bg-ocean-500"]);
		expect(after.css).toContain("--color-ocean-500");
		expect(after.css).not.toContain("--color-brand-500");
	});

	test("goes through the entry's ri-disable, as compileProject does", () => {
		const codes = (css: string) => ownCodes(createEditorSession({ css }).render(["hovr:p-4"]));
		expect(codes(RENDER_THEME)).toEqual(["RI-1004"]);
		expect(codes(`/* ri-disable RI-1004 */\n${RENDER_THEME}`)).toEqual([]);
		// Another code's comment silences nothing here.
		expect(codes(`/* ri-disable RI-1124 */\n${RENDER_THEME}`)).toEqual(["RI-1004"]);
	});

	test("reads the comments of the entry it holds, and keeps a list of its own", () => {
		const session = createEditorSession({ css: `/* ri-disable RI-1004 */\n${RENDER_THEME}` });
		const first = session.render(["hovr:p-4"]);
		expect(first.diagnostics).toEqual([]);
		session.setCss(RENDER_THEME);
		const loud = session.render(["hovr:p-4"]).diagnostics;
		expect(codesOf(loud)).toEqual(["RI-1004"]);
		// Rendered twice, it says it twice: one list per render, none of it the analysis's.
		expect(session.render(["hovr:p-4"]).diagnostics).toEqual(loud);
		expect(session.diagnostics).toEqual([]);
	});

	test("keeps a code no comment can silence", () => {
		const session = createEditorSession({
			css: `/* ri-disable RI-2001 */\n${RENDER_THEME}\n.x { color: --theme(--color-nope-500); }`,
		});
		const { diagnostics } = session.render([]);
		expect(codesOf(diagnostics)).toEqual(["RI-2001"]);
		expect(ownCodes(session)).toEqual(["RI-1040"]);
	});
});
