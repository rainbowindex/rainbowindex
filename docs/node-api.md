# Node API

Compile from your own script: `compileProject` takes a CSS string and your classes and returns the stylesheet, with no file scan and no config file. The main entry also exports the class merger, an isolated compiler for server rendering and the PostCSS plugin. To scan your source files as well, use the [CLI](cli.md) or the [Vite plugin](vite-plugin.md) instead.

```ts
import { compileProject } from "rainbowindex";

const { css, diagnostics } = await compileProject({
	css: "@color { brand: 0.18 330; }",
	classNames: ["bg-brand-500", "p-4"],
});

console.log(css); // :root with --color-brand-500 and --spacing, the preflight, then .bg-brand-500 and .p-4
for (const { message } of diagnostics) console.warn(message);
```

## `compileProject`

`compileProject(options)` compiles in memory and returns a promise of the result. Classes come from strings: a list you hand over, or source text it scans.

```ts
const result = await compileProject({
	css: "@color { brand: 0.18 330; }",
	sources: [{ content: '<div class="text-white p-4"></div>' }],
});

result.classNames; // ["class", "text-white", "p-4"]: the scan over-collects, and strays such as "class" compile to nothing
```

Options:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `css` | `string` | required | The CSS input with directives. |
| `classNames` | `Iterable<string>` | none | Classes to compile, read as written by hand. |
| `sources` | `Iterable<{ path?: string; content: string }>` | none | In-memory source files. Classes come from scanning `content`, and the extension of `path` picks the extractor. |
| `cssPath` | `string` | none | Path of the CSS entry. Supplying it turns on `@import` inlining, rooted at the entry's directory, and `@apply` diagnostics name it. |
| `resolveImport` | `ImportResolver \| null` | the filesystem when `cssPath` is set, otherwise none | How an `@import` specifier becomes a file. `null` leaves every import untouched, even with `cssPath`. See [`@import` inlining](#import-inlining). |
| `resolveFonts` | `(fonts, report) => fonts \| Promise<fonts>` | the Google resolver | Replaces font resolution, to avoid network requests. It returns the resolved slots. A `Diagnostic` it hands `report.report()` joins the compile's own, deduplicated and filtered by `ri-disable`, which is how the Google resolver reports `RI-12xx`. |
| `processCssFunctions` | `boolean` | `true` | Resolves the Rainbow Index CSS functions (`--theme()`, `--spacing()`, `--alpha()`) in your own CSS. `false` leaves them as written. |

Result:

| Field | Type | What it holds |
| --- | --- | --- |
| `css` | `string` | The whole stylesheet: `sections`, then `userCSS`. The `@charset`, `@import`, `@layer` and `@namespace` statements `userCSS` opens with go above both, because a browser drops an `@import` below a rule. |
| `sections` | `string[]` | The generated output only. |
| `userCSS` | `string` | Your own CSS, with the directives stripped and the CSS functions compiled. |
| `classNames` | `string[]` | The classes the compile was handed, plus the ones your own `@apply` names. Stray words from a scan stay here and compile to nothing. |
| `theme` | `ResolvedTheme` | The theme the compile resolved, with its fonts. Pass it to [`createCompiler`](#createcompiler). |
| `diagnostics` | `readonly Diagnostic[]` | What the analysis and the compile found, in order, each once: `{ code, severity, message, span, url }`, with `entry` and `file` where the compiler knows them. There's no `warnings` list, so print a diagnostic's `message` where you want text. |
| `sink` | `WarningSink` | Where to report what you find after the compile, with `sink.report(diagnostic)`. It owns `diagnostics`, so what you report appears there, deduplicated and filtered by `ri-disable` like the compile's own. |

`RI-1002`, for an arbitrary value nothing resolves, is raised for `classNames` and for classes your own `@apply` names, not for classes scanned from `sources`.

Problems in your CSS come back in `diagnostics`, and the compile carries on. A throw from your `resolveImport` or `resolveFonts` rejects the promise.

Limits:

- **No file scan and no `cwd` option.** Files are read for an `@import`, once `cssPath` asks for it, and for a Google font slot.
- **A Google font slot reaches the network.** The default font resolver fetches metadata, and reads and writes the cache at `node_modules/.cache/rainbowindex/google.json`. `RI_OFFLINE=1` still reads that cache. Pass your own `resolveFonts` for no filesystem or network access. See [environment-variables.md](environment-variables.md).
- **`@apply` isn't expanded.** Its classes compile into `sections`, and the statement stays in `userCSS` as written. Expanding it takes the [PostCSS plugin](postcss-plugin.md).
- **The default `ri()` stays as it was.** The result isn't a compilation context, so don't pass it to `finalizeCompilationContext`. For a merge snapshot of the same theme, use `createEditorSession({ css }).snapshot()` from `rainbowindex/editor`. See [class-merge.md](class-merge.md).

### `@import` inlining

Without `cssPath`, a bare CSS string has no base a relative specifier could resolve against, so imports pass through untouched. Give it a path and directives in imported files are read, and their CSS is emitted once, in import order:

```ts
await compileProject({
	css: '@import "rainbowindex";\n@import "./tokens.css";',
	cssPath: "/app/src/index.css",
	classNames: ["bg-brand-500"],
});
```

This default resolver reads no path from the root and no `rainbowindex.json`, because the entry's folder isn't the project's root. It does read tsconfig `paths`, found from each importing file. To read from somewhere else, such as an in-memory map, a virtual file system or a bundler's resolver, supply `resolveImport`:

```ts
const files = new Map([["/app/src/tokens.css", "@color { brand: 0.18 330; }"]]);

await compileProject({
	css: '@import "rainbowindex";\n@import "./tokens.css";',
	cssPath: "/app/src/index.css",
	classNames: ["bg-brand-500"],
	resolveImport: (specifier, from) => {
		const path = new URL(specifier, `file://${from}`).pathname;
		const content = files.get(path);
		return content === undefined ? null : { path, content };
	},
});
```

It takes `(specifier, from)`, where `from` is the importing file's path, or `undefined` for an entry with no `cssPath`. It returns one of these, and `RI-1041` says which miss it was. `ImportMiss` is exported from the root and from `rainbowindex/editor`.

| It returns | Which means |
| --- | --- |
| `{ path, content, fromPackage? }` | The file. `path` is the identity used for cycle detection, so the same file must always yield the same string. |
| `null` or `{ reason: "missing" }` | Nothing's there. |
| `{ reason: "alias", matches }` | Aliases matched and none of their files is there. `RI-1041` names them rather than saying to declare one. |
| `{ reason: "too-large", path, bytes }` | A file over the 5 MB a stylesheet may be. `RI-1041` says to split it. |
| `{ reason: "unreadable", path, message }` | A file that's there and couldn't be opened. `RI-1041` says to make it readable. |

Add `fromPackage: false` to a file an alias opened: it's the project's own, and keeps its comments, a `ri-disable` among them, where a package's are dropped. Without it the specifier's shape decides, and a bare one is a package's.

What the resolver is handed:

- **The file a specifier names**, without a resource query or a fragment: `./tokens.css?v=2` arrives as `./tokens.css`.
- **An `@import` with a `layer()`, `supports()` or media condition.** It's read too, inside the at-rules the condition spells. Directives it holds apply globally and warn `RI-1036`.
- **A path from the project's root**, such as `/src/tokens.css`. Resolve it against the root, or return `null` and the import is left for the browser as the URL it then is, with no diagnostic.

The resolver isn't asked about a URL or about `@import "rainbowindex"`. What's left alone, the caps and the codes are in [cli.md](cli.md#import).

### Running the import step yourself

`inlineDirectiveImports(css, options)` and `createNodeImportResolver(options)` are exported for callers that want to run this step themselves.

`inlineDirectiveImports` options:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `resolve` | `ImportResolver` | required | How a specifier becomes a file. |
| `from` | `string` | none | The path of the CSS being inlined, so its relative imports resolve. |
| `maxDepth` | `number` | `8` | How deep the imports may nest before `RI-1043`. |
| `maxBytes` | `number` | 5 MB | The total inlined size before `RI-1044`. |

It returns:

| Field | What it holds |
| --- | --- |
| `css` | The text with what could be read inlined. |
| `files` | Each file read, in first-visit order: what a watcher adds to what it watches. |
| `resolved` | `files` with what each held: `{ path, content, inPackage }`. |
| `unreadImports` | Every `@import` left in place because what it names couldn't be opened, in order, as `{ specifier, aliases }`: the specifier as written and the declared aliases that matched it, none for most. |
| `diagnostics` | What reading them found: `RI-1041` to `RI-1044`. |

`createNodeImportResolver` options:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `cwd` | `string` | required | The folder a specifier with no importer resolves from: relative paths, aliases and package lookups alike. |
| `root` | `string \| null` | `cwd` | Where a path from the root and `rainbowindex.json` are read. `null` names no project: a path from the root is left as a URL, and only tsconfig `paths` map an alias. |
| `aliases` | `Readonly<Record<string, string>>` | none | Aliases given in code, with absolute targets, tried first. |
| `declaredAliases` | `boolean` | `true` | `false` reads neither `rainbowindex.json` nor a tsconfig, which is how Vite reads a stylesheet's `@import`. Aliases given in code still apply. |
| `onAliasConfigs` | `(files) => void` | none | Hears, for each specifier read as an alias, the config files the answer rests on: each one read, and each nearer place a tsconfig was looked for and isn't. A caller that keeps what it built from the imports has to watch these as well as the files. |

A relative path resolves from the importing file, and a path from the root under `root`. A bare specifier is an alias before it's a package: `aliases`, then `aliases` in the `rainbowindex.json` under `root`, then `paths` in the nearest tsconfig, then a package through `require.resolve`, so its `exports` map decides. See [cli.md](cli.md#aliases).

It answers with the values above, so an imported file over 5 MB, or one that's there and can't be opened, is `RI-1041` saying so rather than "check the path". A throw from your callback leaves that import unread. An optional second argument, `{ tried(path), unstampable() }`, hears each file tried and each package lookup that found nothing.

## `createCompiler`

`createCompiler()` returns an isolated compiler for concurrent server rendering: `{ compile, createRi }`. It takes a resolved theme rather than a CSS string, so get one first.

```ts
import { compileProject, createCompiler } from "rainbowindex";

