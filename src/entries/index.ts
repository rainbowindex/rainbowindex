// `rainbowindex` under Node: everything the browser entry publishes — the
// client-safe half, `ri()` and the snapshot wire among it — and the half that
// needs Node or PostCSS. `export *` leaves the browser entry's default behind,
// which is the point: here the default export is the PostCSS plugin.
export * from "./browser.js";

export type { CompilationResult, CompileOptions } from "../engine/index.js";
export type { CompiledRule } from "../engine/class-entry.js";
export { createCompiler } from "../engine/index.js";
export type { RainbowIndexOptions } from "../integrations/postcss/index.js";
export { default } from "../integrations/postcss/index.js";

export type { CompileProjectOptions } from "../compile/index.js";
export type { CompileProjectResult } from "../compile/pipeline.js";
export { compileProject } from "../compile/index.js";
/** `@import` inlining, so directives in imported files reach the analyzer. */
export { inlineDirectiveImports } from "../project/imports.js";
export type {
	InlineImportsOptions,
	InlineImportsResult,
	UnreadImport,
} from "../project/imports.js";
export type { ImportMiss, ImportResolution, ImportResolver } from "../project/resolver.js";
/** What `compileProject` reports: its `diagnostics`, and what a `resolveFonts` callback reports to. */
export type { Diagnostic } from "../diagnostics.js";
export type { Report } from "../report.js";
export type { AliasMatch } from "../project/path-aliases.js";
export { createNodeImportResolver } from "../project/node/resolve-import.js";
