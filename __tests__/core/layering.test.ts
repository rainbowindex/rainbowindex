/**
 * The direction `src/` imports in, held by reading the imports: one ordered
 * list of places, and one rule over it.
 *
 *   vocabulary  →  cascade  →  utilities  →  engine
 *
 * The vocabulary is the grammar of a class and nothing else; the cascade is
 * what a class means once something has resolved it — its variants, its `!`,
 * its place in the stylesheet; the utilities resolve it; the engine compiles.
 * The directories once formed a cycle — `utilities/custom.ts` ran the
 * cascade's body expander while five cascade modules ran the utility layer's
 * parser, marker test and bracket decoder — and a cycle between directories is
 * a module observing another half initialized the day an import is reordered.
 * Nothing but these checks stops one `import` from restoring it.
 *
 * Every directory under `src/`, and every module at its root, has a place in
 * {@link ORDER} — a module of its own where a directory splits — and a module
 * imports only from the places before its own, types included. A type-only
 * import is erased and cannot make a cycle, but a type is still a dependency:
 * a vocabulary typed by a higher layer is not a vocabulary.
 *
 * Some places ship to the browser: `ri()` and `recipe()` run in a client
 * bundle, so the merge, the class grammar and what they stand on must not reach
 * a module that reads a disk, a theme or the compiler. That is a property of a
 * place (`browser`), held over every import a browser place makes, runtime and
 * type alike, and over what each browser entry runs.
 * __tests__/merge/browser-chunk.test.ts bundles the entry and checks the same
 * from the other side.
 *
 * Where two directories read each other, the order splits them at the module
 * that is read: the cascade is handed what a resolver read and answered, so the
 * contract it names (`utilities/result`) stands below it; a custom utility's
 * body applies classes through the directive layer's `@apply` readers, so the
 * directives stand below the utilities; and the resolver asks the finished
 * theme whether a custom `@utility` or a scale entry took a built-in's class
 * (RI-1032, RI-1124), so the probes (`directives/shadow-checks`) and the
 * resolver that runs them stand above the utilities. Each split is a place, so
 * the order alone holds that nothing below comes back up.
 */

import { describe, expect, test } from "vitest";
import { holdRule } from "../helpers/policy.js";
import {
	type ModuleEdge,
	readRepoFile,
	repoFiles,
	runtimeImportsReachableFrom,
	sourceFiles,
	sourceGraph,
	underSrc,
} from "../helpers/repo.js";

/** A place in the order: a directory under `src/`, a module at its root, or a module a directory sets apart. */
interface Place {
	readonly place: string;
	/** Ships to the browser: it reaches only browser places, types included, and no package or builtin. */
	readonly browser?: true;
}

/**
 * Where each place under `src/` stands, read in order: each imports only from
 * the places listed before it.
 *
 * The root modules come first, as the foundation every layer reads — the
 * diagnostics model among them, so a reader at any layer reports through
 * `Report` and `diagnostic()` rather than a shape of its own. Then the CSS
 * grammar and the class grammar; what a theme and a class mean; the merge,
 * which reads the grammar and nothing that resolves a class; the project, the
 * compile, and the surfaces that wrap it all. The integrations stand last but
 * for the entries, so only an entry names one: anything else would pull
 * PostCSS or unplugin into a bundle that does not have them.
 */
const ORDER: readonly Place[] = [
	// The foundation: the root modules, in the order they read each other.
	{ place: "chars", browser: true },
	{ place: "safelist", browser: true },
	{ place: "text", browser: true },
	{ place: "paths", browser: true },
	{ place: "io" },
	{ place: "suggest" },
	{ place: "runtime", browser: true },
	{ place: "atomic-file" },
	{ place: "diagnostic-codes.generated", browser: true },
	{ place: "diagnostics", browser: true },
	{ place: "report", browser: true },
	{ place: "sink" },
	{ place: "memo", browser: true },
	// The two grammars, and the JSON reader that lexes as the first does.
	{ place: "css", browser: true },
	{ place: "jsonc" },
	{ place: "json-file" },
	// The JavaScript reader the scanner extracts classes with and the CLI edits sources with.
	{ place: "js" },
	{ place: "vocabulary", browser: true },
	// What a theme and a class mean. A font's model is what a snapshot carries.
	{ place: "fonts/model", browser: true },
	{ place: "fonts" },
	{ place: "theme" },
	{ place: "utilities/result" },
	{ place: "cascade" },
	{ place: "merge", browser: true },
	{ place: "directives" },
	{ place: "utilities" },
	{ place: "directives/shadow-checks" },
	{ place: "directives/resolver" },
	// The project, its sources, and the compile.
	{ place: "project" },
	{ place: "scanner" },
	{ place: "engine" },
	{ place: "compile" },
	{ place: "migrate" },
	// The surfaces.
	{ place: "editor" },
	{ place: "cli" },
	{ place: "integrations" },
	{ place: "entries" },
];