const { theme } = await compileProject({ css: "@color { brand: 0.18 330; }" });

const compiler = createCompiler();
const result = compiler.compile(["bg-brand-500", "p-4"], theme); // a CompilationResult
const ri = compiler.createRi(); // merges against the theme it compiled

ri("px-2 px-4"); // "px-4"
```

Each compiler holds its own latest merge snapshot. What it shares with other compilers is keyed by theme object and read-only once built: the per-class compile memo, the variant memo and the theme's merge snapshot. So 2 compilers can't see each other's results. Don't mutate a resolved theme after it's built. A result shares nothing with those memos, so you may mutate it. `compile()` publishes nothing, so the default `ri()` stays as it was.

`createRi()` binds the theme of the latest `compile()`, so call it after compiling. Before any compile, it binds the snapshot published at that moment.

`compile(classNames, theme, options?)` accepts any iterable of class names, and a bare string counts as a list split where a `class` attribute splits: at a space, a tab, a line feed, a carriage return or a form feed, and not at a no-break space. A non-iterable class list throws `[RI-2008]`, and a non-object theme throws `[RI-2007]`: an `Error` whose `diagnostic` field is the code's `Diagnostic`, as every stop the compiler makes on purpose is.

The third argument is a `CompileOptions`:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `authored` | `ReadonlySet<string>` | every class counts as authored | The classes written by hand, when that's a subset of the list. Warnings that would be noise for a scanned class, such as `RI-1002` for an arbitrary value nothing resolves, are raised only for these. |
| `userCSS` | `string` | none | Your own CSS, with the directives stripped and the CSS functions compiled. It's read once, after the classes, for the tokens it names (`var(--color-brand-500)` written by hand keeps the token in `:root`) and for the `@property` scaffolding its rules need. |

A `CompilationResult` holds:

| Field | Type | What it holds |
| --- | --- | --- |
| `rules` | `CompiledRule[]` | Each rule's `selector` and `css`, in emission order: the cascade order, then the selector. |
| `keyframes` | `string[]` | The engine's own `@keyframes` blocks that the rules and `userCSS` need. A theme animation's keyframes aren't here: they follow the `--animate-*` variable the token layer writes, and `compileProject`, the plugins and an editor session's `render()` emit them with the tokens. |
| `registrations` | `{ name, syntax, initial }[]` | The `@property` registrations that the rules and `userCSS` need. |
| `usedColorNames` | `Set<string>` | Whole color token names read, stops included: `red-500` is stop 500 of `red` where `red` is a ramp. |
| `usedTextColorNames` | `Set<string>` | The subset of `usedColorNames` a `color:` declaration reads. |
| `usedTextSizes`, `usedFonts`, `usedShadows`, `usedAnimations`, `usedDurations`, `usedEasings`, `usedBreakpoints`, `usedWeights`, `usedTracking`, `usedLeading`, `usedBlurs`, `usedZIndices`, `usedOpacities` | `Set<string>` | The token names read, one set per family. |
| `diagnostics` | `Diagnostic[]` | What the compile found, in order, each once. |

The token layer prunes `:root` by the used sets. Each token family adds a set, so a `CompilationResult` written out by hand stops typechecking when a family is added.

## The compilation context

A context teaches the merger about your custom classes by hand, when you have no theme for it to read:

```ts
import {
	createCompilationContext,
	finalizeCompilationContext,
	registerColorNames,
	registerCustomUtility,
} from "rainbowindex";

