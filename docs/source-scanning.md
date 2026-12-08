# Source scanning

The compiler generates CSS for the classes it finds in your files, so a class it can't find compiles to nothing. This page says what the scanner reads, why a class goes missing and how to fix it. Start with `rainbowindex scan`, which prints what the scanner extracts from a file:

```bash
rainbowindex scan "src/**/*.tsx"
```

```text
src/App.tsx (5 classes)
  bg-brand-500
  const
  export
  flex
  p-4
```

The scanner over-collects on purpose: words like `const` match no utility, so they cost nothing in the output.

## Why a class is missing

| What you see | Why | Fix |
| --- | --- | --- |
| `scan` doesn't list the class, and your file isn't under `src/` | The [default scan](#default-discovery) reads `*.html` and `src/**` only. | Add `@source "app/**/*.{ts,tsx}";`. |
| You added a `@source`, and classes elsewhere stopped working | One positive glob replaces the defaults. | List every pattern you still need. |
| `scan` lists a cut-off class such as `bg-brand-` | The class is built at runtime, as in `` `bg-brand-${stop}` ``. The scanner reads files and doesn't run them. | Write whole class names, or list them with `@source inline("bg-brand-100 bg-brand-500")` or [`safelist()`](#safelist). |
| `scan` doesn't list a class in a `dist/`, `build/`, `public/` or `coverage/` folder at the project root, a `*.config.*` file or a `.d.ts` file | [Excludes](#default-discovery) apply to your own globs too. | Move the class, or list it with `@source inline(…)`. |
| A class from a dependency is missing | The scan reads a dependency's globs only when it [declares them](#dependency-safelists), and skips `devDependencies`. | Add `@source "node_modules/<dep>/dist/**/*.js";`. |
| `[RI-1412]` | The class has [whitespace inside its brackets](#whitespace-inside-brackets). | Write `_` for a space. |
| `[RI-1413]` | A class list holds a [brace group](class-syntax.md#variant-groups), `hover:{a b}`. | Write each class with its own prefix: `hover:a hover:b`. |
| A mixed-case class such as `fooBar` is missing | The scanner drops mixed-case names as JavaScript identifiers. | Use a lowercase name. `@a`, `@apply` and `@source inline(…)` still reach a mixed-case token. |
| `[RI-1405]` or `[RI-1411]` | The file is above 1 MB, or a line is above 10,000 characters. See [Limits](#limits). | Split the file or the line. Class attributes and helper calls on a long line still work. |
| A class in a `.php` file doesn't appear in the Vite dev server | Vite recompiles only for [the file types it knows](vite-plugin.md#hot-updates). | Edit the CSS to recompile. |
| `scan` lists the class, and it still compiles to nothing | The compiler doesn't know it. An unknown utility drops with no warning: `text-lg` doesn't exist until a directive defines it. An unknown variant warns `[RI-1004]`. | Check the spelling and your theme. `validate()` in the [editor API](editor-api.md) says why a class emits nothing. |

## Where classes come from

Classes come from 3 places, merged in this order:

1. `@source` directives in your CSS.
2. Surface globs: the CLI positional globs, or the PostCSS `sources` option.
3. Dependency safelists, discovered from your dependencies.

## Default discovery

When you give no positive glob, the scanner uses the defaults:

- `*.html` at the project root.
- `src/**/*.{html,js,jsx,ts,tsx,mdx,vue,svelte,astro}`.

One positive glob replaces the defaults completely. If you add `@source "emails/**/*.html";`, the `src/**` scan stops, so add the patterns you still need. Negated `@source not` patterns and `inline(...)` entries don't replace the defaults, and neither does a dependency's `safelistSources`.

These excludes apply to every build, your own globs included: `node_modules/**`, `dist/**`, `build/**`, `coverage/**`, `public/**`, `**/*.config.*` and `**/*.d.ts`. The folder excludes are for the project root: `src/admin/build/Toolbar.tsx` is scanned.

The exception: a positive pattern that starts with `node_modules/` escapes the `node_modules/**` exclude, so `@source "node_modules/some-lib/dist/**/*.js"` works.

When no file matches, the build warns `[RI-1401]`. It stays quiet when you gave only `inline(...)` classes and the defaults match nothing.

## `@source`

```css
@source "src/**/*.{ts,tsx}";              /* add a scan glob */
@source not "src/components/legacy/**";   /* exclude */
@source inline("underline text-brand-500"); /* force-include classes */
```

Pattern rules:

- Patterns are relative to the working directory, not to the stylesheet. Under the Vite plugin that's the Vite root, and under the PostCSS plugin it's the `cwd` option.
- Absolute paths, a drive such as `C:` included, empty patterns, null bytes and `..` segments are rejected with warning `[RI-1404]`, so a `@source` pattern can't reach outside the project root. A PostCSS `sources` pattern and a CLI glob are held to the same rules, with the same code. A dependency's `safelistSources` can, since the dependency may be installed above the root or linked in from outside it.
- `inline(...)` content splits on whitespace. Each token is added verbatim, with no filter and no variant-group expansion.
- `inline(...)` takes one quoted string. Written without its quotes, as in `inline(underline)`, it warns with `[RI-1055]` and is skipped, rather than read as a file pattern. A `@source` that names nothing warns the same way.

## What gets extracted

The scanner finds class-shaped tokens anywhere in a matched file, comments included, without parsing the file. The extra passes depend on the file type:

| File type | Extra passes beyond the token scan |
| --- | --- |
| `.html` | Quoted `class=` and `*-class=` attribute values, and Alpine's `:class` and `x-bind:class` expressions. |
| `.vue` | `:class` and `v-bind:class` expressions, static `class=`. |
| `.svelte` | `class:` directive names (dots included: `class:p-0.5` names `p-0.5`), `class=` expressions. |
| `.astro` | Static `class=`, `class:list={…}`, and the frontmatter's helper and recipe calls. |
| `.js` `.jsx` `.ts` `.tsx` `.md` `.mdx` | `className=`, `class=`, `tw=`, `classList=`, `className:` and `class:` object keys, helper calls, `cva()`, `tv()` and `recipe()` configs, `classMap()` keys. |
| Other extensions | The token scan only. |

`.md` files aren't in the default patterns. Add them with `@source`.

Recognized helper calls are `clsx`, `cn`, `classnames`, `classNames`, `cx`, `ri`, `twJoin` and `twMerge`, plus the variant helpers `cva`, `tv` and `recipe`. The recognition is by name, so a renamed import isn't followed.

The token scan understands variants, negatives, arbitrary values, fractions and the `!` suffix. It also reads the `*` and `**` child variants (`*:p-2`), a value or modifier ending in `%` (`from-50%`, `bg-red-500/50%`) and several `/` segments in one class (`text-fluid-sm/3xl/tight`).

It drops tokens that can't be classes: mixed-case names, brackets with spaces and JavaScript property access such as `arr[0]`. It reads past a [brace group](class-syntax.md#variant-groups) whole, so no word in `hover:{a b}` is a class. Where a class list holds one, that's `[RI-1413]`. Elsewhere in a file it's said nowhere, and a brace whose text holds a quote, a comma, a `;` or a `=` is code, whose strings are read as usual. A custom property name inside `(--…)` or `[…]` is exempt from the case rule, because CSS variables are case-sensitive: `w-(--sidebarWidth)` and `h-[var(--sideBar)]` are kept.

It can't drop a bare lowercase identifier, because `mode` and `flex` have the same shape and `@utility mode` would make `mode` a real class. Those tokens are still collected, match no utility and cost nothing in the output. Editor tooling tells them apart with the candidate origin: see [editor-api.md](editor-api.md#candidate-origins).

A name may be non-ASCII, because a CSS identifier may be: `class="animate-ふわっ"` is found, and so is the name in a variant, a modifier or a named group. The name characters are letters, marks and digits. A token built out of symbols, an emoji among them, isn't read as a class even though CSS would accept it as one.

That set is the only answer to what a name is. Every directive that names a token holds its names to it, and so does `rainbowindex generate-types`, so a theme can hold no token built out of characters this scan can't read: `@animate { 🌀 { … } }` is skipped with `RI-1035` rather than compiled into a rule nothing matches. The case rule is the one thing this scan asks that a directive reports instead of refusing: a mixed-case name is kept and warns `RI-1038`, because `@a`, `@apply` and inline `@source` reach it even though markup can't. See [theming.md](theming.md#animate).

### Recipe configs

A `cva()`, `tv()` or `recipe()` config contributes its class strings, not its structure. The config is read entry by entry, and its shape says which values are class lists:

- `base`, `class` and `className`.
- Every `variants.<group>.<value>` and every `slots.<slot>`.
- The `class` or `className` of a `compoundVariants` or `compoundSlots` entry.

Each can be a string, a template, an array, a helper call or tv's slot map (`{ root: "p-1", icon: "size-3" }`).

Everything else is structure: the config's keys, variant group and value names, slot names, all of `defaultVariants` and the variant picks of a compound entry. A key is a class only when something writes it as one: `hidden: { true: "hidden" }` keeps `hidden` because the string does, while `tone: { solid: "bg-red-500" }` contributes neither `tone` nor `solid`. Backticks make no difference: `` base: `hover:underline px-2` `` is the same class list as `base: "hover:underline px-2"`, and neither writes the key `hover`.

### Astro files

`.astro` files are scanned in both halves: the markup for `class="…"` and Astro's `class:list={…}` directive, and the frontmatter for helper calls (`clsx`, `cn`, `ri`) and recipe configs (`cva`, `tv`). Only a `---` fence at the very top opens a frontmatter block. A `---` in the body is body.

### Framework directives and geometry

Two shapes in markup are syntax, not class lists, and the token scan skips them.

**Directive attributes.** `class:`, `on:`, `use:`, `transition:`, `bind:`, `client:`, `is:`, `set:`, `define:` and any `v-*:` or `x-*:` namespace. Vue's `@update:visible="…"` is skipped too: an event name is an attribute name, so a `=` follows it, which separates it from the container variants `@sm:flex` and `@container/main:block`.

- Any other namespace is still your class: a typo like `hoverr:flex` in a `class` attribute reports `[RI-1004]`.
- Each directive's own payload is still read: Svelte's `class:p-0.5` contributes `p-0.5`, and `:class="…"` contributes the classes in its expression.
- Only the whole-file token scan skips these names. Inside a class list (a `class` or `className` attribute, a recognized helper call, `safelist()`) the token is a class by position, since no framework writes `client:visible` there. So a project that declares one of the names itself (`@custom use { &:hover { @slot; } }`) keeps it: `class="use:flex"` and `safelist("use:flex")` are both found.
- The same spelling in a bare string elsewhere in the file (`const cls = "use:flex"`) is skipped. `@source inline("use:flex")` forces it in.

**SVG geometry.** A quoted `d=` or `points=` attribute of any start tag is blanked before extraction, because path data tokenizes into hundreds of digit fragments (`40c-.35-1.1`, `9.17-57.2`). The rule is the position, not the element name: `<path>`, `<circle>`, `<use>`, `<SvgPath>` and `<Icon.Shape>` are all covered. A `d` that isn't an attribute of a tag is untouched: `let d = "hidden md:block"` is a class list, and so is `d={cn("stroke-1")}` or a `d = …` assignment inside a `{…}` expression container.

### Whitespace inside brackets

A class name can't hold whitespace. A class attribute, `@apply` and `safelist()` all split on it, so `bg-[url('a b')]` arrives as the 2 tokens `bg-[url('a` and `b')]` and matches nothing. The scanner drops such a token and warns with `[RI-1412]`. Write `_` for a space and `\_` for a literal underscore:

```html
<div class="bg-[url('a_b')] grid-cols-[1fr_2fr]"></div>
```

The warning needs a class-list context: a class attribute, a recognized helper call or `safelist()`. The whole-file token scan alone doesn't report, because `styles["my class"]` and ordinary prose have the same shape. One class warns once, even when an attribute and a helper call inside it both see it.

A binding's value is JavaScript, not a class list, so `:class="[a ? 'x' : '', 'y']"` doesn't report as a whole. Each string literal inside it is a class list, and does.

Every expression (a binding, a helper call's arguments, a `className={…}`) is read as JavaScript. A comment in it holds no class, so the apostrophe in `// it's the base` opens no string, and the string literals inside a template's `${…}` are class lists like the template's own text. A `//` comment ends at any line break JavaScript counts, a carriage return, U+2028 and U+2029 included, so a file saved with CR line breaks loses nothing after one. ``cn(`p-2 ${on ? "flex" : "grid"}`)`` finds `flex` and `grid` alike.

## `safelist()`

Force classes into the output from code:

```ts
import { safelist } from "rainbowindex";

const ICON_BASE = safelist("stroke-cap-round", "stroke-join-round");
```

At runtime, the function joins its string arguments and drops falsy values. At build time, the scanner extracts the literal string arguments from every file type, even inside minified code. A template literal contributes its static text and the string literals inside its `${...}` parts. The rest of those parts is code, and is skipped.

## Dependency safelists

A library can advertise its scan globs in its own `package.json`:

```json
{
	"name": "@scope/lib",
	"rainbowindex": { "safelistSources": ["./dist/**/*.mjs"] }
}
```

The scanner walks your `dependencies` and `peerDependencies`, and scans those globs inside each package. It skips `devDependencies`: add a manual `@source "node_modules/<dep>/..."` for a dev dependency. Patterns must stay inside the package root, or the entry is skipped with warning `[RI-1410]`.

This is one half of the [preset protocol](preset-protocol.md): a package that ships tokens declares them in a stylesheet and declares where its classes live, and you write one `@import`.

## Caching

Scan results cache per file, keyed on path plus modification time plus size, and each project keeps its own cache. Rebuilds re-read only changed files. Read errors aren't cached, so a file you fix is read again. The cache holds 20,000 entries, and past that the oldest entry makes room for each new one.

Under `rainbowindex --watch` and the Vite dev server the watcher reports changes, so a file it covers is trusted without checking its modification time, and the list of files a pattern matches is kept until a file is added or deleted there.

A file the watcher doesn't cover is checked on every rebuild, as a one-shot build checks it: a dependency's `safelist()` sources in `node_modules`, or a workspace package linked in from outside the project, pick up an edit on the next rebuild. Nothing rebuilds for that edit on its own. The next change to a watched file does.

## Limits

| Limit | Value | On breach |
| --- | --- | --- |
| Source file size | 1 MB | File skipped, `[RI-1405]`. |
| Inline `@source` content | 100 KB | Directive skipped, `[RI-1406]`. |
| Line length in the token scan | 10,000 characters | Line dropped, `[RI-1411]`. Class attributes and helper calls on the line still work. Not reported for the files a `node_modules/…` glob or a dependency safelist names, since minified dists are what the limit is for. |
| Glob resolution | 30 seconds | `[RI-1402]`. |
| File read | 10 seconds | `[RI-1403]`. |

There's no binary detection. The size and line limits are the only guards against generated files.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-1004` | Unknown variant. The class was dropped. |
| `RI-1035` | An invalid name or key in a directive. |
| `RI-1038` | An uppercase letter in a name that lands in a class. |
| `RI-1055` | A malformed `@source`. The directive was skipped. |
| `RI-1401` | No source files matched the globs. |
| `RI-1402` | A glob failed or timed out. |
| `RI-1403` | The scanner failed to read a source file. |
| `RI-1404` | An `@source`, PostCSS `sources` or CLI pattern was rejected. |
| `RI-1405` | A source file is above 1 MB. |
| `RI-1406` | Inline `@source` content is above 100 KB. |
| `RI-1410` | A dependency's `safelistSources` entry is invalid. |
| `RI-1411` | Lines above 10,000 characters were skipped. |
| `RI-1412` | A class list holds a class with whitespace inside its brackets. |
| `RI-1413` | A class list holds a brace group, which no rule can match. |

The full table is in [diagnostics.md](diagnostics.md).
