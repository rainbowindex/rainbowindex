/**
 * A CSS module through a real `vite build`.
 *
 * The plugin-level tests compile one stylesheet at a time. What this covers is
 * the thing only a bundle shows: `Button.module.css` is handed to PostCSS on
 * its own, and whatever it emits lands in the same stylesheet as the entry's
 * output — after it. A generated `:root` there wins over the entry's, and every
 * token the project set goes back to its default across the whole app.
 *
 * Every entry here opens with `@import "rainbowindex"`, which the linked app
 * resolves through the package's `style` export to the built `dist/index.css`,
 * so the suite runs only where it is built.
 */

import { mkdirSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { BRAND_SPACING } from "../helpers/fixtures/fixture-css.js";
import { entry } from "../helpers/fs/test-project.js";
import rainbowindexPostCSS from "../../src/integrations/postcss/index.js";
import {
	compiledAs,
	declarationsOf,
	declared,
	lastResetHeadings,
	preflightsIn,
	readRules,
	rulesOn,
	tokenLayer,
	tokenLayersIn,
} from "../helpers/engine/compiled-css.js";
import { describeOnBuild } from "../helpers/checkout/dist.js";
import { expectInOrder } from "../helpers/kit/order.js";
import { linkedViteApp, viteBuild } from "./vite-app.js";

const describeBuilt = describeOnBuild({ reads: ["dist/index.css"] });

const ENTRY = entry(BRAND_SPACING);

/** The declarations of the rule Vite renamed the CSS module's `.name` to (`._name_hash_1`), by property. */
const moduleRule = (css: string, name: string) =>
	readRules(css).find(({ selector }) => selector.startsWith(`._${name}_`))?.own;

describeBuilt("vite build — a CSS module that applies classes", { timeout: 60_000 }, () => {
	it("expands against the entry's theme and leaves the entry's tokens alone", async () => {
		const root = linkedViteApp({
			"src/styles.css": `${ENTRY}@source inline("bg-brand-500");\n`,
			"src/Button.module.css": ".btn {\n\t@apply px-4 bg-brand-500;\n}\n",
			"src/main.ts":
				'import "./styles.css";\nimport styles from "./Button.module.css";\ndocument.body.className = styles.btn + " flex";\n',
		});

		const { css, codes } = await viteBuild(root);

		// The module's own rule, with the project's role resolved.
		expect(moduleRule(css, "btn")).toEqual({
			"background-color": "var(--color-brand-500)",
			"padding-inline": "calc(4 * var(--spacing))",
		});
		expect(codes).toEqual([]);

		// One base in the bundle, not two: the project's spacing is what the app
		// renders at, and the preflight is not duplicated.
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
		expect(preflightsIn(css)).toBe(1);
		// The entry's own compile, once.
		expect(rulesOn(css, ".flex")).toHaveLength(1);
		// The stop is declared twice — the entry used it too, and the module cannot
		// know that without the source scan its compile does not run — with the same
		// value, and the module's copy at zero specificity, so the entry's `:root`
		// wins wherever the two meet.
		const [entryStop, moduleStop] = declared(css, "color-brand-500");
		expect(moduleStop).toBe(entryStop);
		const rules = readRules(css);
		const declaring = (selector: string) =>
			rules.findIndex((rule) => rule.selector === selector && "--color-brand-500" in rule.own);
		expectInOrder([
			["the entry's :root", declaring(":root")],
			["the module's :where(:root)", declaring(":where(:root)")],
		]);
	});

	it("declares a token only the module applies, which the entry left out", async () => {
		// The residual of the referencing model, and the one case a bundle is the
		// only way to see: the entry's `:root` carries what the entry's own compile
		// read, so a stop and a text size nothing else uses reach no `:root` at all
		// and the module's rule reads two variables holding nothing.
		const root = linkedViteApp({
			"src/styles.css": `${ENTRY}@text {\n\thuge: 4rem, 1.1;\n}\n`,
			"src/Button.module.css": ".btn {\n\t@apply px-4 bg-brand-500 text-huge;\n}\n",
			"src/main.ts":
				'import "./styles.css";\nimport styles from "./Button.module.css";\ndocument.body.className = styles.btn + " flex";\n',
		});

		const { css, codes } = await viteBuild(root);

		expect(codes).toEqual([]);
		// The entry never uses them, so each is declared exactly once: by the
		// module, in the block that can only ever fill a hole.
		expect(declared(css, "color-brand-500")).toEqual([
			"light-dark(oklch(0.663 0.209 329.365), oklch(0.663 0.209 329.365))",
		]);
		expect(declared(css, "text-huge")).toEqual(["4rem"]);
		expect(declared(css, "text-huge-leading")).toEqual(["1.1"]);
		expect(tokenLayer(css)).toContainEqual(expect.stringMatching(/^--color-brand-500: /));
		// And still nothing else: one base in the bundle, the entry's.
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
		expect(preflightsIn(css)).toBe(1);
		// One `:root` of tokens in the bundle, the entry's: every other `:root` here
		// is preflight's (the root defaults, and `interpolate-size`), and declares
		// none. And one zero-specificity block, the module's.
		const tokens = rulesOn(css, ":root").filter(({ own }) =>
			Object.keys(own).some((prop) => prop.startsWith("--")),
		);
		expect(tokens).toHaveLength(1);
		expect(tokenLayersIn(css)).toBe(1);
	});

	it("declares the baseline its rules read when the project has no entry", async () => {
		// The one case where the carve-out is wrong: with no entry there is no
		// `:root` in the bundle to have written `--spacing`, so leaving it out left
		// this rule reading a variable that holds nothing — invalid at
		// computed-value time, and the padding renders as nothing.
		const root = linkedViteApp({
			"src/Button.module.css": ".btn {\n\t@apply px-4;\n}\n",
			"src/main.ts":
				'import styles from "./Button.module.css";\ndocument.body.className = styles.btn;\n',
		});

		const { css, codes } = await viteBuild(root);

		expect(moduleRule(css, "btn")).toEqual({ "padding-inline": "calc(4 * var(--spacing))" });
		expect(declared(css, "spacing")).toEqual(["0.25rem"]);
		expect(tokenLayer(css)).toContain("--spacing: 0.25rem;");
		// Still nothing an entry owns, and the reason is still reported.
		expect(compiledAs(css)).toBe("referencing");
		expect(codes).toEqual(["RI-1615"]);
	});
});

/**
 * The other pipeline, through the same bundle.
 *
 * Vite inlines every `@import` before a PostCSS plugin runs, so an entry whose
 * tokens live in a partial has always compiled correctly here — and read as a
 * stylesheet that merely consumes under postcss-cli, Next.js, webpack and
 * Parcel, where its whole generated stylesheet disappeared. The plugin now reads
 * those imports itself; what this holds is that Vite's answer did not move.
 */
describeBuilt("vite build — an entry whose theme lives in an @import", { timeout: 60_000 }, () => {
	it("compiles one generated stylesheet, with the project's own base", async () => {
		const root = linkedViteApp({
			"src/styles.css":
				'@import "./tokens.css";\n@source inline("bg-brand-500");\n.card {\n\t@apply px-4 bg-brand-500;\n}\n',
			"src/tokens.css": BRAND_SPACING,
			"src/main.ts": 'import "./styles.css";\ndocument.body.className = "card flex";\n',
		});

		const { css, codes } = await viteBuild(root);

		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
		expect(compiledAs(css)).toBe("entry");
		expect(rulesOn(css, ".flex")).toHaveLength(1);
		expect(tokenLayersIn(css)).toBe(0);
		expect(codes).toEqual([]);
	});
});

/**
 * What a stylesheet is under Vite, where every `@import` is gone before the
 * plugin runs.
 *
 * A component that imports the entry — or the entry's token partial — arrives
 * with the entry's directives inlined into it, and judged by that text it
 * declares a theme of its own and compiles as a second entry below the first:
 * two preflights and the author's `h1` overridden by the second reset, in a real
 * build of a component with no `@apply` in it. Every other pipeline reads the
 * component's own source and calls it referencing, and so does this one now.
 * The barrels are the other half: an entry that is a list of imports reaches its
 * theme however the import is spelled.
 */
describeBuilt("vite build — a stylesheet is judged by its own source", { timeout: 60_000 }, () => {
	const H1 = "h1 {\n\tfont-size: 2rem;\n}\n";
	const PLAIN_CARD = ".card {\n\tcolor: var(--color-brand-500);\n}\n";
	const MAIN =
		'import "./styles.css";\nimport "./card.css";\ndocument.body.className = "bg-brand-500";\n';

	/** One generated stylesheet, the project's base, and the author's `h1` after the reset. */
	function expectOneEntry(css: string): void {
		expect(compiledAs(css)).toBe("entry");
		expect(declared(css, "spacing")).toEqual(["0.5rem"]);
		const h1 = readRules(css).find(
			({ selector, own }) => selector === "h1" && own["font-size"] === "2rem",
		);
		expectInOrder([
			["preflight's last heading reset", lastResetHeadings(css)],
			["the author's h1", h1?.node.source?.start?.offset ?? -1],
		]);
		expect(declarationsOf(css, ".bg-brand-500")).toEqual({
			"background-color": "var(--color-brand-500)",
		});
	}

	it.each([
		[
			"the entry",
			{
				"src/styles.css": `${BRAND_SPACING}${H1}`,
				"src/card.css": `@import "./styles.css";\n${PLAIN_CARD}`,
			},
		],
		[
			"the entry's token partial",
			{
				"src/styles.css": `@import "./tokens.css";\n${H1}`,
				"src/tokens.css": BRAND_SPACING,
				"src/card.css": `@import "./tokens.css";\n${PLAIN_CARD}`,
			},
		],
	])("a component with no `@apply` that imports %s is not a second entry", async (_what, files) => {
		const { css } = await viteBuild(linkedViteApp({ ...files, "src/main.ts": MAIN }));
		expectOneEntry(css);
	});

	it("declares what its rules read of the baseline when the entry is only inlined into it", async () => {
		// The app links one stylesheet, which imports the entry and is not one. Vite
		// has inlined the entry into it, so no `:root` in the bundle declares the
		// spacing and the poles its rules read, and each read nothing.
		const files = {
			"src/styles.css": BRAND_SPACING,
			"src/app/page.css":
				'@import "../styles.css";\n.page {\n\t@apply p-4;\n\tcolor: var(--color-ink);\n}\n',
		};
		const only = await viteBuild(
			linkedViteApp({ ...files, "src/main.ts": 'import "./app/page.css";\n' }),
		);
		expect(compiledAs(only.css)).toBe("referencing");
		expect(tokenLayer(only.css)).toEqual([
			"--spacing: 0.5rem;",
			expect.stringMatching(/^--color-ink: /),
		]);

		// Linked too, the entry declares them, and the page's copy loses to it.
		const both = await viteBuild(
			linkedViteApp({
				...files,
				"src/main.ts": 'import "./styles.css";\nimport "./app/page.css";\n',
			}),
		);
		expect(compiledAs(both.css)).toBe("entry");
		expect(preflightsIn(both.css)).toBe(1);
		expect(declared(both.css, "spacing")).toEqual(["0.5rem", "0.5rem"]);
		expect(tokenLayersIn(both.css)).toBe(1);
	});

	/**
	 * The same components with the spellings Vite projects write: an alias for
	 * `src`, and a path from the root. Judged by a source the Node resolver could
	 * not follow, each compiled as a second entry — 7,688 bytes and two preflights
	 * for the entry, 7,663 with the `h1` overridden for the partial, measured in a
	 * real build — so the plugin reads the imports the way Vite does.
	 */
	it.each([
		[
			"the entry through an alias",
			{
				"src/styles.css": `${BRAND_SPACING}${H1}`,
				"src/components/card.css": `@import "@/styles.css";\n${PLAIN_CARD}`,
			},
		],
		[
			"the entry by a path from the root",
			{
				"src/styles.css": `${BRAND_SPACING}${H1}`,
				"src/components/card.css": `@import "/src/styles.css";\n${PLAIN_CARD}`,
			},
		],
		[
			"the entry's token partial through an alias",
			{
				"src/styles.css": `@import "./styles/tokens.css";\n${H1}`,
				"src/styles/tokens.css": BRAND_SPACING,
				"src/components/card.css": `@import "@/styles/tokens.css";\n${PLAIN_CARD}`,
			},
		],
	])("a component with no `@apply` that imports %s is not a second entry", async (_what, files) => {
		const root = linkedViteApp({
			...files,
			"src/main.ts":
				'import "./styles.css";\nimport "./components/card.css";\ndocument.body.className = "bg-brand-500";\n',
		});
		const { css } = await viteBuild(root, { alias: { "@": join(root, "src") } });
		expectOneEntry(css);
	});

	it("a PostCSS config of your own reads the alias rainbowindex.json declares", async () => {
		// Registered by hand, the plugin has no Vite resolver to read `@` with, so
		// the component importing the entry through it reached nothing and was
		// judged by the tree Vite handed over: a second entry, two preflights. The
		// plugin reads the project's own declaration instead — rainbowindex.json,
		// or tsconfig — without the config restating it.
		const files = {
			"src/styles.css": `${BRAND_SPACING}${H1}`,
			"src/components/card.css": `@import "@/styles.css";\n${PLAIN_CARD}`,
			"postcss.config.mjs": "export default {};\n",
			"src/main.ts":
				'import "./styles.css";\nimport "./components/card.css";\ndocument.body.className = "bg-brand-500";\n',
		};
		// The project's own config, as `vite build` run in the project directory
		// reads it: the plugin is rooted at that directory.
		const ownConfig = (root: string) => [rainbowindexPostCSS({ cwd: root })];
		const withAlias = linkedViteApp({
			...files,
			"rainbowindex.json": '{ "aliases": { "@": "src" } }\n',
		});
		expectOneEntry(
			(
				await viteBuild(withAlias, {
					alias: { "@": join(withAlias, "src") },
					postcss: ownConfig(withAlias),
				})
			).css,
		);

		const without = linkedViteApp(files);
		const { css } = await viteBuild(without, {
			alias: { "@": join(without, "src") },
			postcss: ownConfig(without),
		});
		expect(preflightsIn(css), "without it, the second entry").toBe(2);
	});

	/**
	 * A monorepo's shape: tsconfig maps the workspace's ui package to its source,
	 * for TypeScript, and the package serves its compiled stylesheet. Vite applies
	 * neither tsconfig `paths` nor rainbowindex.json `aliases` to a stylesheet's
	 * `@import`, so it inlines the package's `dist`. Read through them instead,
	 * the page importing the package reached the source's `@color` and compiled as
	 * a second entry — 7,297 bytes, two preflights and the `h1` overridden, where
	 * the same project built without them was one stylesheet.
	 */
	it.each([
		[
			"tsconfig `paths`",
			{
				"tsconfig.json": JSON.stringify({
					compilerOptions: { paths: { "@repo/ui/*": ["./packages/ui/src/*"] } },
				}),
			},
		],
		[
			"rainbowindex.json `aliases`",
			{ "rainbowindex.json": JSON.stringify({ aliases: { "@repo/ui": "packages/ui/src" } }) },
		],
	])(
		"an import Vite reads as a package is that package, whatever %s says",
		async (_where, config) => {
			const root = linkedViteApp({
				"src/styles.css": `${BRAND_SPACING}${H1}`,
				"src/page.css": '@import "@repo/ui/styles.css";\n.page {\n\tpadding: 1rem;\n}\n',
				"packages/ui/package.json": JSON.stringify({
					name: "@repo/ui",
					exports: { "./styles.css": "./dist/styles.css" },
				}),
				"packages/ui/dist/styles.css": ".ui-btn {\n\tbackground: oklch(0.55 0.2 200);\n}\n",
				"packages/ui/src/styles.css":
					"@color {\n\tui: 0.2 200;\n}\n.ui-btn {\n\tbackground: var(--color-ui-500);\n}\n",
				"src/main.ts":
					'import "./styles.css";\nimport "./page.css";\ndocument.body.className = "bg-brand-500";\n',
				...config,
			});
			mkdirSync(join(root, "node_modules/@repo"), { recursive: true });
			symlinkSync(join(root, "packages/ui"), join(root, "node_modules/@repo/ui"), "junction");
			const { css } = await viteBuild(root);
			expectOneEntry(css);
			expect(css, "the package's compiled stylesheet, inlined").toContain("oklch(0.55 0.2 200)");
			expect(declared(css, "color-ui-500"), "not its source's tokens").toEqual([]);
		},
	);

	it("a plain stylesheet importing through an alias leaves the project its entry", async () => {
		// `src/index.css` is plain CSS on a candidate path, and the project's entry
		// is off the candidate paths. Read with the Node resolver the alias opened
		// nothing, the plain stylesheet was taken for a guess at the entry, and the
		// bundle shipped 7,448 bytes with two preflights.
		const root = linkedViteApp({
			"src/index.css": '@import "@/fonts.css";\nbody {\n\tmargin: 0;\n}\n',
			"src/fonts.css": "body {\n\tfont-family: serif;\n}\n",
			"lib/styles/main.css": `${BRAND_SPACING}${H1}`,
			"src/main.ts":
				'import "./index.css";\nimport "../lib/styles/main.css";\ndocument.body.className = "bg-brand-500";\n',
		});
		const { css } = await viteBuild(root, { alias: { "@": join(root, "src") } });
		expectOneEntry(css);
		expect(css).toContain("font-family: serif");
	});

	it.each([
		['@layer theme, base;\n@import "./tokens.css" layer(theme);', "Tailwind's layer order"],
		['@import "./tokens.css?v=2";', "a resource query"],
	])("a pure barrel reaches its theme through %s", async (imports) => {
		const { css } = await viteBuild(
			linkedViteApp({
				"src/styles.css": `${imports}\n${H1}`,
				"src/tokens.css": BRAND_SPACING,
				"src/main.ts": 'import "./styles.css";\ndocument.body.className = "bg-brand-500";\n',
			}),
		);
		expectOneEntry(css);
	});
});