const ctx = createCompilationContext();
registerCustomUtility(ctx, "card", ["background-color", "border-radius", "box-shadow"]);
registerColorNames(ctx, ["accent"]);
const snapshot = finalizeCompilationContext(ctx);
```

| Function | What it does |
| --- | --- |
| `createCompilationContext()` | Returns a fresh mutable context, holding the built-in font slots and no claims. |
| `registerCustomUtility(ctx, name, properties, functional = false)` | Adds a custom class to conflict resolution, with the CSS properties it sets. `functional: true` registers a root, so `glow` covers `glow-2`. |
| `registerCustomTextSizes(ctx, sizes)` | Classifies `text-{name}` as a size, not a color. |
| `registerCustomFontFamilies(ctx, families)` | Classifies `font-{name}` as a family, not a weight. |
| `registerColorNames(ctx, names)` | Classifies a bare color name such as `border-accent` as a color. `accent-500` matches by its shape and needs no registration. |
| `finalizeCompilationContext(ctx)` | Copies the context into a snapshot, publishes it as the snapshot the default `ri()` reads, clears the default `ri()` cache and returns the snapshot. Later registrations on `ctx` don't reach it. |
| `publishSnapshot(snapshot)` | Makes a snapshot the one the default `ri()` reads, and clears that cache. |
| `serializeSnapshot(snapshot)` | Returns a JSON-safe `SerializedSnapshot`, with each set flattened to a sorted array. |
| `hydrateSnapshot(data)` | Rebuilds a snapshot from that form. It takes `unknown`, because what it's there for is checking a value that came over the wire. A wrong or missing format warns `[RI-2014]` in development and returns a snapshot with no theme, rather than throwing. |
| `SNAPSHOT_FORMAT` | The `format` this version writes and reads. A serialized snapshot whose `format` differs is one `hydrateSnapshot` ignores. |

In development, `registerCustomUtility` with an empty name warns `[RI-1301]` and skips the call. An empty property list warns `[RI-1302]`, and the utility stays out of conflict resolution, which is right for a utility whose rules are all nested. With `NODE_ENV=production` neither warns, and an empty name is registered as written.

See [class-merge.md](class-merge.md) for when you need a snapshot and how to send one to a client.

## `safelist`

```ts
import { safelist } from "rainbowindex";

