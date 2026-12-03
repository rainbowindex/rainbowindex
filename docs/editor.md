# Editor support

Install Rainbow Index for VS Code to get diagnostics, completions, hovers, color boxes, refactors and the Theme and Elements views from your own theme. The extension prefers the copy of Rainbow Index your project installs, so the editor and the build run the same engine. With no usable copy installed, it runs the one it bundles, which may not match your build.

Install it from the Marketplace, or run:

```sh
code --install-extension rainbowindex.rainbowindex-code
```

Open a project with a CSS entry and it answers from that theme.

```css
/* src/index.css */
@import "rainbowindex";

@color {
	brand: 0.18 330;
}
```

```html
<div class="bg-brand-500 px-2 px-4"></div>
<div class="bg-brnad-500"></div>
```

`bg-brand-500` gets a color box and a hover with its generated rule. `px-2` renders faded, with the quick fix `Remove "px-2" (overridden)`. `bg-brnad-500` is underlined, with the quick fix `Change to "bg-brand-500"`. The `{}` language status item names the version and the entry it read.

The extension's source is at [github.com/rainbowindex/code](https://github.com/rainbowindex/code).

## What you get

| Feature | What it does |
| --- | --- |
| Completions | In a class attribute, a helper call or an `@apply` list: classes from your theme and the compiler's built-ins, then open-ended families as snippets (`p-…`), then variants with their colon. A color class shows its swatch. |
| Hovers | The generated rule and what each variant in the chain wraps. For a color class, the light and dark hex. For `font-<number>`, whether a loaded face has that weight. |
| Diagnostics in source files | A class that compiles to nothing is underlined, with a `Change to "…"` quick fix when a close name exists. A [brace group](class-syntax.md#variant-groups) is underlined with `[RI-1413]`. A class a later class in its list overrides renders faded, with a `Remove "…" (overridden)` quick fix and a `source.fixAll.rainbowindex` action that removes them all. |
| Diagnostics in stylesheets | The compiler's own `RI-` diagnostics, each on its directive where the compiler knows the position and at the top of the file where it doesn't. |
| Color boxes | VS Code's color box on a color class, in the dark value when the editor's theme is dark, and on an `@color` value, one per half of a light and dark pair. Dragging the picker on a class offers the 3 nearest classes in your palette rather than a raw hex, and keeps variants and the `/` modifier. On an arbitrary value it rewrites the bracket. An `@color` value is read-only in the picker. |
| Syntax highlighting | Directives, `@apply` lists, functional utility blocks and `ri-disable` comments in a stylesheet. VS Code's CSS validator learns the at-rules too, so it stops flagging them as unknown. |
| Theme view | Your resolved theme as a tree: colors as light and dark swatches, then the type scale, fonts, spacing, breakpoints, shadows, weights, motion, blur, opacity, z-index, leading, tracking, radii and fluid ranges. Clicking a token copies its class name. An empty scale names the directive that fills it. |
| Elements view | Each element of the active document with its classes grouped by origin: Inline, Programmatic and Stylesheets. It follows your cursor. Add a class from a picker, remove one in place or jump to the stylesheet rule that targets the element. |
| Navigation | Go to Definition on a custom utility, a custom variant or a theme color. Find References across the workspace. Rename on a custom utility that isn't functional: the directive, each usage and each `@apply` site change together. |
| Refactors | Extract classes to a custom utility in your CSS entry. Expand a [brace group](class-syntax.md#variant-groups), which the compiler reports as `[RI-1413]`, in a quoted class attribute. **Rainbow Index: Sort Classes** puts quoted class attributes in the order the stylesheet emits them, and `source.sortClasses.rainbowindex` does it from `editor.codeActionsOnSave`. |
| Theme audit | **Rainbow Index: Audit Theme Usage** opens a report of the tokens you declare and nothing references. It errs toward "used". |
| Build | Tasks for `build`, `watch` and `generate-types`, **Rainbow Index: Generate Types (rainbowindex-env.d.ts)** and **Rainbow Index: Initialize Project (rainbowindex init)**. A task passes the entry as `--css`, runs the project's `node_modules/.bin/rainbowindex` or else `npx rainbowindex`, and writes `build` and `watch` output to `dist/rainbowindex.css` unless the task's `output` says otherwise. |

Completions, hovers, diagnostics, color boxes and both views read your theme. There's no bundled class list.

## What it can't see

- **A class assembled at runtime.** `` `bg-brand-${stop}` `` isn't a class the scanner can see, in the editor or in the build. See [source-scanning.md](source-scanning.md).
- **Anything outside a class position.** Class diagnostics cover a `class` or `className` attribute, an argument to a class helper, a `cva`, `tv` or `recipe` config, a `classMap()` key and a `safelist()` call. A word in a paragraph isn't a misspelled utility.
- **An unknown class inside `@apply`.** Completions and hovers answer there, and nothing underlines it. The build reports it as `RI-1005`.
- **Other file types.** The class features answer in HTML, Vue, Svelte, JavaScript and TypeScript, JSX and TSX included, and the stylesheet features in CSS. A class in an `.astro` or `.mdx` file still compiles, and the extension says nothing about it. SCSS gets nothing.
- **A stylesheet with no Rainbow Index in it.** Diagnostics, hovers and color boxes wait for something that activates the compiler, so another tool's `@apply` isn't checked against your theme.
- **The rest of the project, from a file that isn't the entry.** Only the entry is read with its imports. Any other stylesheet is read as its own text, so an alias to a color declared elsewhere can warn there and not in the build.
- **The line a problem is on, in an imported file.** A diagnostic from a file the entry imports has no position in the entry, so it sits at the top of the entry.
- **A color with no sRGB form.** A keyword or an unconvertible function gets no color box.
- **Very large files.** A source file over 1,000,000 characters gets no underlines, hovers, color boxes or Elements view, and a second status item says `Rainbow Index: file too large`.
- **A workspace past the sweep limits.** Find References, Rename and the theme audit read up to 300 source files, and each skips a file over 1,000,000 characters. Rename stops rather than half-finish when it can't read them all, and the audit says what it missed. Raise `rainbowindex.scan.maxSourceFiles` to read more.

## Silencing a warning

In a stylesheet, a quick fix writes the comment for you: `Suppress RI-1124 on this line` or `Suppress RI-1124 in this file`. There's no offer for `RI-00xx` or `RI-20xx`, which refuse the comment, and only the file-wide form for 14xx and 15xx. [Silencing a diagnostic](diagnostics.md#silencing-a-diagnostic) has the rules.

In a source file, the underlines use the extension's own labels: `RI/unknown-utility`, `RI/unknown-variant`, `RI/invalid-arbitrary` and `RI/overridden`. They have no page and `ri-disable` doesn't reach them. Turn off the faded classes with `rainbowindex.diagnostics.overridden`, or all of them with `rainbowindex.diagnostics.enabled`.

A scanner warning in a source file, such as `RI-1408`, sits at the top of that file under its real code. A whole-file comment in your CSS entry silences it in the build, and the extension still shows it.

## How it finds your theme

The extension looks for the project's entry in this order, and takes the first answer:

1. The `rainbowindex.cssEntry` setting. **Rainbow Index: Pick CSS Entry** sets it. A path with no file there falls through to the next step.
2. `css` in `rainbowindex.json`.
3. The [candidate paths](cli.md#css-input-auto-detection), such as `src/index.css` and `src/app.css`, compared as a set rather than taking the first that looks right.
4. A walk of the project, in the order the CLI's walk reads it: no `public/`, no hidden folder, nothing below 6 folders and nothing through a symbolic link.

The extension asks the lookup the build runs, so the file the `{}` status item names is the file `rainbowindex build` compiles, unless you overrode it with the setting. A task passes whichever file that is. A copy without the `entry-lookup` capability, the published 0.7.0 among them, reads neither `rainbowindex.json` nor the set: it takes the first candidate path that activates the compiler, then the best match its own search finds.

A file doesn't become the entry by holding directives. The lookup passes over a stylesheet whose only Rainbow Index content is the classes it applies, a partial the entry imports, a component that imports the entry and the `@reference` component pattern from Tailwind CSS. It compares files rather than spellings, so a component that imports the entry as `../Index.css` or through a symlinked folder still imports the entry.

An entry that shows a theme keeps its place when a token `@import` names a missing file, as it does for `build`. A candidate that shows no theme and has an `@import` that couldn't be opened, such as a `src/index.css` importing through an alias declared only in `vite.config`, is only a guess, and the lookup walks on past it.

**With no entry,** the `{}` status item warns `no CSS entry` and offers a picker. The other features keep answering from the compiler's built-ins with none of your theme, so `bg-brand-500` is underlined and `flex` completes until there's an entry. Set `rainbowindex.diagnostics.enabled` to `false` in a folder that doesn't use Rainbow Index.

**With an entry that can't be used,** every command stops with `RI-1613` or `RI-1605`, and the extension says the same until the file is fixed. That covers a `rainbowindex.json` that can't be used and a `css` in it that names no file. The `{}` status item turns to an error naming the file, with the message, and the Problems panel lists it on `rainbowindex.json`.

Three more things stay true once there's an entry:

- **An imported token file counts.** Directives in a file the entry `@import`s are read, package presets included, so editing `src/tokens.css` updates completions in your components. An `@import` written as an alias, such as `@/styles/tokens.css`, opens the file it opens in the build. It's read through the aliases the project declares in `rainbowindex.json` and tsconfig `paths`, on a copy with the `path-aliases` capability. Saving a remapped alias, or a nearer tsconfig, looks the entry up again. That follows each config file the reader used, such as a monorepo's `tsconfig.base.json` above the project or the tsconfig SvelteKit generates.
- **An unsaved buffer wins over the file on disk.** Type a new `@color` and it completes before you save, in the entry or in anything it imports.
- **Each project is its own project.** A file is answered against the theme of the nearest project above it, with that project's entry and installed copy, so a monorepo's packages and repositories checked out side by side don't share a theme. Neither do the folders of a multi-root window. A project is a directory with a `package.json` where a command would find an entry among the stylesheets below it, or stop at its `rainbowindex.json`. A directory reached through a symbolic link doesn't count, and anything else in the folder is answered by the folder itself. The Theme view and the status item follow the active editor's project.

## Which copy runs

The extension loads `rainbowindex/editor` from the project's own `node_modules/rainbowindex`, so a monorepo that hoists the package above the project gets the bundled copy. It checks `editorCapabilities` rather than a version string, and where a copy lacks a feature the extension answers with its own fallback.

A copy older than 0.7.0 isn't run, because it lacks a capability the extension requires. The bundled copy answers instead. The `{}` status item names the version and says `workspace copy` or `bundled copy`, then the entry.

To change what the compiler answers in the editor, upgrade the package.

## Settings

| Setting | Type | Default | Effect |
| --- | --- | --- | --- |
| `rainbowindex.diagnostics.enabled` | `boolean` | `true` | Report unknown classes, unknown variants and directive problems. Off clears all of them, a `rainbowindex.json` problem included. |
| `rainbowindex.diagnostics.overridden` | `boolean` | `true` | Report and fade the classes `ri()` conflict resolution would drop. |
| `rainbowindex.cssEntry` | `string` | `""` | The CSS entry, relative to the workspace folder. Empty means auto-detected. |
| `rainbowindex.scan.maxCssFiles` | `number` | `200` | How many workspace stylesheets the Elements view indexes. |
| `rainbowindex.scan.maxSourceFiles` | `number` | `300` | How many source files Find References, Rename and the theme audit read. |

## Other editors

There's no first-party integration for other editors. If you need editor tooling outside VS Code today, use Tailwind or UnoCSS.

[`rainbowindex/editor`](editor-api.md) is the toolkit one would be built on. It's pure computation with no `node:` imports, it's capability-versioned and your host keeps all file access. The VS Code extension runs on it, so an integration built on it runs the same engine as the build.
