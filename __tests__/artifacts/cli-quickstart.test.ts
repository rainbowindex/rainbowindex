/**
 * The documented path, walked exactly as `README.md` and `docs/getting-started.md`
 * tell a new user to walk it: `rainbowindex init`, then one of the two starts,
 * then a build — with the built CLI, in a project that has the package
 * installed (helpers/dist.ts).
 *
 * The unit suite builds themes in memory, which is why it stayed green through a
 * release where the Tailwind-familiar start silently loaded no theme at all —
 * `@import "rainbowindex/tailwind.css"` was matched as an activation marker and
 * never resolved, so every named token compiled to nothing with no warning. A
 * test that constructs a theme by hand cannot see that. This one resolves the
 * specifier the way a real project does, through `node_modules` and the package
 * `exports` map — to `dist/tailwind.css` — so it fails when the documented path
 * breaks for any reason: resolution, inlining, stripping, or emission. What
 * `init` writes is __tests__/cli/cli-vite-setup.test.ts's.
 */

import { describe, expect, it } from "vitest";
import { linkedConsumer, runDist, runDistStatus } from "../helpers/dist.js";
import { ACTIVATE, read, write } from "../helpers/test-project.js";
import { BRAND_COLOR } from "../helpers/fixture-css.js";
import { viteApp } from "../cli/cli-kit.js";

/** A bare Vite project, as `npm create vite` leaves it once rainbowindex is installed. */
const VITE_APP = viteApp(
	{ devDependencies: { rainbowindex: "workspace:*" } },
	{
		"vite.config.ts": 'import { defineConfig } from "vite";\n\nexport default defineConfig({});\n',
		"src/main.tsx": 'import "./index.css";\n',
	},
);

/** The markup from the README's quick start, verbatim in spirit. */
const APP = `export default function App() {
	return (
		<div className="sm:flex gap-4 px-6 py-3 text-lg font-bold rounded-lg rounded shadow-md shadow bg-blue-600 text-white">
			Hello
		</div>
	);
}
`;

/** Step 1 of the docs, `init`, then `entry` appended to the stylesheet it wrote, and `app` as the page. */
function initialized(entry: string, app: string): string {
	const root = linkedConsumer(VITE_APP);
	expect(runDist(root, ["init", "--css", "src/index.css"])).toContain("Initialized Vite project");
	const css = read(root, "src/index.css");
	expect(css).toContain(ACTIVATE.trimEnd());
	write(root, "src/index.css", `${css}${entry}`);
	write(root, "src/App.tsx", app);
	return root;
}

/** The build the docs end on; answers what it printed to stderr and the CSS it wrote. */
function build(root: string): { stderr: string; css: string } {
	const { status, stderr } = runDistStatus(root, [
		"src/**/*.tsx",
		"--css",
		"src/index.css",
		"-o",
		"out.css",
	]);
	expect(status, `CLI exited ${status}\n${stderr}`).toBe(0);
	return { stderr, css: read(root, "out.css") };
}

describe("the quick start, end to end", () => {
	it("the Tailwind-familiar start renders the classes it advertises", () => {
		// Step 2: the second line of the Tailwind-familiar start.
		const { stderr, css } = build(initialized('@import "rainbowindex/tailwind.css";\n', APP));

		// Silence matters as much as the output: the failure this test exists
		// for produced no warning at all, and an import that fails to resolve
		// would say so with RI-1041.
		expect(stderr).toBe("");

		for (const rule of [
			".sm\\:flex",
			".text-lg",
			".font-bold",
			".shadow-md",
			".rounded-lg",
			".bg-blue-600",
		]) {
			expect(css, `${rule} missing from the emitted stylesheet`).toContain(`${rule} {`);
		}
		// Bare `rounded` reads the preset's DEFAULT radius.
		expect(css).toContain(".rounded {");
		// The preset's tokens reached `:root`, not just its rules.
		expect(css).toContain("--color-blue-600:");
		expect(css).toContain("--text-lg:");
		// Bare `shadow` is the sharp one, and inlines its value with a colour
		// slot: the rule carries a real shadow rather than a pruned token.
		expect(css).toMatch(
			/\.shadow \{\s*--ri-shadow: 0 1px 3px 0 var\(--ri-shadow-color, rgb\(0 0 0 \/ 0\.1\)\)/,
		);
		// Directives are read, never emitted, even where a comment in the preset
		// names one.
		expect(css).not.toMatch(
			/^@(?:color|text|weight|leading|rounded|shadow|blur|ease|animate|breakpoint|utility)\b/m,
		);
		// Line-anchored: the preset's header comment quotes both import lines
		// as documentation, and a comment is ordinary CSS that passes through.
		// What must not survive is either one as a live at-rule.
		expect(css).not.toMatch(/^@import\s+["']rainbowindex/m);
	});

	it("the same classes render nothing without the preset", () => {
		// The control. Without this, the test above would still pass if the
		// engine grew default scales of its own, and would stop testing the
		// preset at all.
		const { css } = build(initialized("", APP));

		for (const rule of [".text-lg", ".font-bold", ".shadow-md", ".rounded-lg", ".rounded"]) {
			expect(
				css,
				`${rule} resolved with no theme — the preset is no longer load-bearing`,
			).not.toContain(`${rule} {`);
		}
		// `sm:` has no breakpoint to hang on, so the variant itself is unknown.
		expect(css).not.toContain(".sm\\:flex");
		// What does work with no theme still works: the computed forms.
		expect(css).toContain(".gap-4 {");
		expect(css).toContain(".px-6 {");
		expect(css).toContain(".text-white {");
	});

	it("the from-scratch start renders the tokens the project declares", () => {
		const { stderr, css } = build(
			initialized(
				`\n${BRAND_COLOR}\n@text { body: 1rem, 1.5; }\n@breakpoint { sm: 40rem; }\n`,
				`export default function App() {
	return <div className="sm:flex gap-4 px-6 py-3 text-body bg-brand-500 text-white">Hello</div>;
}
`,
			),
		);

		expect(stderr).toBe("");
		expect(css).toContain(".sm\\:flex {");
		expect(css).toContain(".text-body {");
		expect(css).toContain(".bg-brand-500 {");
		expect(css).toContain("--color-brand-500:");
		expect(css).toContain("@media (min-width: 40rem)");
	});
});