/** The package entries a browser bundle imports: what each runs must be a browser place. */
const BROWSER_ENTRIES = ["entries/browser.ts", "entries/recipe.ts"];

/** Every import under `src/`, both ends as paths under `src/`. */
const GRAPH: readonly ModuleEdge[] = sourceGraph();

/** The edges that name a module of the engine, rather than a package or a builtin. */
const RELATIVE = GRAPH.filter((edge): edge is ModuleEdge & { to: string } => edge.to !== null);

const RANK = new Map(ORDER.map(({ place }, index) => [place, index]));
const BROWSER = new Set(ORDER.filter((place) => place.browser).map(({ place }) => place));

/**
 * The place a module under `src/` stands in: the longest place that is the
 * module itself or a directory holding it, so `fonts/model.ts` stands apart
 * from `fonts/`. Undefined for a module no place holds.
 */
function placeOf(module: string): string | undefined {
	const path = module.replace(/\.ts$/, "");
	let found: string | undefined;
	for (const { place } of ORDER) {
		if ((path === place || path.startsWith(`${place}/`)) && place.length > (found?.length ?? 0)) {
			found = place;
		}
	}
	return found;
}

/** Every module the runtime imports of `from` reach, itself included. */
const reachableFrom = (from: string): Set<string> => runtimeImportsReachableFrom(from, RELATIVE);

describe("the reader", () => {
	test("finds the imports the rules rule on", () => {
		// A matcher that finds nothing passes every rule below, so hold it to
		// edges that exist: a runtime one, a type-only one, a multi-line one, and
		// a package.
		const has = (from: string, to: string | null, typeOnly: boolean) =>
			GRAPH.some((edge) => edge.from === from && edge.to === to && edge.typeOnly === typeOnly);
		expect(has("cascade/resolve-class.ts", "vocabulary/markers.ts", false)).toBe(true);
		expect(has("cascade/resolve-class.ts", "utilities/result.ts", true)).toBe(true);
		expect(has("utilities/custom.ts", "cascade/custom-body.ts", false)).toBe(true);
		expect(GRAPH.some((edge) => edge.to === null)).toBe(true);
	});
});

describe("every module imports only from the places before its own", () => {
	test("the order places every module, and every place holds one", () => {
		// Derived from the files, so a new directory or root module fails here
		// until it is given a place, rather than standing outside every rule.
		const modules = sourceFiles().map(underSrc);
		expect(modules.filter((module) => placeOf(module) === undefined)).toEqual([]);
		const held = new Set(modules.map(placeOf));
		expect(ORDER.filter(({ place }) => !held.has(place)).map(({ place }) => place)).toEqual([]);
	});

	test("no import reaches a place after its own, types included", () => {
		// Read by place, so an exemption names the boundary it crosses; the text
		// says which module crosses it, and whether only types do.
		const against = RELATIVE.flatMap((edge) => {
			const from = placeOf(edge.from);
			const to = placeOf(edge.to);
			if (from === undefined || to === undefined) return [];
			if ((RANK.get(to) ?? 0) <= (RANK.get(from) ?? 0)) return [];
			const kind = edge.typeOnly ? "types" : "runtime";
			return [{ where: `${from} → ${to}`, text: `${kind}: ${edge.where} (line ${edge.line})` }];
		});
		holdRule(against, {}, "import only from the places before this module's own");
	});
});

