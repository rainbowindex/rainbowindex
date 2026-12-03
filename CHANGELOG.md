# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-03

The first stable release, and the first version this changelog records. From 1.0, ordinary semver applies to every surface [docs/stability.md](https://github.com/rainbowindex/rainbowindex/blob/main/docs/stability.md) lists as stable: a removal or a breaking change waits for a major.

### Added

- **A design system compiled from CSS.** `@color { brand: 0.18 330; }` generates an OKLCH ramp with a light and a dark value for every stop, and `@text`, `@spacing`, `@breakpoint`, `@rounded`, `@shadow`, `@font`, `@utility`, `@custom` and the other directives declare the rest of the theme. A class exists only once a directive defines it.
- **Tailwind v4 compatibility.** `@import "rainbowindex/tailwind.css"` brings Tailwind v4's scales, the compiler covers all of Tailwind v4's class surface, and `rainbowindex migrate tailwind` translates a v4 theme and lists the classes that stop resolving.
- **Numbered diagnostics.** Every problem the compiler finds carries an `RI-NNNN` code, never reassigned, and reaches you in the build log, in `result.warnings()` and in your editor.
- **Build integrations.** The PostCSS plugin (the default export of `rainbowindex`), the Vite plugin (`rainbowindex/vite`), and theme-snapshot plugins for webpack, Rspack, Rollup, esbuild and Farm, with the `unplugin` factory behind them (`rainbowindex/unplugin`).
- **A CLI.** `rainbowindex build` (with `--watch` and `--minify`), `init` and `create` to set up a Vite app, `generate-types`, `generate-snapshot`, `generate-tokens`, `preload-fonts`, `scan` and `migrate tailwind`.
- **Runtime helpers.** `ri()` and `createRi()` merge classes against your theme in place of `clsx` and `tailwind-merge`, and `recipe()` (`rainbowindex/recipe`) gives typed component variants.
- **Font fallbacks.** `@font` generates a local fallback matched to the web font's metrics, so the layout holds while the web font loads.
- **Editor and lint tooling.** `rainbowindex/editor` is an IO-free toolkit for completions, hovers and diagnostics, with `editorCapabilities` to feature-detect against. The `no-unknown-class`, `no-conflicting-classes` and `prefer-ri` rules run under Oxlint (`rainbowindex/oxlint`) and ESLint (`rainbowindex/eslint`).
- **A shipped theme and a preset protocol.** `rainbowindex/themes/neutral.css`, and a way to publish your own theme as a package any project can `@import`.
- **`public-api.txt`** at the package root, listing every exported name, importable stylesheet and directive, so a removal between versions shows up as a deleted line.
