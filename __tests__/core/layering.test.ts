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
 * from the other side. One module is held to what it loads as well:
 * `directives/activation`, which IO-free consumers import to ask whether a
 * stylesheet is Rainbow Index's, loads the at-rule walk and none of the
 * directive resolver's machinery.
 *
 * Where two directories read each other, the order splits them at the module
 * that is read: the cascade is handed what a resolver read and answered, so the
 * contract it names (`utilities/result`) stands below it; a custom utility's
 * body applies classes through the directive layer's `@apply` readers, so the
 * directives stand below the utilities; and the resolver asks the finished
 * theme whether a custom `@utility` or a scale entry took a built-in's class
 * (RI-1032, RI-1124), so the probes (`directives/builtin-shadowing`) and the
 * resolver that runs them stand above the utilities. Each split is a place, so
 * the order alone holds that nothing below comes back up.
 */

import { describe, expect, test } from "vitest";
import {
	type ModuleEdge,
	runtimeImportsReachableFrom,
	sourceGraph,
	underSrc,
} from "../helpers/checkout/module-graph.js";
import { holdKnown, holdRule, type Scope } from "../helpers/checkout/policy.js";
import { sourceFiles } from "../helpers/checkout/repo.js";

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
	// Records keyed by a closed set of names.
	{ place: "records", browser: true },
	{ place: "safelist", browser: true },
	{ place: "text", browser: true },
	{ place: "paths", browser: true },
	{ place: "io" },
	// The JSON-with-comments reader, and a JSON file read leniently.
	{ place: "jsonc" },
	{ place: "json-file" },
	{ place: "suggest" },
	{ place: "runtime", browser: true },
	{ place: "atomic-file" },
	// How a path on disk is printed: Node-only, below the CLI and the Vite plugin that print one.
	{ place: "display-path" },
	{ place: "diagnostic-codes.generated", browser: true },
	{ place: "diagnostics", browser: true },
	{ place: "report", browser: true },
	{ place: "sink" },
	{ place: "memo", browser: true },
	// The CSS grammar.
	{ place: "css", browser: true },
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
	{ place: "directives/builtin-shadowing" },
	{ place: "directives/resolver" },
	// The project, its sources, and the compile. The project model reads no
	// disk, so an editor host runs it on its own files; what reads the disk
	// stands apart, above it, so nothing of the model reaches `node:fs`.
	{ place: "project" },
	{ place: "project/node" },
	{ place: "scanner" },
	{ place: "engine" },
	{ place: "compile" },
	{ place: "migrate" },
	// The surfaces.
	{ place: "editor" },
	// The integrations print through the console helpers below them
	// (runtime.ts, display-path.ts), never the CLI's, so neither surface reads
	// the other.
	{ place: "integrations" },
	{ place: "cli" },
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

describe("the reader", () => {
	test("finds the imports the rules rule on", () => {
		// A matcher that finds nothing passes every rule below, so hold it to
		// edges that exist: a runtime one, a type-only one, a multi-line one, and
		// a package.
		holdKnown(
			GRAPH.map((edge) => ({ where: edge.where, text: edge.typeOnly ? "types" : "runtime" })),
			[
				{ where: "cascade/resolve-class.ts → vocabulary/markers.ts", text: "runtime" },
				{ where: "cascade/resolve-class.ts → utilities/result.ts", text: "types" },
				{ where: "utilities/custom.ts → cascade/custom-body.ts", text: "runtime" },
				"json-file.ts → node:fs",
			],
		);
	});
});

describe("every module imports only from the places before its own", () => {
	test("the order places every module, and every place holds one", () => {
		// Derived from the files, so a new directory or root module fails here
		// until it is given a place, rather than standing outside every rule; and
		// a place that holds no module is stale.
		const places: readonly Scope[] = ORDER.map(({ place }) => ({ under: place, why: "in ORDER" }));
		holdRule(
			sourceFiles().map((module) => ({ where: underSrc(module).replace(/\.ts$/, "") })),
			{ scope: places },
			"give the module a place in ORDER",
		);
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
				[...runtimeImportsReachableFrom(entry, RELATIVE)].some((module) =>
					module.startsWith("merge/"),
				),
				entry,
			).toBe(true);
		}
	});
});

describe("activation loads only the at-rule walk", () => {
	test("loads no parser, resolver or font machinery, at any depth", () => {
		// What an IO-free consumer of activation loads: every module its runtime
		// imports reach, theirs included.
		const loaded = [...runtimeImportsReachableFrom("directives/activation.ts", RELATIVE)];
		expect(loaded).toContain("directives/at-rules.ts");
		expect(
			loaded.filter(
				(module) =>
					module === "directives/extract.ts" ||
					module.startsWith("directives/resolver") ||
					module.startsWith("fonts/"),
			),
		).toEqual([]);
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
	const FACES: readonly Scope[] = [
		{ under: "entries/", why: "the package entries" },
		{ under: "editor/index.ts", why: "the `rainbowindex/editor` entry's face" },
		{ under: "integrations/lint/index.ts", why: "the ESLint and Oxlint plugin's face" },
		{ under: "diagnostics.ts", why: "`RiCode`, generated beside the diagnostic it types" },
	];

	test("only a public face re-exports", () => {
		// A re-export is either `export … from`, or an import whose binding the
		// module's own `export { … }` or `export default` passes on.
		// A face that no longer re-exports is stale, as an exemption is.
		const reexports = GRAPH.filter((edge) => edge.reexport).map((edge) => ({
			where: edge.from,
			text: edge.specifier,
			line: edge.line,
		}));
		holdRule(reexports, { scope: FACES }, "import the name from its owner instead");
	});
});