describe("the browser places reach only browser places", () => {
	test("a browser place imports only browser places, types included, and no package", () => {
		// A type a browser module names is a type its declarations publish, so it
		// counts: a client's type check reads it.
		const outside = GRAPH.filter((edge) => {
			const from = placeOf(edge.from);
			if (from === undefined || !BROWSER.has(from)) return false;
			const to = edge.to === null ? undefined : placeOf(edge.to);
			return to === undefined || !BROWSER.has(to);
		}).map((edge) => ({ where: edge.where, line: edge.line }));
		holdRule(outside, {}, "a module that ships to the browser reads only what ships with it");
	});

	test("a browser entry runs only browser places", () => {
		// The entry may name the theme's types for a client to write against;
		// what it runs is what the bundle carries.
		const outside = RELATIVE.filter(
			(edge) => BROWSER_ENTRIES.includes(edge.from) && !edge.typeOnly,
		).filter((edge) => !BROWSER.has(placeOf(edge.to) ?? ""));
		expect(outside.map((edge) => edge.where)).toEqual([]);
		for (const entry of BROWSER_ENTRIES) {
			expect(
				[...reachableFrom(entry)].some((module) => module.startsWith("merge/")),
				entry,
			).toBe(true);
		}
	});
});

describe("a name has one import path", () => {
	/**
	 * The modules that re-export what other modules own, each a public face: a
	 * package entry, or the module one names as its face. Anywhere else a
	 * re-export is a second import path for a name — a half-barrel — and both
	 * paths end up in use: `directives/index.ts`, `fonts/index.ts`,
	 * `cascade/variants.ts` and `engine/index.ts` each had importers on both, and
	 * `lint/theme.ts` passed on an import with a plain `export { … }`.
	 */
	const FACES: ReadonlyArray<{ readonly under: string; readonly why: string }> = [
		{ under: "entries/", why: "the package entries" },
		{ under: "editor/index.ts", why: "the `rainbowindex/editor` entry's face" },
		{ under: "integrations/lint/index.ts", why: "the ESLint plugin's face" },
		{ under: "integrations/oxlint.ts", why: "the oxlint plugin's face" },
		{ under: "diagnostics.ts", why: "`RiCode`, generated beside the diagnostic it types" },
	];

	test("only a public face re-exports", () => {
		// A re-export is either `export … from`, or an import whose binding the
		// module's own `export { … }` or `export default` passes on.
		const reexports = GRAPH.filter(
			(edge) => edge.reexport && !FACES.some(({ under }) => edge.from.startsWith(under)),
		).map((edge) => ({ where: edge.from, text: edge.specifier, line: edge.line }));
		holdRule(reexports, {}, "import the name from its owner instead");
	});
});

describe("CONTRIBUTING.md's repository layout", () => {
	// The guide names the places this file orders. Read against the tree, so a
	// place added, moved or renamed fails here rather than leaving the guide
	// describing one that is gone.
	const guide = readRepoFile("CONTRIBUTING.md");
	const start = guide.indexOf("## Repository layout");
	const section = guide.slice(start, guide.indexOf("\n## ", start));
	const fence = section.indexOf("```");
	const tree = section.slice(fence, section.indexOf("```", fence + 3));
	const files = repoFiles("**/*", { under: "src" }).map(underSrc);
	const modules = sourceFiles().map(underSrc);

	test("names every area under src/, in order, and only those", () => {
		const named = [...tree.matchAll(/^ {2}([a-z]+)\/ /gm)].map(([, area]) => area);
		const areas = [
			...new Set(files.filter((file) => file.includes("/")).map((file) => file.split("/")[0])),
		];
		expect(named).toEqual(areas.sort());
	});

	test("names every module at the root of src/, and only those", () => {
		const sentence = section.slice(section.indexOf("A file sits at the root"));
		const listed = sentence.slice(sentence.indexOf("("), sentence.indexOf(")"));
		const named = [...listed.matchAll(/`([^`]+)`/g)].map(([, name]) => name);
		const roots = modules
			.filter((module) => !module.includes("/"))
			.map((module) => module.slice(0, -3));
		expect(named.sort()).toEqual(roots.sort());
	});

	test("names files that are there", () => {
		const inTree = [...tree.matchAll(/\b[a-z][\w./-]*\.ts\b/g)].map(([file]) => file);
		const placed = [...section.matchAll(/`([\w-]+)` in `([\w-]+)\/`/g)].map(
			([, name, area]) => `${area}/${name}.ts`,
		);
		const missing = [...inTree, ...placed].filter(
			(file) => !modules.some((module) => module === file || module.endsWith(`/${file}`)),
		);
		expect(placed.length).toBeGreaterThan(0);
		expect(missing).toEqual([]);
	});
});
