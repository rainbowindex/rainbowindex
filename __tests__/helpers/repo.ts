/**
 * The checkout, for the policy tests that read it as files: documentation
 * parity, link checks, layering, line endings, the canonical readers.
 *
 * Each of those needs the same things — where the repository is, which of its
 * files to read, the links a markdown page makes, and what of a module is code
 * rather than comment — and spelling them per file is how a repository move
 * becomes a seven-file edit, and how two guards come to disagree about whether
 * a doc comment counts.
 */

import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { globSync } from "tinyglobby";
import ts from "typescript";
import { type ImportedName, importsOf } from "../../scripts/lib/imports.mjs";
import { ROOT } from "../../scripts/lib/repo.mjs";
import { collect, lineOf, parseModule } from "../../scripts/lib/ts-module.mjs";
import { pathUnder, posixRelative } from "./paths.js";

/**
 * The engine checkout's root, absolute, with no trailing separator: the build
 * scripts' own (scripts/lib/repo.mjs), so a policy test and a script never
 * disagree about where the repository is.
 */
export const REPO_ROOT: string = ROOT;

/** `path` as a `/`-separated path relative to the checkout's root. */
function repoRelative(path: string): string {
	return posixRelative(REPO_ROOT, path);
}

/**
 * The absolute path of `rel` in the checkout; the root itself is `"."`. A path
 * that leaves the checkout throws. Every suite that reads the checkout names a
 * file this way — not `new URL("../../…", import.meta.url)`, nor a
 * `join(REPO_ROOT, …)` — and the harness holds them to it
 * (core/harness.test.ts).
 */
export function repoPath(rel: string): string {
	const path = pathUnder(REPO_ROOT, rel, { allowRoot: true });
	if (path === null) {
		throw new Error(`repoPath() keeps to the checkout: "${rel}" is outside ${REPO_ROOT}.`);
	}
	return path;
}

/** The text of a file in the checkout, by its path relative to the root. */
export function readRepoFile(rel: string): string {
	return readFileSync(repoPath(rel), "utf8");
}

/**
 * Every name `public-api.txt` records `subpath` as publishing (`"."`,
 * `"./editor"`, …), values and types: the record `scripts/public-api.mjs`
 * writes, read the one way the suites read it.
 */
export function publishedNames(subpath: string): ReadonlySet<string> {
	return new Set(
		readRepoFile("public-api.txt")
			.split("\n")
			.map((line) => line.split("\t"))
			.filter(([kind, where]) => kind === "export" && where === subpath)
			.map(([, , name]) => name),
	);
}

/**
 * What no policy check reads, wherever a walk starts: git's own folder, and
 * what `.gitignore` leaves out of the checkout — dependencies, build and test
 * output, caches, and the folders a framework or a tool writes — read from
 * the file rather than restated. Each line is a name at any depth, as git
 * reads one with no slash before its end.
 */
const UNREAD = [
	"**/.git/**",
	...readRepoFile(".gitignore")
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "" && !line.startsWith("#"))
		.map((pattern) => (pattern.endsWith("/") ? `**/${pattern}**` : `**/${pattern}`)),
];

/** A generated set the checkout tracks at a fixed place without having authored it. */
const GENERATED = ["bench/fixtures/"];

/**
 * The checkout's files matching `patterns` (tinyglobby globs, relative to
 * `under`, the root by default), as `/`-separated paths relative to the root,
 * sorted. Dot files are included; dependencies, build output and generated
 * folders are not, wherever the walk starts.
 *
 *     repoFiles("*.md", { under: "docs" }) // ["docs/cli.md", …]
 */
export function repoFiles(
	patterns: string | readonly string[],
	options: { readonly under?: string } = {},
): string[] {
	const cwd = repoPath(options.under ?? ".");
	return globSync(typeof patterns === "string" ? [patterns] : [...patterns], {
		cwd,
		absolute: true,
		dot: true,
		ignore: UNREAD,
	})
		.map(repoRelative)
		.filter((path) => !GENERATED.some((prefix) => path.startsWith(prefix)))
		.sort();
}

