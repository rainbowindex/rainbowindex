# Class merge: `ri()` and `createRi()`

`ri()` merges class strings so the rightmost class wins a conflict. It replaces `clsx` for conditional composition and `tailwind-merge` for conflict resolution, and it reads your own theme to decide what each class sets. With a bundler plugin, that theme reaches `ri()` on the client and in SSR with no code of yours.

```ts
import { ri } from "rainbowindex";

ri("px-2 py-1", isActive && "bg-brand-500", "px-4");
// → "py-1 bg-brand-500 px-4"   (px-2 is dropped: px-4 wins)
```

Merge classes with `ri()`, rather than `cn()` or plain string concatenation. For a component's variants, such as "a button has a size and a tone", build them with [`recipe()`](recipe.md), which is this same merge with a typed surface over it.

## Replacing `clsx` and `tailwind-merge`

| You write today | With `ri()` | What changes |
| --- | --- | --- |
| `clsx("a", cond && "b")` | `ri("a", cond && "b")` | Nothing. |
| `clsx(["a", ["b"]])` | `ri(["a", ["b"]])` | Nothing, down to 10 levels of nesting. |
| `clsx({ active: cond })` | `ri(cond && "active")` | The object form isn't supported. An object is skipped and warns with `[RI-2015]` in development. |
| `twMerge("px-2 px-4")` | `ri("px-2 px-4")` | Nothing: it returns `"px-4"`. |
| `cn(...)`, built from both | `ri(...)` | Conflicts resolve against your theme, so a `@utility` or a `@color` name you declared merges like a built-in. |

The scanner keeps reading `clsx`, `cn`, `classnames`, `classNames`, `cx`, `twJoin` and `twMerge` calls as class lists, so you can move one file at a time.

