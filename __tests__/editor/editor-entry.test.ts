/**
 * The published editor entry (src/entries/editor.ts), as a host loads it. Each
 * capability it lists keeps its promise, and a promise is what the entry adds:
 * the names it publishes are the modules' own, a session carries the member a
 * host calls, and a contract shape a host reads (a diagnostic's span, a frozen
 * lookup answer) holds. What each module does is its area suite's.
 */

import { describe, expect, onTestFinished, test } from "vitest";
import * as applyStatements from "../../src/editor/apply-statements.js";
import * as classText from "../../src/editor/class-text.js";
import * as cssText from "../../src/editor/css-text.js";
import * as declarations from "../../src/editor/declarations.js";
import * as editorScales from "../../src/editor/scales.js";
import * as editorSession from "../../src/editor/session.js";
import * as entry from "../../src/entries/editor.js";
import {
	CLASS_HELPER_NAMES,
	createEditorSession,
	CSS_ENTRY_CANDIDATES,
	createPathAliases,
	type Diagnostic,
	type EditorCapability,
	editorCapabilities,
	hasRIActivation,
	type ImportResolver,
	lookUpEntry,
	VARIANT_HELPER_NAMES,
	version,
} from "../../src/entries/editor.js";
import { CSS_ENTRY_CANDIDATES as PROJECT_CANDIDATES } from "../../src/project/css-entry.js";
import { extractClassesFromSource } from "../../src/scanner/class-extraction.js";
import { lookUpEntry as PROJECT_LOOKUP } from "../../src/project/compiler-entry.js";
import { answered } from "../../src/project/entry-lookup.js";
import type { EntryLookupFiles } from "../../src/project/host-files.js";
import * as themeScales from "../../src/theme/scales.js";
import * as grammar from "../../src/vocabulary/grammar.js";
import * as groups from "../../src/vocabulary/groups.js";
import { codesOf, hearing, ownCodes } from "../helpers/kit/diagnostics.js";
import { BRAND_COLOR as BRAND } from "../helpers/fixtures/fixture-css.js";
import { memoryTree } from "../helpers/fs/memory-tree.js";
import { freshImport } from "../helpers/fs/modules.js";
import { publishedNames } from "../helpers/checkout/repo.js";
import { spanned } from "../helpers/kit/spans.js";
import { ACTIVATE } from "../helpers/fs/test-project.js";

/** The editor entry as a host loads it. */
type EditorEntry = typeof entry;

/** The entry publishes `module`'s own `names`: each is the module's, not a copy. */
function expectPublishes<M>(
	e: EditorEntry,
	module: M,
	names: readonly (keyof M & keyof EditorEntry)[],
): void {
	for (const name of names) expect(e[name], String(name)).toBe(module[name]);
}

/** The entry's session is the editor's, and carries `member` for a host to call. */
function expectSessionHas(e: EditorEntry, member: keyof editorSession.EditorSession): void {
	expect(e.createEditorSession).toBe(editorSession.createEditorSession);
	expect(e.createEditorSession()[member]).toBeTypeOf("function");
}

/**
 * The lookup over `tree` (absolute path → text), read as a host reads its open
 * documents, with no resolver: the tree's `hostFiles` unless `files` says
 * otherwise.
 */
const lookUp = (
	tree: Readonly<Record<string, string>>,
	files: Partial<EntryLookupFiles> = {},
	e: Pick<EditorEntry, "lookUpEntry"> = entry,
) =>
	e.lookUpEntry({
		root: "/p",
		files: { ...memoryTree(tree, { root: "/p" }).hostFiles, ...files },
		resolve: () => null,
	});

/** A project whose candidate path only guesses, and the walk finds the entry. */
const PASSED_OVER = {
	"/p/src/index.css": '@import "./gone.css";\n',
	"/p/lib/theme.css": BRAND,
};

/**
 * What each capability promises, as the check a host relies on: keyed by the
 * roster's union, so a capability without a promise — or a promise for a name
 * the roster lacks — does not compile.
 */