/** Every TypeScript module under `src/`, as {@link repoFiles} lists them. */
export function sourceFiles(): string[] {
	return repoFiles("**/*.ts", { under: "src" });
}

/** The links a markdown page makes: the corpus builder's own reader. */
export { linksOf } from "../../scripts/lib/docs.mjs";

/*
 * A module as TypeScript reads it. A policy test asks what a module's code
 * says — which codes it writes, which modules it imports, which spellings it
 * uses — and a doc comment that quotes a code, an import or a regex is not
 * code. Reading with TypeScript's own parser settles that once, the way `tsc`
 * settles it, rather than per test with a line-start heuristic.
 *
 * Every reader below but {@link commentsBlanked} is one {@link collect} walk
 * with its own `pick`, so a new reader is a function of one node.
 */

const parsedCache = new Map<string, ts.SourceFile>();

/**
 * `text` parsed as the module `name`, once: a guard run reads each suite with
 * several readers, and the harness runs several guards over the same files.
 */
function parsed(text: string, name: string): ts.SourceFile {
	const cached = parsedCache.get(name);
	if (cached !== undefined && cached.text === text) return cached;
	const source = parseModule(text, name);
	parsedCache.set(name, source);
	return source;
}

/**
 * `text` with every comment blanked to spaces, line breaks kept, so a line
 * number in the result is the line number in the file. Strings and patterns
 * stay: the spellings a policy reads for live in them.
 *
 * The CLI's reading of a Vite config (`src/cli/vite-config.ts`, over
 * `walkCode`) blanks string contents as well, deliberately: it looks for code
 * a config runs, and a string runs nothing. A policy test looks for spellings,
 * and a spelling is as often in a string as out of one.
 */
export function commentsBlanked(text: string, name = "module.ts"): string {
	const source = parsed(text, name);
	const chars = text.split("");
	const blanked = new Set<number>();
	const blank = (pos: number, end: number) => {
		if (blanked.has(pos)) return;
		blanked.add(pos);
		for (let i = pos; i < end; i++) if (chars[i] !== "\n") chars[i] = " ";
	};
	// Every comment is trivia on some token, leading or trailing it, and
	// `getChildren` reaches every token, punctuation included — which
	// `forEachChild`, and so {@link collect}, does not.
	const visit = (node: ts.Node) => {
		ts.forEachLeadingCommentRange(text, node.getFullStart(), blank);
		ts.forEachTrailingCommentRange(text, node.getEnd(), blank);
		for (const child of node.getChildren(source)) visit(child);
	};
	visit(source);
	return chars.join("");
}

const codeLinesCache = new Map<string, ReadonlyArray<readonly [number, string]>>();

/**
 * The lines of a module in the checkout that hold code, as `[line number,
 * text]`, trimmed: what {@link commentsBlanked} leaves, less the lines it left
 * blank.
 */
export function codeLines(rel: string): ReadonlyArray<readonly [number, string]> {
	let lines = codeLinesCache.get(rel);
	if (lines === undefined) {
		lines = commentsBlanked(readRepoFile(rel), rel)
			.split("\n")
			.map((line, index) => [index + 1, line.trim()] as const)
			.filter(([, line]) => line !== "");
		codeLinesCache.set(rel, lines);
	}
	return lines;
}

/** One string a module writes, and the line it starts on. */
export interface WrittenString {
	readonly text: string;
	readonly line: number;
}

/**
 * Every string a module writes, with its line: string literals, template text
 * between its substitutions, and literal types, in source order. Comments
 * write nothing. A template's head, middles and tail are each one string, so
 * `` `${ACTIVATE}…` `` writes `…`, and `` `@import "x";\n${rest}` `` writes
 * its head.
 */
