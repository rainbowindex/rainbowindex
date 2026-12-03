/**
 * The entry model's table of project shapes, for entry-model.test.ts: each row
 * a real tree, the entry its lookup has to name, and what each of the
 * project's stylesheets is.
 */

import { dirname, join } from "node:path";
import { ADMIN_COLOR, BRAND_COLOR, RADII } from "../helpers/fixture-css.js";
import { ACTIVATE, testProject, write } from "../helpers/test-project.js";
import { opens } from "./entry-model.bundler.js";

export const PKG = '{"name":"ri-shape","private":true,"type":"module"}\n';
export const APP =
	'export const App = () => <h1 className="bg-brand-500 p-4 rounded-card">hi</h1>;\n';
export const H1 = "h1 {\n\tfont-size: 2rem;\n}\n";
export const CARD = ".card {\n\t@apply bg-brand-500 p-4;\n}\n";

/** `files` in the one app most rows are: its manifest and the component that writes the classes. */
const app = (files: Readonly<Record<string, string>>): Readonly<Record<string, string>> => ({
	"package.json": PKG,
	"src/App.tsx": APP,
	...files,
});

/** What one stylesheet is, in the only two kinds there are. */
export type Kind = "entry" | "referencing";

export interface Shape {
	/** What the shape is, in the words the rule is written in. */
	readonly why: string;
	readonly files: Readonly<Record<string, string>>;
	/** The app root, when the tree is a monorepo and the project is not at the top. */
	readonly cwd?: string;
	/** `@vk/ds` → the folder it links to, the way pnpm wires a workspace package. */
	readonly links?: Readonly<Record<string, string>>;
	/** `src/theme` → the folder of the project it is another spelling of. */
	readonly folderLinks?: Readonly<Record<string, string>>;
	/** `findCSSEntry` and `entryOnDisk`, cwd-relative — one lookup, one answer. */
	readonly entry: string;
	/** Every one of the project's own stylesheets, and what it is. */
	readonly kinds: Readonly<Record<string, Kind>>;
	/**
	 * Paths that are another spelling of one of those stylesheets — through a
	 * symlinked folder — and the kind the file is. A bundler may hand the file
	 * over by either, and the answer must not depend on which.
	 */
	readonly secondSpellings?: Readonly<Record<string, Kind>>;
	/** The stylesheet an app links, whose bundle must hold one of everything. */
	readonly linked: string;
	/**
	 * How many times the bundle declares the theme's `--color-brand-500`. One,
	 * unless the shape is one where the compiler cannot read that token at all —
	 * which is a row of its own and says so in `note`.
	 */
	readonly brandToken?: number;
	/**
	 * The codes the entry's own pass reports, so a shape the compiler cannot read
	 * through is never silent — and nothing else, but RI-1619 where the row has
	 * a `secondEntry`.
	 */
	readonly warns?: readonly string[];
	/**
	 * The stylesheet the lookup found, judged an entry, and did not choose —
	 * cwd-relative. A project has one entry; this is the row where it has two, and
	 * RI-1619 has to name both.
	 */
	readonly secondEntry?: string;
	/**
	 * The candidate the walk passed over, cwd-relative, and the import it could
	 * not read: the row where RI-1620 has to be reported, by the lookup, by that
	 * file's own PostCSS pass and in the lint session's diagnostics.
	 */
	readonly passedOver?: { readonly candidate: string; readonly unread: string };
	/**
	 * The import nothing could read is written as an alias, so every diagnostic
	 * about it — RI-1620 for the candidate passed over, RI-1041 in a compile —
	 * names the places to declare one the compiler reads: tsconfig `paths` and
	 * rainbowindex.json `aliases`. Never naming the entry with `css`, which
	 * leaves the import unread. A row whose unread import is a path names
	 * neither place.
	 */
	readonly aliasFix?: boolean;
	/** A class the project's theme has to answer, for the lint session. */
	readonly role?: string;
	/** A class the project's theme must NOT answer, and the bundle must not declare. */
	readonly unknownRole?: string;
	/**
	 * The app's Vite `resolve.alias`, as `find` → a folder of the project. Only
	 * Vite knows it, so only the Vite leg reads it — the way the Vite plugin hands
	 * the PostCSS plugin Vite's own reading of an `@import`.
	 */
	readonly viteAlias?: Readonly<Record<string, string>>;
	/** Why this row's answer is a convention rather than a fact. */
	readonly note?: string;
	/** Whether the machine can have the shape at all; a row without it runs everywhere. */
	readonly requires?: () => boolean;
}