The cost is that `ri()` needs your theme. With no theme published it has to guess at project-defined names, and it can guess wrong: see [`ri()` versus `createRi()`](#ri-versus-createri) for what to set up.

## Inputs

```ts
type ClassInput = string | false | null | undefined | ClassInput[];
ri(...inputs: ClassInput[]): string;
```

- Strings, nested arrays and falsy values are accepted. Falsy values contribute nothing.
- Objects and numbers are skipped, not stringified. They warn with `[RI-2015]` in development, apart from `0`, which is falsy.
- The input splits at whitespace, as a `class` attribute does, brackets or not: `bg-[url('foo bar')]` is the 2 words `bg-[url('foo` and `bar')]`, which is also what the browser sees. Whitespace is the browser's: space, tab, line feed, carriage return and form feed. A no-break space or a vertical tab is part of the class beside it, as it is to the browser and to `@apply`. Write the space as `_`: `bg-[url('foo_bar')]`.
- A class list has no [variant groups](class-syntax.md#variant-groups). `ri("hover:{underline p-4}", "hover:p-2")` returns all 3 words as written, they conflict with nothing, and the build reports `[RI-1413]` for the literal.

## `ri()` versus `createRi()`

What you have to do depends on where the merge runs. This table covers the client, SSR and the build.

| Situation | Use | What you have to do |
| --- | --- | --- |
| Vite: client, SSR and build | `ri()` | Nothing. Add the plugin from `rainbowindex/vite`. |
| Webpack, Rspack, Rollup, esbuild, Farm | `ri()` | Nothing. Add the plugin for your bundler. |
| A bundler with no plugin API, such as Next.js on Turbopack | `ri()` | Run `rainbowindex generate-snapshot`, then import the file once. |
| Node.js with no bundler: a script, a server, a test | `ri()` or a bound merger | Publish a theme, or bind one. See [getting a snapshot](#getting-a-snapshot). A compile doesn't publish. |
| Many themes in one process: multi-tenant, per-request themes | `createRi(snapshot)` | Build one merger per theme. |

`ri()` answers by asking the *published theme* what properties a class sets. Each text size, weight, font slot and color name is project-defined, so this isn't optional detail: with no theme published, `ri("text-lg text-white")` reads `text-lg` as a color, decides the 2 conflict and returns only `text-white`.

Compiling doesn't publish a theme: not `compileProject()`, not `createCompiler().compile()`, not the PostCSS plugin. The Vite and bundler plugins publish one through a module they prepend, and the generated snapshot module publishes one when your app imports it. A browser bundle never compiles at all, so the client needs one of those.

### Vite: nothing to do

The plugin serves a virtual module holding your theme and prepends it to each module that imports `rainbowindex` or `rainbowindex/recipe`. ES imports evaluate in order, so the theme is published before your code runs, in dev, in a build and in SSR. Editing your CSS entry republishes it over HMR. The theme is your CSS entry's, as every command reads it.

### Webpack, Rspack, Rollup, esbuild, Farm: also nothing to do

It's the same mechanism, with one import per bundler:

```js
// webpack.config.js
const rainbowindex = require("rainbowindex/webpack").default;
module.exports = { plugins: [rainbowindex()] };
```

```js
// rspack.config.mjs      → "rainbowindex/rspack"
// rollup.config.mjs      → "rainbowindex/rollup"
// esbuild                → "rainbowindex/esbuild"
// farm.config.ts         → "rainbowindex/farm"
import rainbowindex from "rainbowindex/rollup";

export default { plugins: [rainbowindex()] };
```

All 5 take the same 2 options, and a project that needs neither passes none:

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `cwd` | `string` | `process.cwd()` | Where the CSS entries are looked for. Set it when the bundler runs from somewhere else. It's the name the PostCSS plugin and the lint rules use. |
| `snapshot` | `boolean` | `true` | Publish the theme and prepend its import. Turn it off only when the app passes its own snapshot to `createRi()`. |

Any other key, or a value of another type, throws `[RI-0002]` where the plugin is made, naming the key.

The plugin finds your CSS entry the way every command finds it, publishes its theme (the one `rainbowindex generate-snapshot` writes) and prepends its import to each module that reaches `ri()`. It registers the entry, each stylesheet the entry imports and the config files an alias was read through as build dependencies, so a token edit rebuilds. Another stylesheet that activates Rainbow Index, or a CSS module declaring a `@utility`, isn't part of the theme. `rainbowindex/unplugin` exports the raw factory for anything not listed here.

It doesn't compile your CSS. That's the PostCSS plugin's job on these bundlers, through `postcss-loader` or your usual PostCSS setup. `rainbowindex/vite` is a superset: it injects PostCSS into Vite's config for you and does finer-grained HMR.

### Next.js: the snapshot, for now

Next.js 16 builds with Turbopack by default, and Turbopack has no JavaScript plugin API, so `rainbowindex/webpack` has nothing to attach to. On Next.js, run the command instead:

```sh
rainbowindex generate-snapshot
```

That writes `rainbowindex-snapshot.ts`. Import it once, as early as possible:

```ts
// app entry, before anything that calls ri()
import "./rainbowindex-snapshot";
```

Run it again when the theme changes. Unchanged input rewrites the file byte-identically, so it's safe to commit and safe to run in a build step. `--css` names the entry and `-o` the output: see [cli.md](cli.md). A `"use client"` component imports the bound `ri` from that file rather than from `rainbowindex`: see [frameworks.md](frameworks.md).

If you're considering `next build --webpack` to get the plugin instead, know 2 things. The snapshot plugin works there. But Next.js's webpack CSS pipeline requires PostCSS plugins named as **strings** and then `require()`s them, and this package is ESM-only: `require("rainbowindex")` yields the module namespace rather than the plugin, and PostCSS rejects it. Compiling your CSS under that path needs a small CommonJS wrapper that re-exports `.default`. Turbopack's config loader has no such problem, which is why the [Next.js example](https://github.com/rainbowindex/rainbowindex/tree/main/examples/nextjs) stays on the default builder.

### Many themes in one process

`createRi(snapshot)` binds a merger to one frozen snapshot with its own cache, so 2 requests rendering 2 themes can't leak into each other. The generated module exports one for you:

```ts
import { ri } from "./rainbowindex-snapshot";  // bound, not the shared default
```

Importing that module also publishes its theme to the default `ri()`, so with more than one theme, keep calling the bound one.

`createRi()` with no argument binds, at creation time, to the snapshot published at that moment. Create it after you publish, not before. A later publish doesn't reach it.

## Getting a snapshot

Three flows work:

```ts
// A. Isolated compiler, when your server compiles
import { createCompiler } from "rainbowindex";

const compiler = createCompiler();
const result = compiler.compile(classNames, theme);
const ri = compiler.createRi();          // bound to this compile, and it publishes nothing
```

```ts
// B. Manual context
import {
	createCompilationContext, registerColorNames,
	finalizeCompilationContext, createRi,
} from "rainbowindex";

const ctx = createCompilationContext();
registerColorNames(ctx, ["accent"]);
const snapshot = finalizeCompilationContext(ctx);   // also updates the default ri()
const boundRi = createRi(snapshot);
```

```ts
// C. From the project's CSS entry
import { createRi } from "rainbowindex";
import { createEditorSession } from "rainbowindex/editor";

const session = createEditorSession({ css });   // the text compileProject({ css }) compiles
const boundRi = createRi(session.snapshot());
```

- In flow A, `compiler.createRi()` before the first `compile()` binds to the published snapshot instead. Its types take strings and falsy values, not arrays.
- In flow C, a session reads no file, so an entry that keeps its tokens behind an `@import` needs the resolver `compileProject` uses for the same entry: `createEditorSession({ css, cssPath, resolveImport: createNodeImportResolver({ cwd }) })`.
- To make a snapshot the default for every `ri()` call, publish it: `publishSnapshot(session.snapshot())`. `compileProject()` doesn't do this, so after it the default `ri()` still doesn't know that project's custom utilities and colors.

## Conflict rules

These decide what `ri()` keeps. The common ones:

- The merge scans right to left. A class is dropped only when each CSS property it sets is already claimed by a class to its right.
- A shorthand claims its longhands: `ri("px-2 py-1", "p-4")` returns `"p-4"`.
- A longhand to the right doesn't drop a shorthand to its left: `ri("p-4", "px-2")` returns `"p-4 px-2"`. The cascade settles it.
- Variants partition the namespace. `hover:p-2` doesn't conflict with `p-4`. `sm:hover:p-4` and `hover:sm:p-2` do, because variant order doesn't matter there.
- The `!` suffix partitions the namespace too. An important class and a normal class don't drop each other.
- Negative and positive forms conflict: `-mt-4` against `mt-2`.
- An unknown class passes through and isn't dropped.
- A custom utility with several properties survives a partial override: `ri("card p-8")` keeps `card` when `card` also sets a background.
- Prefixes with 2 meanings resolve by what the value is. `text-lg` is a size and `text-brand-500` is a color, so they don't conflict. No text scale ships, so `ri()` learns the size names from the published theme. With none published, or with a name no `@text` defines, `text-{name}` reads as a color.

### Variants in detail

- A colon inside a bracket or a quote is part of the value, so `hover:content-['a]:b']` is a `content` class under `hover` and conflicts with `hover:content-['x']`.
- Only the variants between the fixed ones reorder. `*`, `**`, the pseudo-element variants and any `@custom` variant that moves the rule off the element (`@custom kids (& > *);`) keep their place, so `*:hover:p-2` and `hover:*:p-4` style different elements and both stay. A `@custom` variant reaches `ri()` through the theme snapshot, so under no theme it reorders like `hover`.
- An arbitrary `[…]` variant is fixed too when its selector can move the rule: a combinator, a descendant or a `::` after the `&` (`[&>p]`, `[&_a]`, `[>div]`, `[&::before]`). One that only tests the element it's on reorders like any other: `hover:[.active]:p-4` and `[.active]:hover:p-2` are the same rule, so the second wins.

### Arbitrary values

- An arbitrary property claims its named property: `[border:1px_solid_red]` drops `border-t-2` to its left.
- A `-physical-` class claims what its logical spelling claims: `ri("border-s-4 border-s-physical-2")` returns `"border-s-physical-2"`.
- An arbitrary size is a font size and nothing more, where a theme size carries its line height, so `ri("text-lg text-[20px]")` keeps both: the 20px rule sets the size and `text-lg` still sets the leading. Give the arbitrary one a line height (`text-[20px]/7`) and it replaces `text-lg` outright. `text-[red]` is a color.
- An unhinted custom property is a color, on the families that take either a color or a value of their own: `border-(--c)`, `outline-(--c)`, `stroke-(--c)`, `decoration-(--c)`, `text-(--c)`, `from-(--c)`, `ring-(--c)` and `ring-offset-(--c)` each conflict with the color of their family, not its width, size or position. A hint says otherwise: `text-(length:--c)` is a size, so it conflicts with another size rather than with `text-red-500`. See [a value or a color](class-syntax.md#a-value-or-a-color).
- A `/modifier` past an arbitrary value is an alpha, and an alpha lands on a color. So `border-[#fff]/50` conflicts with `border-red-500`, while `p-[3px]/7`, `border-[length:1px]/7` and `rounded-[3px]/7` compile to no rule, claim nothing and stay beside the class that styles the element. `text` and the gradient directions are the exceptions: their modifier is a line height or an interpolation method, so `text-[20px]/7` and `bg-linear-[to_r]/oklab` are classes like any other.
- `shadow/20`, the bare `@shadow` DEFAULT at 20% alpha, conflicts with `shadow-md`, because a modifier on a bare form replaces that form's own value.

### Classes that set nothing

A class that sets nothing drops nothing:

- An arbitrary value that names nothing: `text-[]`, `text-()`, `bg-(--)` and `p-[color:]` compile to no rule, so `` ri(`text-[${size}]`) `` with an empty `size` keeps the color that was already there. `bg-[--]` and `bg-[_]` aren't empty: `--` is a value the bracket spelling passes through and `_` decodes to a space.
- A color-only family with a value that's no color. `bg`, `accent`, `caret`, `fill`, `placeholder`, `divide`, `scrollbar-thumb` and `scrollbar-track` have no value of their own, so `accent-[50%]`, `bg-[3px]` and `scrollbar-thumb-[length:var(--x)]` compile to no rule: `ri("accent-red-500 accent-[50%]")` keeps both.
- A negative spelling that compiles to nothing: `ri("inset-4 -inset-auto")` keeps both, because `auto` has no sign. Adding a body to the positive name doesn't change that: `@utility inset-auto { &:hover { … } }` leaves `inset: auto` standing under `inset-auto` and still nothing under `-inset-auto`. Writing the sign into the name does: `@utility -inset-auto { inset: 1px; }` makes that class a class, and it claims what it declares.
- A custom utility that sets nothing on the element itself, one whose rules are all nested, such as `@utility card { &::before { … } }`.

### Where `ri()` over-claims

`ri()` answers from a theme snapshot, which carries the properties each utility declares, not the values it was asked about. In the shapes below `ri()` claims a property the class doesn't set, so the class to its left can be dropped although its rule still applies. Write the 2 classes in the other order, or don't write both.

- **A `/modifier` on a class a `@utility` of yours shadows.** A modifier on a custom utility is an alpha, and it lands only where the body carries a color slot. So with `@utility text-lg { color: red }` declared, `text-lg/7` compiles to the **built-in** size and line height, because the body has no color for the `7` to reach, while `ri()` claims the custom utility's `color`.
- **A value the built-ins decline under a functional root that only nests.** `@utility flex-* { &:hover { gap: var(--value) } }` adds a state and leaves `flex: 2` standing under it, so `flex-2` still claims `flex`. `flex-zzz` claims it too, and compiles to the hover block alone. A color name gets the same approximation: `text-red-500` claims `color` in a theme that defines no `red`, where the class compiles to nothing.
- **An arbitrary value the family's generator refuses.** `fade-in-[3px]` and `break-inside-[3px]` compile to nothing and still claim their family's property. Where the value's *type* decides it, the claim reads the same check the generator does: `bg-[3px]`, `accent-[50%]`, `scrollbar-thumb-[length:var(--x)]` and `p-[color:var(--x)]` claim nothing, as the rule they compile to does.
- **A `/modifier` on a shadow that carries no color.** `shadow-[0_1px_2px_red]/50` compiles and is claimed. `shadow-[3px]/7`, `text-shadow-[var(--x)]/50` and their siblings on the 4 shadow families claim the family's property and compile to nothing. Other families claim nothing for that shape.
- **A modifier the root's own form refuses.** Six roots take a `/modifier` with no value in front of it: `shadow`, `bg-conic`, `bg-radial`, `@container`, `@anchor` and `@anchor-to`. The claim is the root's, which can't read the modifier. `@container/20` names no CSS ident and `shadow/oklab` is no alpha, so both compile to nothing and still claim. Other roots claim nothing for that shape: `gap-x/20` and `inset-ring/20` compile to nothing and stay beside the class that styles the element.

## The `[RI-2004]` warning

The default `ri()` warns once per process when it merges a class whose meaning depends on a theme, and no theme has been published. The message names the class it had to guess about: one whose reading asked the theme for a name (is `lg` a text size, is `accent` a color), or one nothing built in claims, which is a custom utility under some theme and a typo under none. So `ri("border-2 border-accent")` warns, because under no theme `border-accent` reads as a width and drops `border-2`.

It fires wherever it happens, browser included, because a wrong merge is a wrong answer anywhere. It doesn't fire for classes no theme can change (`flex`, `p-4`, `text-center`, `border-red-500`), nor for a single class, which merges to itself.

To fix it, install the Vite plugin or your bundler's plugin, or run `rainbowindex generate-snapshot` and import the generated module once, or pass a snapshot to `createRi(snapshot)`.

Publishing any theme silences it, including an empty one. A single-theme app that publishes at startup is correct and isn't warned at.

## Browser entry

Browser bundles resolve `rainbowindex` to a client-safe entry. It exports `ri`, `createRi`, `safelist`, the context functions and the snapshot functions below. It doesn't export `compileProject`, `createCompiler` or the PostCSS plugin. The default export throws `[RI-2003]` when called, so a wrong import fails loudly.

Use named imports in client code: `import { ri } from "rainbowindex"`.

A snapshot holds Sets, which `JSON.stringify` turns into `{}` without complaint, so `serializeSnapshot` is the safe way to send one across a server and client boundary:

```ts
// server
const wire = serializeSnapshot(createEditorSession({ css }).snapshot());
// client, before anything calls ri()
publishSnapshot(hydrateSnapshot(wire));
```

A snapshot from another release, one whose `format` this version doesn't read, degrades instead of throwing: `hydrateSnapshot` warns `[RI-2014]` in development and returns the built-in defaults, and `ri()` guesses at the project-defined names. In production nothing warns, because publishing those defaults also silences `[RI-2004]`. A payload that carries the current `format` is trusted as written, because `serializeSnapshot` is what writes one. A hand-edited or truncated one throws, at hydration or on the first merge.

## Limits

| Limit | Value | Behavior |
| --- | --- | --- |
| Cache | 2 generations of 500 entries, per merger | When the newer fills, the older is dropped. A hit on the older moves it to the newer. Publishing clears the default `ri()`'s cache. |
| Cache key | 2,048 characters | Longer keys skip the cache. The merge stays correct. |
| Array depth | 10 | Deeper input is dropped with warning `[RI-2011]`. |
| Class length | 500 characters | Longer classes are dropped with warning `[RI-2006]`. |
| Classes per call | 10,000 | Excess is dropped with warning `[RI-2012]`. |

Warnings `[RI-2006]`, `[RI-2011]`, `[RI-2012]` and `[RI-2015]` throttle to one per 60 seconds per code.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-0002` | A bundler plugin got an option it can't use. Thrown where the plugin is made. |
| `RI-1413` | A class list holds a brace group, which no rule can match. |
| `RI-2003` | The default export was called in a browser bundle. Thrown. |
| `RI-2004` | The default `ri()` merged a theme-dependent class with no theme published. |
| `RI-2006` | A class above 500 characters was dropped. |
| `RI-2011` | Array nesting above depth 10. |
| `RI-2012` | More than 10,000 classes in one call. |
| `RI-2014` | A published snapshot was written in a format this version doesn't read, so its theme was ignored. Dev only. |
| `RI-2015` | An input that isn't a string, an array or falsy was skipped. Dev only. |

The full table is in [diagnostics.md](diagnostics.md).