export function literalsOf(text: string, name = "module.ts"): WrittenString[] {
	return collect(parsed(text, name), (node, source) =>
		ts.isStringLiteral(node) ||
		ts.isNoSubstitutionTemplateLiteral(node) ||
		ts.isTemplateHead(node) ||
		ts.isTemplateMiddle(node) ||
		ts.isTemplateTail(node)
			? { text: node.text, line: lineOf(source, node) }
			: undefined,
	);
}

/** Every string a module writes, as {@link literalsOf} reads them, without their lines. */
export function stringsOf(text: string, name = "module.ts"): string[] {
	return literalsOf(text, name).map(({ text: written }) => written);
}

/**
 * Every module a module names, with the names each statement reads and
 * whether it passes them on. The reader is the build scripts' own
 * (scripts/lib/imports.mjs), so a policy test and the build scripts read an
 * import the same way.
 */
export { type ImportedName, importsOf };
export type { ModuleImport } from "../../scripts/lib/imports.mjs";

/** One call a module makes: its callee as written, its arguments' code, and its line. */
export interface Call {
	/** The callee's code, such as `vi.spyOn` or `DEV_CONSOLE.report`. */
	readonly callee: string;
	/** Each argument's code as written, its leading comment left out. */
	readonly args: readonly string[];
	/** The 1-based line the call starts on. */
	readonly line: number;
}

/**
 * Every call a module makes, in source order — `new` expressions and tagged
 * templates aside. A call quoted in a comment or a string is not one.
 *
 *     callsOf(text).filter(({ callee, args }) => callee === "vi.spyOn" && args[0] === "console")
 */
export function callsOf(text: string, name = "module.ts"): Call[] {
	return collect(parsed(text, name), (node, source) =>
		ts.isCallExpression(node)
			? {
					callee: node.expression.getText(source),
					args: node.arguments.map((arg) => arg.getText(source)),
					line: lineOf(source, node),
				}
			: undefined,
	);
}

/** One member a module reads: the whole access as written, and its line. */
export interface MemberRead {
	/** The access's code, such as `readTheme(css).theme` or `node.ownerDocument.activeElement`. */
	readonly text: string;
	readonly line: number;
}

/**
 * Every property access a module makes, in source order, each chain once per
 * link: `a.b.c` reads `a.b.c` and `a.b`. Optional chains are accesses too.
 */
export function membersOf(text: string, name = "module.ts"): MemberRead[] {
	return collect(parsed(text, name), (node, source) =>
		ts.isPropertyAccessExpression(node)
			? { text: node.getText(source), line: lineOf(source, node) }
			: undefined,
	);
}

/** One name a module declares, and the line it is declared on. */
export interface DeclaredName {
	readonly name: string;
	readonly line: number;
}

/**
 * Every name a module declares with a binding of its own — a `const`, `let`
 * or `var` (destructured names included), a function, a class — at any depth.
 * Parameters and imported names are not declarations of the module's own.
 */
export function declaredNamesOf(text: string, name = "module.ts"): DeclaredName[] {
	const names = (binding: ts.BindingName): string[] =>
		ts.isIdentifier(binding)
			? [binding.text]
			: binding.elements.flatMap((element) =>
					ts.isOmittedExpression(element) ? [] : names(element.name),
				);
	return collect(parsed(text, name), (node, source) => {
		if (ts.isVariableDeclaration(node)) {
			return names(node.name).map((declared) => ({ name: declared, line: lineOf(source, node) }));
		}
		if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) {
			return [{ name: node.name.text, line: lineOf(source, node) }];
		}
		return undefined;
	}).flat();
}

/*
 * The import graph, for the guards that rule on who imports whom: the layer
 * order (core/layering.test.ts), the exports guard (core/exports.test.ts) and
 * the generator registry's `reads` (generated.test.ts).
 *
 * They used to turn a specifier into a module each its own way — one compared
 * `.js` against `.ts` by patching each comparison, another rewrote `.js` to
 * `.ts` and appended `.ts` where there was none — so two guards could disagree
 * about whether two spellings name the same module. Here a specifier is
 * resolved once, to the path of the module it names, and each edge carries the
 * label a failure prints. The statements are read by {@link importsOf}, so an
 * `import` quoted in a doc comment is not one.
 */