const PROMISES: { readonly [C in EditorCapability]: (e: EditorEntry) => void } = {
	"class-candidates": (e) => {
		const content = '<div class="flex"></div>';
		const flex = e
			.extractClassCandidates({ path: "a.html", content })
			.find((c) => c.value === "flex");
		expect(spanned(content, flex)).toBe("flex");
	},
	"candidate-call-ids": (e) => {
		const [a, b] = e.extractClassCandidates({ path: "a.ts", content: 'ri("p-1 m-1");' });
		expect(a.callId).toBeTypeOf("number");
		expect(b.callId).toBe(a.callId);
	},
	"candidate-origin-provenance": (e) => {
		const candidates = e.extractClassCandidates({
			path: "a.ts",
			content: 'ri(/* mode */ "p-1");',
		});
		expect(candidates.find((c) => c.value === "mode")?.origin).toBe("plain");
	},
	"css-entry-detection": (e) => expect(e.CSS_ENTRY_CANDIDATES[0]).toBe("src/index.css"),
	"theme-analysis": (e) => expect(e.analyzeProjectCSS(BRAND).diagnostics).toEqual([]),
	"class-inspection": (e) => {
		expect(e.createEditorSession().inspector.validate("flex")).toEqual({ ok: true });
		expect(e.createEditorSession().inspector.explain("flex")?.css).toContain(".flex");
	},
	"variant-list": (e) => {
		expect(
			e
				.createEditorSession()
				.inspector.variants()
				.some((v) => v.name === "hover"),
		).toBe(true);
	},
	"class-enumeration": (e) => {
		expect(e.createEditorSession().enumerate().classes.length).toBeGreaterThan(1000);
	},
	"merge-analysis": (e) => {
		expect(e.createEditorSession().analyzeMerge(["px-2", "px-4"]).output).toBe("px-4");
	},
	"structured-diagnostics": (e) => {
		expect(e.warningCode("[RI-1106] a sentence")).toBe("RI-1106");
		const [first] = e.createEditorSession({ css: "@color { brand: banana fruit; }" }).diagnostics;
		expect(first.severity).toBe("warning");
	},
	"color-swatches": (e) => {
		const theme = e.analyzeProjectCSS(BRAND).theme;
		expect(e.resolveColorSwatch(theme, "brand", 500)?.light.hex).toMatch(/^#[0-9a-f]{6}$/);
		expect(e.createEditorSession({ css: BRAND }).swatch("brand")?.light.hex).toMatch(/^#/);
	},
	"editor-session": (e) => expect(e.createEditorSession().css).toBe(""),
	"diagnostic-suppression": (e) => {
		expect(e.isSuppressible("RI-1106")).toBe(true);
		expect(e.isSuppressible("RI-0002")).toBe(false);
	},
	"named-radii-and-fluid-ranges": (e) => {
		const tokens = e.createEditorSession({ css: "@rounded { roof: 24px; }" }).tokens();
		expect(tokens.radii).toMatchObject({ roof: "24px" });
		expect(tokens.fluidRanges).toBeTypeOf("object");
	},
	"font-weight-coverage": (e) => {
		expect(e.weightIsLoaded(400, [])).toBe(true);
		expect(e.describeLoadedWeights([])).toBeTypeOf("string");
	},
	"import-inlining": (e) => {
		const session = e.createEditorSession({
			css: '@import "./tokens.css";',
			cssPath: "/p/index.css",
			resolveImport: () => ({ path: "/p/tokens.css", content: BRAND }),
		});
		expect(session.importedFiles).toEqual(["/p/tokens.css"]);
	},
	"stylesheet-rendering": (e) => {
		expect(e.createEditorSession().render(["flex"]).css).toContain(".flex");
	},
	"class-sorting": (e) => expectSessionHas(e, "sortClasses"),
	"class-comparison": (e) => {
		expect(e.createEditorSession().compareClasses("pt-8", "p-4")).toBeGreaterThan(0);
		expect("sortKey" in (e.createEditorSession().inspector.explain("p-4") ?? {})).toBe(false);
	},
	"tailwind-migration": (e) => {
		expect(e.migrateTailwindCSS('@import "tailwindcss";\n').css).not.toContain('"tailwindcss"');
	},
	"theme-presets": (e) => {
		expect(e.encodePreset).toBeTypeOf("function");
		expect(e.decodePreset).toBeTypeOf("function");
	},
	"diagnostic-urls": (e) => {
		expect(e.diagnosticUrl("RI-1106")).toBe("https://rainbowindex.dev/d/RI-1106");
	},
	"session-invalidation": (e) => expectSessionHas(e, "invalidate"),
	"path-aliases": (e) => {
		const config = '{ "aliases": { "@": "./src" } }';
		const aliases = e.createPathAliases({
			readFile: memoryTree({ "/p/rainbowindex.json": config }).readFile,
		});
		expect(aliases.lookup("@/tokens.css", "/p/src", { root: "/p" }).files).toEqual([
			"/p/src/tokens.css",
		]);
	},
	"project-config": (e) => {
		expect(e.CONFIG_FILE).toBe("rainbowindex.json");
	},
	"entry-lookup": (e) => {
		expect(lookUp({ "/p/src/index.css": BRAND }, {}, e)).toMatchObject({
			entry: { path: "/p/src/index.css" },
		});
	},
	"diagnostic-span": (e) => {
		const [first] = e.createEditorSession({ css: "@color { brand: banana fruit; }" }).diagnostics;
		expect(first.span).toHaveLength(2);
		expect("start" in first).toBe(false);
	},
	"diagnostics-only": (e) => {
		const rendered = e.createEditorSession().render(["flex"]);
		expect("warnings" in rendered).toBe(false);
		expect(Array.isArray(rendered.diagnostics)).toBe(true);
	},
	"lookup-problem-diagnostic": (e) => {
		const config = { "/p/rainbowindex.json": '{ "css": "gone.css" }' };
		expect(lookUp(config, {}, e)).toMatchObject({ problem: { code: "RI-1605" } });
	},
	"import-miss-value": (e) => {
		const session = e.createEditorSession({
			css: '@import "./gone.css";',
			cssPath: "/p/index.css",
			resolveImport: () => ({ reason: "missing" }),
		});
		expect(ownCodes(session)).toContain("RI-1041");
	},
	"authored-candidates": (e) => {
		const content = 'const mode = "x";\nri(mode ? "p-1" : "m-1");';
		expect(e.authoredCandidates({ path: "a.ts", content }).map((c) => c.value)).toEqual([
			"p-1",
			"m-1",
		]);
	},
	"candidate-lists": (e) => {
		const [a, b, c] = e.authoredCandidates({ path: "a.ts", content: 'ri("p-1 m-1", "gap-1");' });
		expect(a.list).toEqual(b.list);
		expect(c.list).not.toEqual(a.list);
	},
	"candidate-groups": (e) => {
		// `p-2` in `sm:(hover:(p-2))` stands in 2 groups, outermost first.
		const [{ classes }] = e.extractApplyStatements(".a { @apply sm:(hover:(p-2)); }");
		expect(classes.map(({ value }) => value)).toEqual(["sm:hover:p-2"]);
		expect(classes[0].groups).toEqual([
			{ start: 12, open: 15, close: 27 },
			{ start: 16, open: 22, close: 26 },
		]);
	},
	"written-parts": (e) => {
		expect(e.parseUtility("sm:hover:p-4!")).toMatchObject({
			variantPrefix: "sm:hover:",
			base: "p-4",
		});
	},
	"class-problems": (e) => expectSessionHas(e, "classProblems"),
	"class-conflicts": (e) => expectSessionHas(e, "classConflicts"),
	"apply-statements": (e) => expectPublishes(e, applyStatements, ["extractApplyStatements"]),
	"css-text-readers": (e) =>
		expectPublishes(e, cssText, ["closingBrace", "blankTrivia", "cssTrivia"]),
	"passed-over-diagnostic": (e) => {
		const said = e.passedOverDiagnostic({
			candidate: "/p/src/index.css",
			unreadImports: [{ specifier: "./gone.css", aliases: [] }],
			entry: "/p/lib/theme.css",
		});
		expect(said.code).toBe("RI-1620");
		expect(said.message).toContain('"/p/src/index.css" was passed over');
	},
	"important-groups": (e) => {
		// A group's `!` marks every member, and each member keeps its own span.
		const [{ classes }] = e.extractApplyStatements(".a { @apply hover:(p-4 p-2)!; }");
		expect(classes.map(({ value }) => value)).toEqual(["hover:p-4!", "hover:p-2!"]);
		expect(classes.map(({ start, end }) => [start, end])).toEqual([
			[19, 22],
			[23, 26],
		]);
	},
	"class-lists-without-groups": (e) => {
		const content = '<div class="hover:{p-4 p-2} m-1"></div>';
		const { codes } = hearing((report) =>
			e.extractClassCandidates({ path: "a.html", content }, report),
		);
		const candidates = e.authoredCandidates({ path: "a.html", content });
		expect(candidates.map(({ value }) => value)).toEqual(["m-1"]);
		expect(codes).toEqual(["RI-1413"]);
	},
	"unread-import-records": (e) => {
		expect(lookUp(PASSED_OVER, {}, e)).toMatchObject({
			passedOver: { unreadImports: [{ specifier: "./gone.css", aliases: [] }] },
		});
		const inlined = e.createEditorSession({
			css: '@import "./gone.css";',
			cssPath: "/p/index.css",
			resolveImport: () => null,
		});
		expect(ownCodes(inlined)).toEqual(["RI-1041"]);
	},
	"class-list-readers": (e) => {
		expectPublishes(e, classText, ["classListSpans"]);
		expectPublishes(e, groups, ["opensGroup", "groupClose"]);
		expectPublishes(e, grammar, ["bracketClose"]);
	},
	"theme-scales": (e) => {
		expectPublishes(e, editorScales, ["THEME_SCALES"]);
		expectPublishes(e, themeScales, ["BARE_SCALE_KEY"]);
	},
	"declaration-sites": (e) => expectPublishes(e, declarations, ["declarationSites"]),
	"css-reread": (e) => {
		// Unchanged text is read again only when `reread` asks: the resolver says when.
		let reads = 0;
		const css = '@import "./tokens.css";';
		const session = e.createEditorSession({
			css,
			cssPath: "/p/index.css",
			resolveImport: () => {
				reads++;
				return { path: "/p/tokens.css", content: "" };
			},
		});
		void session.theme;
		session.setCss(css);
		void session.theme;
		expect(reads).toBe(1);
		session.setCss(css, { reread: true });
		void session.theme;
		expect(reads).toBe(2);
	},
	"class-map-helper-names": (e) => {
		expect(e.CLASS_MAP_HELPER_NAMES).toContain("classMap");
	},
	"suppression-scopes": (e) => {
		expect(e.suppressionScopes("RI-1002")).toEqual(["line", "file"]);
		// A whole-file scan finding is reached from the file alone; a thrown code by no comment.
		expect(e.suppressionScopes("RI-1411")).toEqual(["file"]);
		expect(e.suppressionScopes("RI-1605")).toEqual([]);
	},
	"source-regions": (e) => {
		const input = { path: "a.ts", content: 'const a = "flex"; // note\n' };
		expect(e.sourceRegionAt(input, 12)).toEqual({ kind: "literal", span: [11, 15] });
		expect(e.sourceRegionAt(input, 2)).toEqual({ kind: "code", span: [0, 11] });
		expect(e.sourceRegionAt(input, 20)).toEqual({ kind: "comment", span: [18, 26] });
		expect(e.sourceRegionAt(input, input.content.length)).toBeNull();
	},
	"declaration-values": (e) => {
		// A `key: value` token carries its value's span, and a light/dark pair its halves.
		const [token, utility] = e.declarationSites(
			"@color {\n\tbrand: red / blue;\n}\n@utility glow { color: red; }\n",
		);
		expect(token).toMatchObject({
			name: "brand",
			value: [17, 27],
			halves: [
				[17, 20],
				[23, 27],
			],
		});
		expect(utility).toMatchObject({ kind: "utility", name: "glow" });
		expect("value" in utility).toBe(false);
	},
	"diagnostic-places": (e) => {
		// The build's RI-1413 carries its place as fields, as the editor's does: the
		// file it names, and its span in that file's text, which `placeKey` reads.
		const content = '<p class="hover:{a b}"></p><i class="hover:{a b}"></i>';
		const { found } = hearing((report) =>
			extractClassesFromSource({ path: "a.html", content }, report),
		);
		const [first, second] = found;
		expect(first.file).toBe("a.html");
		expect(first.span?.[0]).toBe(content.indexOf("hover:{"));
		expect(second.span?.[0]).toBe(content.lastIndexOf("hover:{"));
		// One sentence at two places is two diagnostics; one with no place is its message.
		expect(e.placeKey(first)).toContain(first.message);
		expect(e.placeKey(first)).not.toBe(e.placeKey(second));
		const placeless: Diagnostic = { ...first, span: null };
		expect(e.placeKey(placeless)).toBe(first.message);
	},
	"lookup-answer": (e) => {
		const lookup = answered(lookUp(PASSED_OVER, {}, e));
		expect(Object.isFrozen(lookup)).toBe(true);
		expect(lookup.entry).toMatchObject({ kind: "read", path: "/p/lib/theme.css" });
		expect(lookup.found.map(({ about, diagnostic }) => [about, diagnostic.code])).toEqual([
			["candidate", "RI-1620"],
		]);
		expect(codesOf(e.findingsAbout(lookup))).toEqual(["RI-1620"]);
		expect(codesOf(e.findingsAbout(lookup, "/p/src/index.css"))).toEqual(["RI-1620"]);
		expect(e.findingsAbout(lookup, "/p/lib/theme.css")).toEqual([]);
		// A host's reader may say why there is nothing to read, and the answer keeps it.
		const config: Readonly<Record<string, string>> = {
			"/p/rainbowindex.json": '{ "css": "big.css" }',
		};
		const big = lookUp(
			config,
			{
				readText: (path) => (path === "/p/big.css" ? { reason: "too-large" } : config[path]),
				isFile: () => true,
			},
			e,
		);
		expect(big).toMatchObject({
			kind: "answered",
			entry: { kind: "unread", path: "/p/big.css", why: { reason: "too-large" } },
		});
		// And a stop is the stop alone.
		const gone = { "/p/rainbowindex.json": '{ "css": "gone.css" }' };
		expect(Object.keys(lookUp(gone, {}, e))).toEqual(["kind", "problem"]);
	},
	"accepted-lookup": (e) => {
		const tree: Readonly<Record<string, string>> = {
			"/p/src/index.css": "a { color: red; }\n",
			"/p/app/globals.css": '@import "tailwindcss";\n',
		};
		const lookup = e.lookUpAccepted({
			root: "/p",
			files: memoryTree(tree, { root: "/p" }).hostFiles,
			accepts: (css) => css.includes("tailwindcss"),
		});
		expect(lookup).toMatchObject({ kind: "answered", entry: "/p/app/globals.css" });
	},
};

describe("rainbowindex/editor entry", () => {
	test("exposes a version handshake", () => {
		// Running from source, the build-time define is absent.
		expect(version).toBe("0.0.0-dev");
		expect(Object.isFrozen(editorCapabilities)).toBe(true);
	});

	test.each(editorCapabilities)("%s keeps its promise", (capability) => {
		PROMISES[capability](entry);
	});

	test("names no step of the lookup, and nothing it never shipped, as a capability", () => {
		// `lookUpEntry` runs its steps in the one order every command does; handed
		// out one by one they were a second lookup for a host to assemble. A name
		// that becomes a capability fails to compile here.
		// @ts-expect-error — the lookup's steps are its own
		const walk: EditorCapability = "entry-walk";
		// @ts-expect-error — the lookup's steps are its own
		const settles: EditorCapability = "entry-settles";
		expect(editorCapabilities).not.toContain(walk);
		expect(editorCapabilities).not.toContain(settles);
	});

	test("scanner helper-name contract is exposed for completion tooling", () => {
		// Editor completion-context detection must match the scanner's own
		// helper-call matching, so these name lists are public API.
		expect(CLASS_HELPER_NAMES).toEqual([
			"clsx",
			"cn",
			"classnames",
			"classNames",
			"cx",
			"ri",
			"twJoin",
			"twMerge",
		]);
		// `recipe` is this package's own; the other two are the third-party
		// helpers whose config objects have the same shape.
		expect(VARIANT_HELPER_NAMES).toEqual(["cva", "tv", "recipe"]);
		expect(Object.isFrozen(CLASS_HELPER_NAMES)).toBe(true);
		expect(Object.isFrozen(VARIANT_HELPER_NAMES)).toBe(true);
	});

	test("publishes no runtime name that public-api.txt does not record", async () => {
		// The record is the published surface (scripts/public-api.mjs): a name
		// taken out of the entry leaves it, so one put back — or one added without
		// the record regenerated — shows here, beside the session that replaced
		// the helpers a session wraps.
		const recorded = publishedNames("./editor");
		const entry: Record<string, unknown> = await import("../../src/entries/editor.js");
		expect(Object.keys(entry).filter((name) => !recorded.has(name))).toEqual([]);
		expect(typeof entry.createEditorSession).toBe("function");
	});

	test("publishes the entry lookup whole, and none of the steps it takes between its stages", () => {
		// The steps are out of public-api.txt, which the test above holds the entry to.
		expect(lookUpEntry).toBe(PROJECT_LOOKUP);
	});

	test("reads an `@import` alias where the project declares it, with the host's own reads", () => {
		// The host hands over its file reads; the reader is the one every Node
		// surface resolves through, so the file an alias opens in the editor is the
		// file the build opens. A resolver built on it, as a host builds one:
		const index = '@import "@/styles/tokens.css";\nh1 { font-size: 2rem; }\n';
		const tree = memoryTree(
			{
				"/p/tsconfig.json": '{ "files": [], "references": [{ "path": "./tsconfig.app.json" }] }',
				"/p/tsconfig.app.json":
					'{ "compilerOptions": { /* shadcn */ "paths": { "@/*": ["./src/*"] } } }',
				"/p/src/index.css": index,
				"/p/src/styles/tokens.css": BRAND,
			},
			{ root: "/p" },
		);
		const aliases = createPathAliases({ readFile: tree.readFile });
		const resolve: ImportResolver = (specifier) => {
			const { files } = aliases.lookup(specifier, "/p/src", { root: "/p" });
			for (const path of files) {
				const content = tree.readText(path);
				if (typeof content === "string") return { path, content, fromPackage: false };
			}
			return null;
		};
		const session = createEditorSession({
			css: index,
			cssPath: "/p/src/index.css",
			resolveImport: resolve,
		});
		expect(session.importedFiles).toEqual(["/p/src/styles/tokens.css"]);
		expect(session.inspector.validate("bg-brand-500")).toEqual({ ok: true });
	});

	test("reads rainbowindex.json by the one validation every command applies", () => {
		// Where its `css` points is the lookup's to answer, as every command
		// answers it: the file, or the RI-1605 a command stops with.
		const config = { "/p/rainbowindex.json": '{ "css": "src/app.css" }' };
		expect(answered(lookUp({ ...config, "/p/src/app.css": BRAND })).entry?.path).toBe(
			"/p/src/app.css",
		);
		expect(lookUp(config)).toMatchObject({
			kind: "stopped",
			problem: {
				message: "[RI-1605] CSS input file not found: /p/src/app.css (`css` in rainbowindex.json)",
			},
		});
	});

	test("CSS entry candidates are shared with the CLI's detection order", () => {
		// The very list every command's lookup probes (project/node/css-files.ts).
		expect(CSS_ENTRY_CANDIDATES).toBe(PROJECT_CANDIDATES);
		expect(CSS_ENTRY_CANDIDATES).toHaveLength(23);
		expect(Object.isFrozen(CSS_ENTRY_CANDIDATES)).toBe(true);
	});

	test("activation detection works through the pure leaf module", () => {
		expect(hasRIActivation(ACTIVATE)).toBe(true);
		expect(hasRIActivation(BRAND)).toBe(true);
		expect(hasRIActivation(`.plain { color: red; }`)).toBe(false);
	});
});

describe("rainbowindex/editor version injection", () => {
	test("reports the build-time version when tsup injected one", async () => {
		// tsup replaces __RI_VERSION__ at build time; running from source it is
		// undefined and the entry falls back to the dev placeholder (asserted
		// above). Defining the global covers the injected half of that branch.
		const g = globalThis as Record<string, unknown>;
		g.__RI_VERSION__ = "9.9.9";
		onTestFinished(() => {
			delete g.__RI_VERSION__;
		});
		const mod = await freshImport(() => import("../../src/entries/editor.js"));
		expect(mod.version).toBe("9.9.9");
	});
});
