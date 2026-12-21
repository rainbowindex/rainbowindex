/**
 * The checkout as files: where the repository is, a file's path and text in
 * it, which of its files a walk lists, and what `public-api.txt` records. Every
 * suite that reads the checkout names a file through here, so a repository move
 * is one edit. None of it needs a parser: what a module's code says is
 * module-source.ts's, and who imports whom is module-graph.ts's.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { globSync } from "tinyglobby";
import { ROOT } from "../../../scripts/lib/repo.mjs";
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

/** A JSON file in the checkout, parsed: the caller names what it holds. */
export function readRepoJSON<T>(rel: string): T {
	return JSON.parse(readRepoFile(rel)) as T;
}

/** js-yaml ships no types, and only `load` is read: loaded on the first YAML read. */
let yaml: { load(text: string): unknown } | undefined;

/** A YAML file in the checkout, loaded: the caller names what it holds. */
export function readRepoYAML<T>(rel: string): T {
	yaml ??= createRequire(import.meta.url)("js-yaml") as { load(text: string): unknown };
	return yaml.load(readRepoFile(rel)) as T;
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

let unread: string[] | undefined;

/**
 * What no policy check reads, wherever a walk starts: git's own folder, and
 * what `.gitignore` leaves out of the checkout — dependencies, build and test
 * output, caches, and the folders a framework or a tool writes — read from
 * the file rather than restated, on the first walk. Each line is a name at any
 * depth, as git reads one with no slash before its end.
 */
function unreadGlobs(): string[] {
	unread ??= [
		"**/.git/**",
		...readRepoFile(".gitignore")
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line !== "" && !line.startsWith("#"))
			.map((pattern) => (pattern.endsWith("/") ? `**/${pattern}**` : `**/${pattern}`)),
	];
	return unread;
}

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
		ignore: unreadGlobs(),
	})
		.map(repoRelative)
		.filter((path) => !GENERATED.some((prefix) => path.startsWith(prefix)))
		.sort();
}

/** Every TypeScript module under `src/`, as {@link repoFiles} lists them. */
export function sourceFiles(): string[] {
	return repoFiles("**/*.ts", { under: "src" });
}