/** One module a module names: both ends as paths relative to the checkout's root. */
export interface ModuleEdge {
	/** The module that imports. */
	readonly from: string;
	/** The module it names, or null for a package or a builtin. */
	readonly to: string | null;
	/** The specifier as written. */
	readonly specifier: string;
	/** `import type` / `export type` / an `import("…")` type: erased, so never a runtime dependency. */
	readonly typeOnly: boolean;
	/** Whether the statement passes names on: `export … from`, or a binding the module re-exports. */
	readonly reexport: boolean;
	/** What the statement reads, by the named module's own names, or `"*"`. */
	readonly names: readonly ImportedName[] | "*";
	/** The statement's line. */
	readonly line: number;
	/** `from → to` (or the specifier, for a package): the label a failure prints. */
	readonly where: string;
}

/** The extensions a specifier names a module by as written; any other is the TypeScript source's. */
const KEPT_EXTENSION = /\.(?:ts|tsx|mts|mjs|cjs|json|css)$/;

/**
 * The module a relative specifier written in `from` names, as a path relative
 * to the root: `./x.js` is the `x.ts` it is compiled from (a `.js` file with no
 * source beside it is itself), and a specifier with no extension names `.ts`
 * too. Null for a package or a builtin.
 */
function resolveSpecifier(from: string, specifier: string): string | null {
	if (!specifier.startsWith(".")) return null;
	const path = posix.join(posix.dirname(from), specifier);
	if (path.endsWith(".js")) {
		const source = path.replace(/\.js$/, ".ts");
		return existsSync(repoPath(source)) || !existsSync(repoPath(path)) ? source : path;
	}
	return KEPT_EXTENSION.test(path) ? path : `${path}.ts`;
}

/** The edges of `files` (paths relative to the root), read once each, in file and source order. */
export function moduleGraph(files: readonly string[] = sourceFiles()): ModuleEdge[] {
	return files.flatMap((from) =>
		importsOf(readRepoFile(from), from).map(({ specifier, typeOnly, reexport, names, line }) => {
			const to = resolveSpecifier(from, specifier);
			return {
				from,
				to,
				specifier,
				typeOnly,
				reexport,
				names,
				line,
				where: `${from} → ${to ?? specifier}`,
			};
		}),
	);
}

/** `path` without its leading `src/`: how the layer rules name a module. */
export const underSrc = (path: string): string =>
	path.startsWith("src/") ? path.slice("src/".length) : path;

/**
 * Every edge of the modules under `src/`, both ends as paths under `src/`
 * (a package keeps its specifier as `to`'s null): the engine's own graph.
 */
export function sourceGraph(): ModuleEdge[] {
	return moduleGraph().map((edge) => {
		const from = underSrc(edge.from);
		const to = edge.to === null ? null : underSrc(edge.to);
		return { ...edge, from, to, where: `${from} → ${to ?? edge.specifier}` };
	});
}

/**
 * Every module of the checkout that loading `file` loads, `file` included: its
 * runtime imports, theirs, and so on, as paths relative to the root. A
 * type-only import is erased and loads nothing; a package or a builtin is not
 * followed. `edges` is the graph to walk, read from disk as it goes when none
 * is given.
 */
export function runtimeImportsReachableFrom(
	file: string,
	edges?: readonly ModuleEdge[],
): Set<string> {
	const edgesOf = (from: string): readonly ModuleEdge[] =>
		edges === undefined
			? existsSync(repoPath(from))
				? moduleGraph([from])
				: []
			: edges.filter((edge) => edge.from === from);
	const seen = new Set([file]);
	const queue = [file];
	for (const from of queue) {
		for (const { to, typeOnly } of edgesOf(from)) {
			if (to === null || typeOnly || seen.has(to)) continue;
			seen.add(to);
			queue.push(to);
		}
	}
	return seen;
}
