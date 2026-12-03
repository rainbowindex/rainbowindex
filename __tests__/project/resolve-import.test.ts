/**
 * The Node resolver every surface reads `@import`s through
 * (src/project/resolve-import.ts), on a project on disk: relative paths, paths
 * from the root, packages and their `exports`, the aliases a project declares,
 * and the configs the frameworks' own templates write.
 */

import { mkdirSync, readFileSync, utimesSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { stylesheetKind } from "../helpers/entry-kind.js";
import { inlineDirectiveImports } from "../../src/project/imports.js";
import { createNodeImportResolver } from "../../src/project/resolve-import.js";
import { type ImportResolver, isImportMiss } from "../../src/project/resolver.js";
import { posixRelative } from "../helpers/paths.js";
import { BRAND_THEME, BRAND_COLOR } from "../helpers/fixture-css.js";
import { testProject, write } from "../helpers/test-project.js";

const json = (value: unknown): string => JSON.stringify(value, null, 2);

let dir: string;
beforeEach(() => {
	dir = testProject({}, { perTest: true });
});

/** The file a resolver answered with, or null where it says why there is none. */
const fileOf = (found: ReturnType<ImportResolver>) =>
	found === null || isImportMiss(found) ? null : found;

describe("createNodeImportResolver — a throw", () => {
	it("is not a missing file, when it comes from the resolver's own reads", () => {
		// A defect here said "Couldn't resolve" to the author (RI-1041).
		const entry = write(dir, "src/index.css", "");
		write(dir, "src/a.css", "");
		const resolve = createNodeImportResolver(
			{ cwd: dir },
			{
				tried: () => {
					throw new Error("a defect");
				},
				unstampable: () => {},
			},
		);
		expect(() => resolve("./a.css", entry)).toThrow("a defect");
	});

	it("is a miss, when it comes from the caller's `onAliasConfigs`", () => {
		const entry = write(dir, "src/index.css", "");
		write(dir, "src/a.css", ".a{}");
		write(dir, "tsconfig.json", json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
		const resolve = createNodeImportResolver({
			cwd: dir,
			onAliasConfigs: () => {
				throw new Error("a watcher's");
			},
		});
		expect(resolve("@/a.css", entry)).toEqual({ reason: "missing" });
	});
});

describe("createNodeImportResolver — paths and packages", () => {
	it("reads a relative path against the importing file", () => {
		const entry = write(dir, "src/index.css", "");
		write(dir, "src/theme/tokens.css", BRAND_COLOR);
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("./theme/tokens.css", entry))?.content).toBe(BRAND_COLOR);
	});

	it("reads a relative path against cwd when the entry has no path", () => {
		write(dir, "tokens.css", "@spacing { base: 0.5rem; }");
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("./tokens.css", undefined))?.content).toBe("@spacing { base: 0.5rem; }");
	});

	it("resolves a bare specifier through the package exports map", () => {
		const entry = write(dir, "src/index.css", "");
		write(
			dir,
			"node_modules/preset-pkg/package.json",
			JSON.stringify({ name: "preset-pkg", exports: { "./theme.css": "./dist/theme.css" } }),
		);
		write(dir, "node_modules/preset-pkg/dist/theme.css", BRAND_COLOR);
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("preset-pkg/theme.css", entry))?.content).toBe(BRAND_COLOR);
	});

	it("strips a BOM so the tokenizer does not read it as part of a token", () => {
		const entry = write(dir, "index.css", "");
		write(dir, "bom.css", `\uFEFF${BRAND_COLOR}`);
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("./bom.css", entry))?.content).toBe(BRAND_COLOR);
	});

	it("reads a path from the root against cwd, and then as the absolute path it is", () => {
		// Vite's order: under `root`, then on disk — the second is what an alias
		// that names an absolute folder makes of `@/tokens.css`.
		const entry = write(dir, "src/index.css", "");
		write(dir, "src/styles/tokens.css", BRAND_COLOR);
		const outside = testProject({ "shared.css": "@spacing { base: 0.5rem; }" });
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("/src/styles/tokens.css", entry))?.path).toBe(
			join(dir, "src/styles/tokens.css"),
		);
		expect(fileOf(resolve(join(dir, "src/styles/tokens.css"), entry))?.path).toBe(
			join(dir, "src/styles/tokens.css"),
		);
		expect(fileOf(resolve(join(outside, "shared.css"), entry))?.content).toBe(
			"@spacing { base: 0.5rem; }",
		);
		expect(fileOf(resolve("/site.css", entry))).toBeNull();
		// A caller with no root to name resolves none of them.
		expect(
			fileOf(createNodeImportResolver({ cwd: dir, root: null })("/src/styles/tokens.css", entry)),
		).toBeNull();
	});

	it("reads a path from the root under the root first, when the absolute path opens a file too", () => {
		// Vite's order, and the one place the order shows: a specifier that names a
		// file under the project's root AND a file as the absolute path it is. The
		// project's copy is the one Vite reads, so it is the one read here.
		// (`/src/tokens.css` itself cannot be written at the top of a test machine's
		// disk, so the absolute path is a folder outside the root, mirrored inside it.)
		const entry = write(dir, "src/index.css", "");
		const outside = testProject({ "tokens.css": "@color { outside: 0.5 120; }" });
		const specifier = join(outside, "tokens.css");
		// The absolute path mirrored under the root.
		const underRoot = write(dir, relative("/", specifier), BRAND_COLOR);
		const read = fileOf(createNodeImportResolver({ cwd: dir })(specifier, entry));
		expect(read?.path).toBe(underRoot);
		expect(read?.content).toBe(BRAND_COLOR);
	});

	it("returns null rather than throwing for anything it cannot read", () => {
		const entry = write(dir, "index.css", "");
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("./nope.css", entry))).toBeNull();
		expect(fileOf(resolve("no-such-package/theme.css", entry))).toBeNull();
		// A directory, not a file.
		mkdirSync(join(dir, "adir.css"));
		expect(fileOf(resolve("./adir.css", entry))).toBeNull();
	});
});