const condition = false;
const classes = safelist("bg-brand-500", condition && "hidden"); // "bg-brand-500"
```

At runtime, `safelist` joins its string arguments with spaces and filters falsy values. It registers nothing. At build time, the scanner extracts its literal string arguments as classes that compile even when no markup uses them, so the file holding the call has to be one the scanner reads.

Static strings are extracted, and a template literal contributes its static text. The `${...}` parts are skipped, and a value passed through a variable isn't read at that call. See [source-scanning.md](source-scanning.md).

## Browser entry

Browser bundles get a client-safe entry: `ri`, `createRi`, `safelist`, the context functions, the snapshot functions and the types. `compileProject`, `createCompiler`, `inlineDirectiveImports`, `createNodeImportResolver` and the PostCSS plugin are absent. The default export throws `[RI-2003]`.

It has its own types, so TypeScript under the `browser` condition, `"customConditions": ["browser"]`, is told what the browser build exports and not what the Node.js one does: an `import { compileProject } from "rainbowindex"` in client code is a type error rather than an `undefined` at runtime. Every named export of the browser entry is on the Node.js entry too, where the default export is the PostCSS plugin.

## Exports

| Export | What it is |
| --- | --- |
| `default` | The PostCSS plugin. See [postcss-plugin.md](postcss-plugin.md). |
| `ri`, `createRi` | The class merger. See [class-merge.md](class-merge.md). |
| `compileProject` | An in-memory compile. Sources are strings, not files. |
| `createCompiler` | An isolated compiler instance for concurrent use. |
| `inlineDirectiveImports` | The `@import` step, over a resolver you pass. |
| `createNodeImportResolver` | The filesystem resolver for that step. |
| `createCompilationContext` | A fresh mutable merge context. |
| `registerCustomUtility` | Adds a custom class to conflict resolution. |
| `registerCustomTextSizes` | Classifies `text-{name}` as a size, not a color. |
| `registerCustomFontFamilies` | Classifies `font-{name}` as a family, not a weight. |
| `registerColorNames` | Classifies a bare color name as a color. |
| `finalizeCompilationContext` | Copies a context into a snapshot and publishes it to `ri()`. |
| `publishSnapshot`, `serializeSnapshot`, `hydrateSnapshot`, `SNAPSHOT_FORMAT` | Publish a snapshot, and send one across JSON. |
| `safelist` | Marks classes that compile even when no markup uses them. |

Exported types: `RainbowIndexOptions`, `ColorDefinition`, `FluidConfig`, `TextSize`, `CompilationContext`, `CompilationSnapshot`, `SerializedSnapshot`, `CompileProjectOptions`, `CompileProjectResult`, `CompileOptions`, `CompilationResult`, `CompiledRule`, `Diagnostic`, `Report`, `ImportResolver`, `ImportResolution`, `ImportMiss`, `AliasMatch`, `InlineImportsOptions`, `InlineImportsResult`, `UnreadImport` (the record `unreadImports` holds).

## Diagnostic codes on this page

| Code | Throws or warns | Meaning |
| --- | --- | --- |
| `RI-1002` | Warns | An arbitrary value nothing resolves, in a class written by hand. |
| `RI-1036` | Warns | A directive is nested inside a standard at-rule, as a conditioned `@import` puts it. It applies globally. |
| `RI-1041` | Warns | An `@import` couldn't be read: nothing there, over 5 MB or not readable. |
| `RI-1042` | Warns | A circular `@import`. |
| `RI-1043` | Warns | An `@import` chain nests more than 8 deep. |
| `RI-1044` | Warns | The inlined `@import` files exceed 5 MB. |
| `RI-1301` | Warns, in development | `registerCustomUtility` got an empty name. |
| `RI-1302` | Warns, in development | `registerCustomUtility` got no properties. |
| `RI-2003` | Throws | The default export was called in a browser bundle. |
| `RI-2007` | Throws | `compile()` got a non-object theme. |
| `RI-2008` | Throws | `compile()` got a non-iterable class list. |
| `RI-2014` | Warns, in development | `hydrateSnapshot` got a snapshot in a format this version doesn't read. |

The full table is in [diagnostics.md](diagnostics.md).