/**
 * Whether the filesystem under `tmpdir()` opens one file under two cases, which
 * macOS APFS and Windows NTFS do and Linux ext4 does not — a property of the
 * volume rather than of `process.platform`.
 */
function opensEitherCase(): boolean {
	const probe = write(testProject(), "probe.css", "");
	return opens(join(dirname(probe), "Probe.css")) === probe;
}

/** An entry whose one token import goes through `@`, the spelling a Vite or Next.js project writes. */
export const ALIAS_BARREL = `@import "@/styles/tokens.css";\n${H1}`;
/** The token file {@link ALIAS_BARREL}'s import means, at `src/styles/tokens.css`. */
export const ALIAS_TOKENS = `${BRAND_COLOR}${RADII}`;

/** {@link ALIAS_BARREL} at `src/index.css`, and the token file it means. */
function aliasBarrel(): Readonly<Record<string, string>> {
	return app({
		"src/index.css": ALIAS_BARREL,
		"src/styles/tokens.css": ALIAS_TOKENS,
	});
}

/** A component rule with nothing of Rainbow Index's in it: plain CSS reading a token. */
const PLAIN_CARD = ".card {\n\tcolor: var(--color-brand-500);\n}\n";

/**
 * A plain stylesheet on the first candidate path — no directive, one `@import`
 * the resolver cannot open — with the project's real entry off the candidate
 * paths, where only the walk finds it.
 */
function plainCandidateBesideTheEntry(
	specifier: string,
	partial: Readonly<Record<string, string>> = {},
): Pick<Shape, "files" | "entry" | "kinds" | "linked" | "passedOver" | "role" | "note"> {
	return {
		files: app({
			"src/index.css": `@import "${specifier}";\nbody {\n\tmargin: 0;\n}\n`,
			...partial,
			"lib/styles/main.css": `${BRAND_COLOR}${RADII}${H1}`,
		}),
		entry: "lib/styles/main.css",
		kinds: {
			"lib/styles/main.css": "entry",
			"src/index.css": "referencing",
			...Object.fromEntries(
				Object.keys(partial).map((path): [string, Kind] => [path, "referencing"]),
			),
		},
		linked: "lib/styles/main.css",
		passedOver: { candidate: "src/index.css", unread: specifier },
		role: "bg-brand-500",
		note:
			"A candidate path that holds only a guess — a stylesheet whose one claim is an `@import` " +
			"nothing could open — is provisional: the walk is read, and the guess stands only when the " +
			"walk settles nothing either, as in “a pure barrel whose token import names a file that is " +
			"not there”. What the plain stylesheet holds itself is not in what is built from the entry, " +
			"so the walk's answer is reported (RI-1620), naming the candidate and the import it could " +
			"not read.",
	};
}

/** A pure barrel: an entry that is a list of imports and a rule, its theme in `src/tokens.css`. */
function barrel(imports: string, partial = "src/tokens.css"): Readonly<Record<string, string>> {
	return app({
		"src/index.css": `${imports}\n${H1}`,
		[partial]: `${BRAND_COLOR}${RADII}`,
	});
}

/**
 * The pure barrel with each conditioned spelling of its one import, and with
 * Tailwind's layer-order preamble — the pattern Tailwind documents for putting a
 * theme in a layer. None of them has anything of Rainbow Index's in its own text,
 * so its candidacy comes from what it imports alone.
 */
