/**
 * Lightweight source-file detection — no heavy dependencies (tinyglobby, etc.).
 * Kept separate so the Vite integration can import it without pulling in
 * Node-only glob machinery into browser bundles.
 */

/** The extensions the scanner has an extractor for: each one's dialect is dialects.ts', and how that dialect is read is its row of dialect-registry.ts. */
export const SOURCE_FILE_EXTENSIONS = Object.freeze([
	"html",
	"js",
	"jsx",
	"ts",
	"tsx",
	"md",
	"mdx",
	"vue",
	"svelte",
	"astro",
] as const);

/** An extension the scanner has an extractor for. */
export type SourceFileExtension = (typeof SOURCE_FILE_EXTENSIONS)[number];

/** Markdown is a source file when a glob names it, and not one the default
 *  scan looks for: a project's `src/` holds its docs beside its code, and a
 *  paragraph read as class candidates is over-collection nobody asked for. */
const DEFAULT_EXTENSIONS = SOURCE_FILE_EXTENSIONS.filter((ext) => ext !== "md");

// The scan when no positive `@source` names files. Here rather than beside the
// glob machinery that reads it, so the Tailwind migrator — which runs in the
// browser too — can write these patterns out when a `@source` would replace
// them. Root-level "*.html" (not just index.html) so Vite multi-page apps with
// about.html etc. at the root are scanned by default; dist/build/public are
// excluded by the default excludes.
export const DEFAULT_PATTERNS = Object.freeze([
	"*.html",
	`src/**/*.{${DEFAULT_EXTENSIONS.join(",")}}`,
]);

/** Characters that make a path segment a pattern rather than a folder name. */
export const GLOB_MAGIC_RE = /[*?[\]{}()!]/;

/** The glob that names everything under `folder`, at the root: how a scan excludes it. */
export function folderGlob(folder: string): string {
	return `${folder}/**`;
}

export function isSourceFile(file: string): boolean {
	return sourceFileExtension(file) !== null;
}

/** The extension of `file` when the scanner has an extractor for it, else null. */
export function sourceFileExtension(file: string): SourceFileExtension | null {
	const dot = file.lastIndexOf(".");
	if (dot === -1) return null;
	const extension = file.slice(dot + 1);
	return (SOURCE_FILE_EXTENSIONS as readonly string[]).includes(extension)
		? (extension as SourceFileExtension)
		: null;
}