describe("createNodeImportResolver — aliases", () => {
	it("opens the first target that is there, and marks it the project's own", () => {
		const entry = write(dir, "src/index.css", "");
		write(
			dir,
			"tsconfig.json",
			json({ compilerOptions: { paths: { "@/*": ["./generated/*", "./src/*"] } } }),
		);
		const tokens = write(dir, "src/styles/tokens.css", BRAND_COLOR);
		const read = createNodeImportResolver({ cwd: dir })("@/styles/tokens.css", entry);
		expect(read).toEqual({
			path: tokens,
			content: BRAND_COLOR,
			fromPackage: false,
		});
	});

	it("lets an alias shadow a package, and falls through to the package when the alias opens nothing", () => {
		const entry = write(dir, "src/index.css", "");
		write(
			dir,
			"tsconfig.json",
			json({ compilerOptions: { paths: { "theme/*": ["./src/theme/*"] } } }),
		);
		write(dir, "node_modules/theme/package.json", json({ name: "theme" }));
		write(dir, "node_modules/theme/tokens.css", "/* the package's */");
		write(dir, "node_modules/theme/base.css", "/* the package's base */");
		write(dir, "src/theme/tokens.css", "/* the project's */");
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("theme/tokens.css", entry))?.content).toBe("/* the project's */");
		expect(resolve("theme/base.css", entry)).toMatchObject({
			content: "/* the package's base */",
			fromPackage: true,
		});
	});

	it("never maps a relative path or a path from the root, whatever `paths` says", () => {
		const entry = write(dir, "src/index.css", "");
		write(dir, "tsconfig.json", json({ compilerOptions: { paths: { "*": ["./elsewhere/*"] } } }));
		write(dir, "elsewhere/tokens.css", "/* mapped */");
		const own = write(dir, "src/tokens.css", "/* own */");
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("./tokens.css", entry))?.path).toBe(own);
		expect(fileOf(resolve("/src/tokens.css", entry))?.path).toBe(own);
	});

	it("reads css-loader's `~pkg` as the package, and leaves `~/…` to the aliases", () => {
		const entry = write(dir, "src/index.css", "");
		write(dir, "node_modules/@acme/theme/package.json", json({ name: "@acme/theme" }));
		const packaged = write(dir, "node_modules/@acme/theme/tokens.css", BRAND_COLOR);
		const resolve = createNodeImportResolver({ cwd: dir });
		expect(fileOf(resolve("~@acme/theme/tokens.css", entry))?.path).toBe(packaged);
		expect(fileOf(resolve("~/tokens.css", entry))).toBeNull();
		write(dir, "rainbowindex.json", json({ aliases: { "~": "src" } }));
		const own = write(dir, "src/tokens.css", "");
		expect(fileOf(resolve("~/tokens.css", entry))?.path).toBe(own);
	});

	it("reads rainbowindex.json from the project's root, and the aliases given in code first", () => {
		const entry = write(dir, "app/styles/index.css", "");
		write(dir, "rainbowindex.json", json({ aliases: { "@": "app" } }));
		const fromFile = write(dir, "app/tokens.css", "");
		const fromCode = write(dir, "design/tokens.css", "");
		expect(fileOf(createNodeImportResolver({ cwd: dir })("@/tokens.css", entry))?.path).toBe(
			fromFile,
		);
		expect(
			fileOf(
				createNodeImportResolver({ cwd: dir, aliases: { "@": join(dir, "design") } })(
					"@/tokens.css",
					entry,
				),
			)?.path,
		).toBe(fromCode);
		// No project named, so no rainbowindex.json.
		expect(
			fileOf(createNodeImportResolver({ cwd: dir, root: null })("@/tokens.css", entry)),
		).toBeNull();
	});

	it("stops at an alias target over the size limit rather than opening a package instead", () => {
		const entry = write(dir, "src/index.css", "");
		write(
			dir,
			"tsconfig.json",
			json({ compilerOptions: { paths: { "theme/*": ["./src/theme/*"] } } }),
		);
		write(dir, "src/theme/tokens.css", `/*${"x".repeat(5 * 1024 * 1024)}*/`);
		write(dir, "node_modules/theme/package.json", json({ name: "theme" }));
		write(dir, "node_modules/theme/tokens.css", "/* the package's */");
		expect(fileOf(createNodeImportResolver({ cwd: dir })("theme/tokens.css", entry))).toBeNull();
	});

	it("reads a component that imports the entry through an alias as the consumer it is, with no project to ask", () => {
		// Without the set, whether the file an import reached is a package's decides
		// the guess: a stylesheet reaching its theme only through a file of its own
		// project that says a stylesheet is built there is that file's consumer. So
		// the file an alias opens has to be marked the project's own, whatever the
		// specifier's shape.
		const card = write(
			dir,
			"src/components/card.css",
			'@import "@/styles/app.css";\n.card { color: red; }\n',
		);
		write(dir, "tsconfig.json", json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
		write(dir, "src/styles/app.css", BRAND_THEME);
		const kind = stylesheetKind({
			css: readFileSync(card, "utf8"),
			resolve: createNodeImportResolver({ cwd: dir }),
			from: card,
		});
		expect(kind.themeSources).toEqual([join(dir, "src/styles/app.css")]);
		expect(kind.entry).toBe(false);
	});

	it("keeps an aliased file's comments, as it keeps any of the project's own — a `ri-disable` among them", () => {
		const entry = write(dir, "src/index.css", "");
		write(dir, "tsconfig.json", json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
		write(dir, "src/tokens.css", `/* ri-disable RI-1106 */\n${BRAND_COLOR}`);
		write(dir, "node_modules/pkg/package.json", json({ name: "pkg" }));
		write(
			dir,
			"node_modules/pkg/theme.css",
			"/* the package's note */\n@color { accent: 0.2 200; }",
		);
		const { css } = inlineDirectiveImports('@import "@/tokens.css";\n@import "pkg/theme.css";', {
			resolve: createNodeImportResolver({ cwd: dir }),
			from: entry,
		});
		expect(css).toContain("ri-disable RI-1106");
		expect(css).not.toContain("the package's note");
	});

	it("reads an edited tsconfig on the next import", () => {
		const entry = write(dir, "src/index.css", "");
		write(dir, "tsconfig.json", json({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }));
		const first = write(dir, "src/tokens.css", "");
		const second = write(dir, "lib/tokens.css", "");
		expect(fileOf(createNodeImportResolver({ cwd: dir })("@/tokens.css", entry))?.path).toBe(first);
		// A different size, and so a different file for any mtime resolution.
		write(
			dir,
			"tsconfig.json",
			json({ compilerOptions: { paths: { "@/*": ["./lib/*"] } }, extra: 1 }),
		);
		const stamp = new Date(Date.now() + 5_000);
		// Moved forward explicitly: two writes inside one mtime tick look like none.
		utimesSync(join(dir, "tsconfig.json"), stamp, stamp);
		expect(fileOf(createNodeImportResolver({ cwd: dir })("@/tokens.css", entry))?.path).toBe(
			second,
		);
	});
});

