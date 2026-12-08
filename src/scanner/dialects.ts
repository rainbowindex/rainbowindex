// ---------------------------------------------------------------------------
// Dialects — what a file, a fenced block or a `<script>` is written in
// ---------------------------------------------------------------------------
// The dialect each language name is read in, one table for a file's extension,
// a Markdown fence's info string and a `<script>`'s `lang` or `type`. How each
// dialect is read is regions.ts' `DIALECTS`.

import type { SourceFileExtension } from "./source-files.js";

/**
 * How a file is read: JavaScript or TypeScript ("script"), the same with JSX
 * elements ("jsx"), one of the four markup languages, or Markdown, with MDX's
 * JSX and ESM ("mdx").
 */
export type Dialect = "script" | "jsx" | "html" | "vue" | "svelte" | "astro" | "markdown" | "mdx";

/** One of the four markup dialects. */
export type Markup = "html" | "vue" | "svelte" | "astro";

/** JavaScript's own names, which a `<script>` holds when it names none. */
const JAVASCRIPT = ["js", "javascript", "mjs", "cjs"] as const;

/**
 * The dialect each language name is read in: every extension the scanner
 * reads (source-files.ts), so an extension added there is a type error here
 * until it has its row, and the other names a fence or a `<script>` writes.
 * TypeScript is script without JSX, because its `<T>x` is a type assertion;
 * JavaScript reads JSX, which a React app writes in a `.js` file and a ```js
 * fence too.
 */
const LANGUAGES = {
	ts: "script",
	typescript: "script",
	mts: "script",
	cts: "script",
	json: "script",
	jsonc: "script",
	json5: "script",
	js: "jsx",
	javascript: "jsx",
	mjs: "jsx",
	cjs: "jsx",
	jsx: "jsx",
	tsx: "jsx",
	babel: "jsx",
	html: "html",
	htm: "html",
	xml: "html",
	svg: "html",
	vue: "vue",
	svelte: "svelte",
	astro: "astro",
	md: "markdown",
	mdx: "mdx",
} as const satisfies Readonly<Record<SourceFileExtension, Dialect> & Record<string, Dialect>>;

/** The dialect the language `name` — lower case — is read in, or null when the scanner has no reading of it. */
export function dialectOfLanguage(name: string): Dialect | null {
	return Object.hasOwn(LANGUAGES, name) ? LANGUAGES[name as keyof typeof LANGUAGES] : null;
}

/** The dialect a file with the extension `extension` is read in. */
export function dialectOfExtension(extension: SourceFileExtension): Dialect {
	return LANGUAGES[extension];
}

/** Whether `dialect` is one of the four markup dialects. */
export function isMarkup(dialect: Dialect): dialect is Markup {
	return dialect === "html" || dialect === "vue" || dialect === "svelte" || dialect === "astro";
}

/**
 * Whether a `<script>` naming the language `name` — lower case, its `lang` or
 * its `type`'s subtype, "" for none — holds JSX elements: where the name's
 * dialect reads them, but for JavaScript itself, which the browser runs as
 * written and which holds none there.
 */
export function scriptElementReadsJSX(name: string): boolean {
	return dialectOfLanguage(name) === "jsx" && !(JAVASCRIPT as readonly string[]).includes(name);
}
