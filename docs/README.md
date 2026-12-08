# Rainbow Index documentation

Rainbow Index compiles a design system out of CSS. Your theme lives in directives such as `@color { brand: 0.18 330; }`, and the compiler turns it into utilities, a typed contract for your editor and numbered diagnostics when something's wrong.

## Where to start

- **You're starting a new app.** [Getting started](getting-started.md) goes from `pnpm add rainbowindex` to a compiled class.
- **You're on Tailwind v4.** [Migrating from Tailwind](migrating.md) translates your theme and lists the classes that stop resolving. Nothing is overwritten until you pass `--write`.
- **You aren't on plain Vite.** [Framework guides](frameworks.md) has setup you can paste for React Router, SvelteKit, Astro and Next.js. The [PostCSS plugin](postcss-plugin.md) and the [CLI](cli.md) cover other builds.
- **You're still deciding.** [Why Rainbow Index?](why.md) compares it with Tailwind CSS, UnoCSS, Panda CSS and StyleX, and says where each one wins.

## What else comes with it

- **Fonts that hold the layout.** `@font` generates a local fallback matched to the web font's average glyph width and line metrics, so the page holds its layout while the web font loads. See [Fonts](fonts.md).
- **Types from your theme.** `rainbowindex generate-types` writes a union of your classes, and `--strict` makes an unknown class a compile error. See [CLI](cli.md).
- **Your theme in VS Code.** Diagnostics, completions, hovers and color swatches from your own CSS. See [Editor support](editor.md).
- **Lint rules that read your theme.** `no-unknown-class` reports a class that compiles to nothing, for Oxlint and ESLint. See [Lint rules](lint.md).

## What it costs

- **Build speed.** On a 10,000-file codebase, a cold build takes 856 ms against Tailwind's 325 ms, about 2.6×, on an Apple M4 on 2026-09-07. [Why Rainbow Index?](why.md) has the rest of the numbers.
- **Declaring your tokens.** `text-lg` doesn't exist until you declare it. One `@import "rainbowindex/tailwind.css"` brings Tailwind's names if you'd rather start with them.
- **A smaller ecosystem.** There's no plugin API, and the editor tooling is VS Code only.
- **Some output isn't a contract.** Emitted CSS byte for byte, message text and which classes exist can change in a minor, so a snapshot of your own output can fail on an upgrade. See [Stability](stability.md).
- **ESM only.** There's no CommonJS build.

## Start here

| Page | What it covers |
| --- | --- |
| [getting-started.md](getting-started.md) | Install, add the Vite plugin, write a theme and see a class compile. |
| [why.md](why.md) | How it compares with Tailwind CSS, UnoCSS, Panda CSS and StyleX, losses included. |
| [migrating.md](migrating.md) | Move a Tailwind v4 project with `rainbowindex migrate tailwind`. |
| [frameworks.md](frameworks.md) | Setup you can paste for Vite, React Router, SvelteKit, Astro and Next.js. |

## Build your theme

| Page | What it covers |
| --- | --- |
| [theming.md](theming.md) | Every CSS directive: colors, dark mode, text sizes, breakpoints, custom utilities and shipped themes. |
| [fonts.md](fonts.md) | `@font`, Google Fonts, metrics fallbacks and preload tags. |
| [preset-protocol.md](preset-protocol.md) | Ship a theme as a package that any project can `@import`. |

## Write your UI

| Page | What it covers |
| --- | --- |
| [class-syntax.md](class-syntax.md) | The class grammar: variants, arbitrary values, alpha modifiers, `!` and variant groups. |
| [utilities.md](utilities.md) | Every utility family, by category, and the differences from Tailwind. |
| [class-merge.md](class-merge.md) | `ri()` merges classes against your theme and replaces `clsx` and `tailwind-merge`. |
| [recipe.md](recipe.md) | `recipe()` gives you typed component variants whose output is class names. |

## Set up your build

| Page | What it covers |
| --- | --- |
| [vite-plugin.md](vite-plugin.md) | What the Vite plugin does on its own, and what stays yours. |
| [vite-plus.md](vite-plus.md) | `vp check`, the settings a CSS linter needs and which stylesheets the plugin hides from the formatter. |
| [postcss-plugin.md](postcss-plugin.md) | The core plugin, its options and `@apply` expansion. |
| [source-scanning.md](source-scanning.md) | How classes are found, and what to do when one isn't: `@source`, defaults and safelists. |

## Check your work

| Page | What it covers |
| --- | --- |
| [editor.md](editor.md) | The VS Code extension, and what it can't see. |
| [lint.md](lint.md) | The 3 lint rules, for Oxlint and ESLint. |

## Build on it

| Page | What it covers |
| --- | --- |
| [node-api.md](node-api.md) | Compile from your own script: `compileProject`, `createCompiler`, contexts and `safelist`. |
| [editor-api.md](editor-api.md) | `rainbowindex/editor` for editor integrations and sandboxes: validation, completions, swatches and spans. |

## Reference

| Page | What it covers |
| --- | --- |
| [cli.md](cli.md) | The commands: `build`, `init`, `create`, `migrate`, `generate-types`, `generate-snapshot`, `generate-tokens`, `preload-fonts` and `scan`. |
| [diagnostics.md](diagnostics.md) | Every `RI-NNNN` code, with its cause and fix. |
| [environment-variables.md](environment-variables.md) | `RI_DEBUG`, `RI_OFFLINE` and the font cache controls. |
| [stability.md](stability.md) | What's a contract, how a change reaches you and which runtimes are supported. |