/**
 * The shapes the frameworks' own templates write, config for config: what a
 * project gets from `create-next-app`, from create-vite's react-ts template
 * after shadcn's setup, from `sv create`, and from `nuxi init` — each with its
 * entry importing a token file through the alias the template declares.
 */
describe("the frameworks' templates", () => {
	/** The file `specifier`, imported from `importer` in a project laid out as `layout`, opens. */
	const opened = (
		layout: Readonly<Record<string, string>>,
		importer: string,
		specifier: string,
	): string | undefined => {
		const root = testProject(layout, { perTest: true });
		const read = fileOf(createNodeImportResolver({ cwd: root })(specifier, join(root, importer)));
		return read === null ? undefined : posixRelative(root, read.path);
	};

	const VITE_APP = (paths: boolean) => `{
  "compilerOptions": {
    "tsBuildInfoFile": "./node_modules/.tmp/tsconfig.app.tsbuildinfo",
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "skipLibCheck": true,

    /* Bundler mode */
    "moduleResolution": "bundler",
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "jsx": "react-jsx",

    /* Linting */
    "strict": true,
    "noUncheckedSideEffectImports": true${paths ? ',\n\n    "baseUrl": ".",\n    "paths": {\n      "@/*": [\n        "./src/*"\n      ]\n    }' : ""}
  },
  "include": ["src"]
}
`;

	it("Next.js: `@/*` to `./src/*` with no `baseUrl`", () => {
		expect(
			opened(
				{
					"tsconfig.json": json({
						compilerOptions: {
							target: "ES2017",
							moduleResolution: "bundler",
							plugins: [{ name: "next" }],
							paths: { "@/*": ["./src/*"] },
						},
						include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
					}),
					"src/app/globals.css": "",
					"src/styles/tokens.css": "",
				},
				"src/app/globals.css",
				"@/styles/tokens.css",
			),
		).toBe("src/styles/tokens.css");
	});

	it("create-vite react-ts after shadcn's setup: `paths` in the solution-style root and in tsconfig.app.json", () => {
		expect(
			opened(
				{
					"tsconfig.json": `{
  "files": [],
  "references": [
    { "path": "./tsconfig.app.json" },
    { "path": "./tsconfig.node.json" }
  ],
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  }
}
`,
					"tsconfig.app.json": VITE_APP(true),
					"tsconfig.node.json": VITE_APP(false),
					"src/index.css": "",
					"src/styles/tokens.css": "",
				},
				"src/index.css",
				"@/styles/tokens.css",
			),
		).toBe("src/styles/tokens.css");
	});

	it("create-vite react-ts with `paths` in tsconfig.app.json alone, behind the solution-style root", () => {
		expect(
			opened(
				{
					"tsconfig.json": json({
						files: [],
						references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }],
					}),
					"tsconfig.app.json": VITE_APP(true),
					"tsconfig.node.json": VITE_APP(false),
					"src/index.css": "",
					"src/styles/tokens.css": "",
				},
				"src/index.css",
				"@/styles/tokens.css",
			),
		).toBe("src/styles/tokens.css");
	});

	it("SvelteKit: the root extends .svelte-kit/tsconfig.json, whose `$lib` targets are relative to it", () => {
		const layout = {
			"tsconfig.json": `{
	"extends": "./.svelte-kit/tsconfig.json",
	"compilerOptions": {
		"allowJs": true,
		"checkJs": true,
		"strict": true,
		"moduleResolution": "bundler"
	}
	// Path aliases are handled by https://svelte.dev/docs/kit/configuration#alias
	// except $lib which is handled by https://svelte.dev/docs/kit/configuration#files
}
`,
			".svelte-kit/tsconfig.json": json({
				compilerOptions: {
					paths: {
						$lib: ["../src/lib"],
						"$lib/*": ["../src/lib/*"],
						"$app/types": ["./types/index.d.ts"],
					},
					rootDirs: ["..", "./types"],
				},
			}),
			"src/app.css": "",
			"src/lib/styles/tokens.css": "",
		};
		expect(opened(layout, "src/app.css", "$lib/styles/tokens.css")).toBe(
			"src/lib/styles/tokens.css",
		);
	});

	it("Nuxt 3: the root extends .nuxt/tsconfig.json, which maps `~`, `~/*`, `@` and `@/*` to the root", () => {
		const layout = {
			"tsconfig.json":
				'{\n  // https://nuxt.com/docs/guide/concepts/typescript\n  "extends": "./.nuxt/tsconfig.json"\n}\n',
			".nuxt/tsconfig.json": json({
				compilerOptions: {
					paths: {
						"~": [".."],
						"~/*": ["../*"],
						"@": [".."],
						"@/*": ["../*"],
						"~~": [".."],
						"~~/*": ["../*"],
						assets: ["../assets"],
						"assets/*": ["../assets/*"],
					},
				},
			}),
			"assets/css/main.css": "",
			"assets/css/tokens.css": "",
		};
		expect(opened(layout, "assets/css/main.css", "~/assets/css/tokens.css")).toBe(
			"assets/css/tokens.css",
		);
		expect(opened(layout, "assets/css/main.css", "@/assets/css/tokens.css")).toBe(
			"assets/css/tokens.css",
		);
	});

	it("Nuxt 4: a solution-style root whose first reference, in .nuxt/, maps `~/*` to app/", () => {
		const layout = {
			"tsconfig.json": `{
  // https://nuxt.com/docs/guide/concepts/typescript
  "files": [],
  "references": [
    { "path": "./.nuxt/tsconfig.app.json" },
    { "path": "./.nuxt/tsconfig.server.json" },
    { "path": "./.nuxt/tsconfig.node.json" }
  ]
}
`,
			".nuxt/tsconfig.app.json": json({
				compilerOptions: { paths: { "~": ["../app"], "~/*": ["../app/*"], "~~/*": ["../*"] } },
			}),
			".nuxt/tsconfig.server.json": json({
				compilerOptions: { paths: { "~/*": ["../server/*"] } },
			}),
			".nuxt/tsconfig.node.json": json({ compilerOptions: {} }),
			"app/assets/css/main.css": "",
			"app/assets/css/tokens.css": "",
		};
		expect(opened(layout, "app/assets/css/main.css", "~/assets/css/tokens.css")).toBe(
			"app/assets/css/tokens.css",
		);
	});
});