function conditionedBarrels(): Record<string, Shape> {
	const spellings: ReadonlyArray<[string, string, string]> = [
		["`layer(base)`", '@import "./tokens.css" layer(base);', "src/tokens.css"],
		["a media query", '@import "./tokens.css" screen;', "src/tokens.css"],
		[
			"`url()` and `supports()`",
			'@import url("./tokens.css") supports(display: grid);',
			"src/tokens.css",
		],
		[
			"Tailwind's layer order and `layer(theme)`",
			'@layer theme, base, components, utilities;\n@import "./theme.css" layer(theme);',
			"src/theme.css",
		],
	];
	return Object.fromEntries(
		spellings.map(([spelling, imports, partial]): [string, Shape] => [
			`a pure barrel whose token import carries ${spelling}`,
			{
				why: "the entry is a list of imports and a rule; the condition wraps the partial the way postcss-import wraps it, and the theme is read out of the wrapper",
				files: barrel(imports, partial),
				entry: "src/index.css",
				kinds: { "src/index.css": "entry", [partial]: "referencing" },
				linked: "src/index.css",
				warns: ["RI-1036"],
				role: "bg-brand-500",
			},
		]),
	);
}

export const SHAPES: Readonly<Record<string, Shape>> = {
	"a component that imports an entry carrying the package import": {
		why: "the shape the documented entry is written in, with a component beside it",
		files: app({
			"src/styles/app.css": `${ACTIVATE}${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "../styles/app.css";\n${CARD}`,
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
	},

	"a component that imports an entry that activates through its own directives": {
		why: "the same shape with the package import gone — the entry declares a theme and says nothing about where it is built",
		files: app({
			"src/styles/app.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "../styles/app.css";\n${CARD}`,
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
	},

	"a component that imports the entry in a different case": {
		why: '`@import "../Index.css"` opens `src/index.css` on a case-insensitive filesystem, so the resolver has to hand back the file it opened rather than the specifier\'s spelling, or the component declares a theme nothing covers and compiles as a second entry',
		files: app({
			"src/index.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "../Index.css";\n${CARD}`,
		}),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
		requires: opensEitherCase,
		note: "Only a filesystem that folds case has the shape at all; the symlinked-folder rows are the same defect where every filesystem has it.",
	},

	"a component that imports a directive entry, both off the candidate paths": {
		why: "the same again with nothing on a candidate path, so the walk decides and the component sorts first",
		files: app({
			"src/css/zz-theme.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/css/a-card.css": `@import "./zz-theme.css";\n${CARD}`,
		}),
		entry: "src/css/zz-theme.css",
		kinds: { "src/css/zz-theme.css": "entry", "src/css/a-card.css": "referencing" },
		linked: "src/css/a-card.css",
		role: "bg-brand-500",
	},

	"a component that imports an entry carrying the package import, both off the candidate paths": {
		why: "the walk again, with the documented entry: what the entry says about itself does not decide it, since the component reaches its whole theme through that one file",
		files: app({
			"src/css/zz-theme.css": `${ACTIVATE}${BRAND_COLOR}${RADII}${H1}`,
			"src/css/a-card.css": `@import "./zz-theme.css";\n${CARD}`,
		}),
		entry: "src/css/zz-theme.css",
		kinds: { "src/css/zz-theme.css": "entry", "src/css/a-card.css": "referencing" },
		linked: "src/css/a-card.css",
		role: "bg-brand-500",
	},

	"a CSS module that imports a directive entry": {
		why: "a bundler hands a `.module.css` over on its own, and the naming convention keeps it off the lookup entirely",
		files: app({
			"src/styles/app.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/Card.module.css": `@import "../styles/app.css";\n${CARD}`,
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/Card.module.css": "referencing" },
		linked: "src/components/Card.module.css",
		role: "bg-brand-500",
	},

	"a CSS module with a `@reference` and a `@utility` of its own": {
		why: "the one shape that declares a theme and is still not an entry: the at-rule names the theme it expands against",
		files: app({
			"src/styles/app.css": `${ACTIVATE}${BRAND_COLOR}${RADII}${H1}`,
			"src/components/Button.module.css":
				'@reference "../styles/app.css";\n@utility local-pad {\n\tpadding: 3rem;\n}\n.btn {\n\t@apply bg-brand-500 local-pad;\n}\n',
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/Button.module.css": "referencing" },
		linked: "src/styles/app.css",
		role: "bg-brand-500",
	},

	"an entry whose whole theme arrives through two partials": {
		why: "no Rainbow Index content of its own at all, which is how a project that keeps its entry as a list of imports is written",
		files: app({
			"src/styles/app.css": `@import "./tokens.css";\n@import "./base.css";\n${H1}`,
			"src/styles/tokens.css": BRAND_COLOR,
			"src/styles/base.css": RADII,
		}),
		entry: "src/styles/app.css",
		kinds: {
			"src/styles/app.css": "entry",
			"src/styles/tokens.css": "referencing",
			"src/styles/base.css": "referencing",
		},
		linked: "src/styles/app.css",
		role: "rounded-card",
	},

	"a package import inside a token file the conventional entry imports": {
		why: "the entry the project names, with the statement that means `build a stylesheet here` one file below it",
		files: app({
			"src/index.css": `@import "./css/tokens.css";\n.btn {\n\t@apply px-4;\n}\n${H1}`,
			"src/css/tokens.css": `${ACTIVATE}${BRAND_COLOR}${RADII}`,
		}),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/css/tokens.css": "referencing" },
		linked: "src/index.css",
		role: "bg-brand-500",
	},

	"a monorepo whose theme is a workspace package": {
		why: "the theme is not the project's file at all, so nothing in the app declares one",
		files: {
			"package.json": PKG,
			"apps/web/package.json": '{"name":"@vk/web","private":true,"type":"module"}\n',
			"apps/web/src/App.tsx": APP,
			"apps/web/src/styles/app.css": `${ACTIVATE}@import "@vk/theme/theme.css";\n${H1}`,
			"apps/web/src/components/card.css": `@import "../styles/app.css";\n${CARD}`,
			"packages/theme/package.json":
				'{"name":"@vk/theme","private":true,"type":"module","exports":{"./theme.css":"./theme.css"}}\n',
			"packages/theme/theme.css": `${BRAND_COLOR}${RADII}`,
		},
		cwd: "apps/web",
		links: { "@vk/theme": "packages/theme" },
		entry: "src/styles/app.css",
		kinds: {
			"src/styles/app.css": "entry",
			"src/components/card.css": "referencing",
			// The package's own stylesheet, handed over by a bundler that compiles a
			// dependency's CSS on its own. It is a partial of this app's entry like
			// any other file the entry imports, so it emits nothing generated.
			"../../packages/theme/theme.css": "referencing",
		},
		linked: "src/components/card.css",
		role: "rounded-card",
	},

	"a monorepo whose theme is a package carrying the package import": {
		why: "the same, with the one statement about where a stylesheet is built living inside the package",
		files: {
			"package.json": PKG,
			"apps/web/package.json": '{"name":"@vk/web","private":true,"type":"module"}\n',
			"apps/web/src/App.tsx": APP,
			"apps/web/src/styles/app.css": `@import "@vk/ds/theme.css";\n${H1}`,
			"apps/web/src/components/card.css": `@import "../styles/app.css";\n${CARD}`,
			"packages/theme/package.json":
				'{"name":"@vk/ds","private":true,"type":"module","exports":{"./theme.css":"./theme.css"}}\n',
			"packages/theme/theme.css": `${ACTIVATE}${BRAND_COLOR}${RADII}`,
		},
		cwd: "apps/web",
		links: { "@vk/ds": "packages/theme" },
		entry: "src/styles/app.css",
		kinds: {
			"src/styles/app.css": "entry",
			"src/components/card.css": "referencing",
			"../../packages/theme/theme.css": "referencing",
		},
		linked: "src/components/card.css",
		role: "rounded-card",
	},

	"a component that imports the entry through a second spelling of its path": {
		why: "the import opens the entry through a symlinked folder, so the resolver hands back a path the entry lookup never names — one file, two spellings",
		files: app({
			"src/styles/app.css": `@import "./tokens.css";\n${H1}`,
			"src/styles/tokens.css": `${BRAND_COLOR}${RADII}`,
			"src/components/card.css": `@import "../theme/app.css";\n${CARD}`,
		}),
		folderLinks: { "src/theme": "src/styles" },
		entry: "src/styles/app.css",
		kinds: {
			"src/styles/app.css": "entry",
			"src/styles/tokens.css": "referencing",
			"src/components/card.css": "referencing",
		},
		// The same two files a bundler may hand over under the other spelling,
		// which has to make no difference: the entry is still the entry, and the
		// partial is still inside it.
		secondSpellings: { "src/theme/app.css": "entry", "src/theme/tokens.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
		note:
			"Compared as written, the component's import does not name the entry, and the component is " +
			"an entry of its own. The answer is the same only because every side of the comparison " +
			"canonicalises the path (src/project/file-identity.ts): the resolver's answer, the lookup's " +
			"candidate paths and the file the plugin is handed. A differing case (`../Index.css`) is " +
			"the same shape on a case-insensitive filesystem, and has a test of its own below the " +
			"table.",
	},

	"an entry whose candidate path runs through a symlinked folder": {
		why: "the lookup finds the entry at a candidate path the filesystem calls something else, and the component imports it by the candidate path",
		files: app({
			"design/app.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "../styles/app.css";\n${CARD}`,
		}),
		folderLinks: { "src/styles": "design" },
		// The lookup answers with the file, not with the candidate path it was found
		// at: the file is what every `@import` of it resolves to.
		entry: "design/app.css",
		kinds: { "design/app.css": "entry", "src/components/card.css": "referencing" },
		secondSpellings: { "src/styles/app.css": "entry" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
		note:
			"The mirror of “a component that imports the entry through a second spelling of its path”, " +
			"and the reason canonicalising happens on every side at once: there the component's import " +
			"is the second spelling, here the lookup's own candidate path is. Canonicalise only the " +
			"resolver and this component compiles as a second entry; canonicalise only the lookup and " +
			"that one does.",
	},

	"an entry whose token partial is imported conditionally": {
		why: "`layer(base)` on the import is a condition every bundler reads through, wrapping the file in `@layer base`, so the compiler reads through it too",
		files: app({
			"src/index.css": `@import "./css/tokens.css" layer(base);\n.btn {\n\t@apply px-4;\n}\n${H1}`,
			"src/css/tokens.css": `${BRAND_COLOR}${RADII}`,
		}),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/css/tokens.css": "referencing" },
		linked: "src/index.css",
		warns: ["RI-1036"],
		role: "bg-brand-500",
		note:
			"Every bundler reads through the condition — postcss-import, and so Vite, inlines the file " +
			"inside the at-rule it spells — so the compiler does too: the tokens are the entry's theme " +
			"in every pipeline, the partial is inside the entry's output and so referencing, and each " +
			"directive says the layer does not apply to it (RI-1036).",
	},

	...conditionedBarrels(),

	"a pure barrel whose token import carries a resource query": {
		why: "`./tokens.css?v=2` opens `./tokens.css` under webpack and Vite alike, so the query is dropped for resolution and nothing else",
		files: barrel('@import "./tokens.css?v=2";'),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/tokens.css": "referencing" },
		linked: "src/index.css",
		role: "bg-brand-500",
		note:
			"Resolved with the query, the import would name no file: the barrel would reach no theme, " +
			"and the token partial would be taken for the entry with the barrel's `h1` dropped. Vite " +
			"leaves such an import for the browser, and the Vite leg does the same.",
	},

	"a pure barrel whose token import carries a fragment": {
		why: "`./tokens.css#x` is the same file, for the same reason",
		files: barrel('@import "./tokens.css#x";'),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/tokens.css": "referencing" },
		linked: "src/index.css",
		role: "bg-brand-500",
	},

	"a pure barrel whose token import names a file that is not there": {
		why: "an `@import` nothing can open is a hole, not an absence — the barrel is still the only stylesheet that can be the entry, and it has to say what it could not read",
		files: app({
			"src/index.css": `@import "./tokens.css";\n${H1}`,
		}),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry" },
		linked: "src/index.css",
		brandToken: 0,
		warns: ["RI-1041"],
		role: "p-4",
		unknownRole: "bg-brand-500",
		note:
			"The one row whose theme is nowhere in the bundle, because the file the import names does " +
			"not exist. The barrel is still the entry, since nothing beside it shows a theme: its own " +
			"`h1` is compiled, `--spacing` is declared, and every pipeline reports RI-1041 rather than " +
			"handing the file back untouched. Vite refuses to build this project (`Unable to resolve " +
			"@import`); the Vite leg asks the plugin about the tree it would have had. Beside a " +
			"stylesheet that does show a theme the barrel is not chosen: a fact beats a possibility.",
	},

	"a plain stylesheet on a candidate path whose import goes through a bundler alias": {
		why: '`@import "@/fonts.css"` is Vite\'s most common spelling, and the resolver cannot follow it — so the candidate is a guess, and the entry off the candidate paths has to be walked to',
		...plainCandidateBesideTheEntry("@/fonts.css", {
			"src/fonts.css": "body {\n\tfont-family: serif;\n}\n",
		}),
		aliasFix: true,
	},

	"a plain stylesheet on a candidate path whose import names a file that is not there": {
		why: "the same guess with the file genuinely missing, beside the project's entry off the candidate paths",
		...plainCandidateBesideTheEntry("./reset.css"),
	},

	"a barrel whose token import goes through an alias tsconfig declares": {
		why: "`@/*` in tsconfig `paths` is where almost every project declares the alias — Next.js, create-vite with shadcn, SvelteKit and Nuxt all do — so the compiler reads it there, the way TypeScript does",
		files: {
			...aliasBarrel(),
			"tsconfig.json":
				'{\n\t// the shape create-next-app writes\n\t"compilerOptions": { "paths": { "@/*": ["./src/*"] } },\n}\n',
		},
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/styles/tokens.css": "referencing" },
		linked: "src/index.css",
		viteAlias: { "@": "src" },
		role: "bg-brand-500",
		note:
			"Read where the project declares it, the alias lets the barrel reach its theme, and every " +
			"pipeline agrees with `vite build`. Unread, the lookup would take the token file for the " +
			"entry and drop the barrel's `h1`.",
	},

	"a barrel whose token import goes through an alias rainbowindex.json declares": {
		why: "`aliases` in rainbowindex.json is the alias no tsconfig declares — a Vite `resolve.alias` written down where every surface can read it",
		files: { ...aliasBarrel(), "rainbowindex.json": '{ "aliases": { "@": "src" } }\n' },
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/styles/tokens.css": "referencing" },
		linked: "src/index.css",
		viteAlias: { "@": "src" },
		role: "bg-brand-500",
	},

	"a barrel whose token import goes through an alias nothing declares, named the entry by `css`": {
		why: "`css` in rainbowindex.json names the entry, which every lookup takes before a candidate path — but it cannot make the alias readable",
		files: { ...aliasBarrel(), "rainbowindex.json": '{ "css": "src/index.css" }\n' },
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/styles/tokens.css": "entry" },
		linked: "src/index.css",
		viteAlias: { "@": "src" },
		brandToken: 0,
		warns: ["RI-1041"],
		secondEntry: "src/styles/tokens.css",
		aliasFix: true,
		role: "p-4",
		unknownRole: "bg-brand-500",
		note:
			"`css` settles which file is the entry, and nothing else: the import is still one nothing " +
			"opens, so the tokens are missing and RI-1041 says how to declare the alias — naming the " +
			"entry, which already names the file the import is in, is no fix. The token file is then a " +
			"stylesheet the entry does not cover, so its own pass compiles it as an entry, and RI-1619 " +
			"names the two. Declaring the alias is the fix (the tsconfig and rainbowindex.json rows); " +
			"`css` is for an entry the lookup cannot find. Under Vite, which reads its own alias, the " +
			"build is whole.",
	},

	"a barrel whose token import goes through an alias nothing declares": {
		why: "nothing says where `@` points, so the barrel is only a guess, and the walk finds the token file the import meant",
		files: aliasBarrel(),
		entry: "src/styles/tokens.css",
		kinds: { "src/styles/tokens.css": "entry", "src/index.css": "referencing" },
		linked: "src/styles/tokens.css",
		passedOver: { candidate: "src/index.css", unread: "@/styles/tokens.css" },
		aliasFix: true,
		role: "bg-brand-500",
		note:
			"The app links the barrel, whose own `h1` is not in what is built from the token file — so " +
			"the answer is reported (RI-1620) rather than taken in silence, naming the two places to " +
			"declare an alias the compiler reads. Vite reads its own alias, so `vite build` is whole: " +
			"this row is every other surface's answer.",
	},

	"a pure barrel whose token import is a path from the project's root": {
		why: '`@import "/src/tokens.css"` is read from the root by Vite (and webpack 5), so the compiler reads it from there too',
		files: barrel('@import "/src/tokens.css";'),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/tokens.css": "referencing" },
		linked: "src/index.css",
		role: "bg-brand-500",
		note:
			"Read as a URL, the import would leave the barrel reaching nothing and the token partial " +
			"taken for the entry. A root-relative path that names no file of the project is still the " +
			"URL it is written as, and is left for the browser.",
	},

	"a component with no `@apply` that imports the entry by a path from the project's root": {
		why: "the plain component again, with the spelling Vite projects write — `/src/…` rather than `../` — so under Vite its own source still says what it is",
		files: app({
			"src/styles/app.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "/src/styles/app.css";\n${PLAIN_CARD}`,
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
		note:
			"Under Vite the plugin is handed the tree Vite made of the component — the entry inlined, " +
			"`@color` and all — so it judges the component by its own source, which reaches the entry " +
			"through the root-relative path. The alias spelling needs Vite's own aliases, which only " +
			"the Vite plugin has: the next row, and a real `vite build` in " +
			"__tests__/integrations/vite-css-modules.test.ts.",
	},

	"a component with no `@apply` that imports the entry through a Vite alias": {
		why: "`@import \"@/styles/app.css\"` is how a Vite project spells it, and only Vite's config knows `@` — so under Vite the plugin reads the import with Vite's aliases",
		files: app({
			"src/styles/app.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "@/styles/app.css";\n${PLAIN_CARD}`,
		}),
		viteAlias: { "@": "src" },
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/styles/app.css",
		role: "bg-brand-500",
		note:
			"Everywhere but Vite the alias opens nothing, the component reaches nothing of ours, and it " +
			"is handed back as the plain CSS it is; under Vite the plugin reads the import with Vite's " +
			"aliases, and the component is the referencing stylesheet it is. The app links the entry: a " +
			"per-file pipeline that cannot follow `@` has no bundle to assemble from the component.",
	},

	"a component with no `@apply` that imports the entry's token partial through a Vite alias": {
		why: "the same alias, to the partial the entry assembles",
		files: app({
			"src/index.css": `@import "./styles/tokens.css";\n${H1}`,
			"src/styles/tokens.css": `${BRAND_COLOR}${RADII}`,
			"src/components/card.css": `@import "@/styles/tokens.css";\n${PLAIN_CARD}`,
		}),
		viteAlias: { "@": "src" },
		entry: "src/index.css",
		kinds: {
			"src/index.css": "entry",
			"src/styles/tokens.css": "referencing",
			"src/components/card.css": "referencing",
		},
		linked: "src/index.css",
		role: "bg-brand-500",
	},

	"a component with no `@apply` that imports a directive entry": {
		why: "the second row of this table with the component's `@apply` written as plain CSS — nothing of Rainbow Index's in its own text, so under Vite only its own source can say what it is",
		files: app({
			"src/styles/app.css": `${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "../styles/app.css";\n${PLAIN_CARD}`,
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
		note:
			"Under Vite the plugin is handed the text Vite made of the component, the entry inlined " +
			"into it. Judged by its own source, read through the inliner every other pipeline reads it " +
			"with, it is the component it is.",
	},

	"a component with no `@apply` that imports an entry carrying the package import": {
		why: "the same, with the documented entry",
		files: app({
			"src/styles/app.css": `${ACTIVATE}${BRAND_COLOR}${RADII}${H1}`,
			"src/components/card.css": `@import "../styles/app.css";\n${PLAIN_CARD}`,
		}),
		entry: "src/styles/app.css",
		kinds: { "src/styles/app.css": "entry", "src/components/card.css": "referencing" },
		linked: "src/components/card.css",
		role: "bg-brand-500",
	},

	"a component with no `@apply` that imports the entry's token partial": {
		why: "the component reaches the theme through the partial the entry assembles, so everything it would contribute is inside the entry's output",
		files: app({
			"src/index.css": `@import "./styles/tokens.css";\n${H1}`,
			"src/styles/tokens.css": `${BRAND_COLOR}${RADII}`,
			"src/components/card.css": `@import "../styles/tokens.css";\n${PLAIN_CARD}`,
		}),
		entry: "src/index.css",
		kinds: {
			"src/index.css": "entry",
			"src/styles/tokens.css": "referencing",
			"src/components/card.css": "referencing",
		},
		linked: "src/index.css",
		role: "bg-brand-500",
		note:
			"The app links the entry and the component. The Vite leg asks every referencing file, so " +
			"the component is asked there although it is not the file `linked` names.",
	},

	"an entry with a directive nested inside a conditional at-rule": {
		why: "a directive is read wherever it is written, so it has to be removed from wherever it was read — a directive left in the output is not CSS",
		files: app({
			"src/index.css": `@media print {\n${BRAND_COLOR}}\n${RADII}${H1}`,
		}),
		entry: "src/index.css",
		kinds: { "src/index.css": "entry" },
		linked: "src/index.css",
		warns: ["RI-1036"],
		role: "bg-brand-500",
		note:
			"The theme is resolved once at build time, so the `@media` around `@color` decides nothing " +
			"and RI-1036 says so. What the row holds is the other half: a directive is taken out of the " +
			"tree wherever it was read, because one left for the browser is an unknown at-rule. The " +
			"same nesting is what Vite makes of a conditional `@import` before the plugin runs; " +
			"`marks().raw` counts what escaped, in every row and every pipeline.",
	},

	"two stylesheets in one project, both entries": {
		why: "neither imports the other and each declares a theme the other does not reach, so both are entries and the project has two",
		files: {
			"package.json": PKG,
			"src/App.tsx":
				'export const App = () => <h1 className="bg-brand-500 bg-admin-500 rounded-box">hi</h1>;\n',
			"src/index.css": `${ACTIVATE}${BRAND_COLOR}${RADII}${H1}`,
			"src/styles/globals.css": `${ACTIVATE}${ADMIN_COLOR}@rounded {\n\tbox: 2rem;\n}\nh2 {\n\tfont-size: 1.5rem;\n}\n`,
		},
		entry: "src/index.css",
		kinds: { "src/index.css": "entry", "src/styles/globals.css": "entry" },
		linked: "src/index.css",
		secondEntry: "src/styles/globals.css",
		role: "bg-brand-500",
		unknownRole: "bg-admin-500",
		note:
			"A convention: the first candidate path wins, since one of them has to be the theme, so " +
			"`bg-admin-500` and `rounded-box`, which only `src/styles/globals.css` declares, compile to " +
			"nothing. RI-1619 says so, naming the file chosen and the one that was not. Two apps in one " +
			"tree are two projects, each answering in its own folder — the monorepo rows.",
	},

	"a theme split into a single partial, off the candidate paths": {
		why: "the mirror image the paths cannot settle: one stylesheet importing another's whole theme, with nothing on a candidate path to say which of them the app links",
		files: app({
			"src/css/zz-theme.css": `@import "./a-colors.css";\n${CARD}`,
			"src/css/a-colors.css": `${BRAND_COLOR}${RADII}`,
		}),
		entry: "src/css/zz-theme.css",
		kinds: { "src/css/zz-theme.css": "entry", "src/css/a-colors.css": "referencing" },
		linked: "src/css/zz-theme.css",
		role: "bg-brand-500",
		note:
			"A convention, not a fact: “a component that imports a directive entry, both off the " +
			"candidate paths” with the arrow reversed, where `zz-theme.css` carries the project's `h1` " +
			"and here `a-colors.css` is a bag of tokens. A partial's own rules are emitted where its " +
			"`@import` stands, above the importing file's preflight, so a file with rules can only be " +
			"the entry itself; a file with none has nothing that can land in the wrong place, and the " +
			"file the app links wins. Put the entry on a `CSS_ENTRY_CANDIDATES` path, or write `@import " +
			'"rainbowindex"` in it, and nothing here can reach it.',
	},
};
