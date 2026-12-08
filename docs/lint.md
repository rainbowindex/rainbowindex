# Lint rules

Turn on 3 rules in ESLint or Oxlint to catch a class that compiles to nothing, a class a later one overrides and an import `ri()` replaces. All 3 are off until you enable them, and the build doesn't need them. Two of them read your compiled theme, which is what lets them say a class is wrong rather than unusual.

```js
// eslint.config.js
import rainbowindex from "rainbowindex/eslint";

export default [
	{
		files: ["src/**/*.{js,jsx,ts,tsx}"],
		plugins: { rainbowindex },
		rules: {
			"rainbowindex/prefer-ri": "error",
			"rainbowindex/no-unknown-class": "error",
			"rainbowindex/no-conflicting-classes": "warn",
		},
	},
];
```

Under Oxlint, register the same rules from a Vite+ config. Both linters load the same rule objects, so they answer the same way.

```ts
// vite.config.ts
import { defineConfig } from "vite-plus";

export default defineConfig({
	lint: {
		jsPlugins: [{ name: "rainbowindex", specifier: "rainbowindex/oxlint" }],
		rules: {
			"rainbowindex/prefer-ri": "error",
			"rainbowindex/no-unknown-class": "error",
			"rainbowindex/no-conflicting-classes": "warn",
		},
	},
});
```

| Rule | Reports | Reads your theme | Fix it offers |
| --- | --- | --- | --- |
| `no-unknown-class` | A class in a class position that compiles to nothing and your own CSS doesn't style. | Yes | An editor suggestion, when a close name exists. |
| `no-conflicting-classes` | Two classes in one class string where the later one erases the earlier. | Yes | None. |
| `prefer-ri` | An `import` from `clsx`, `classnames` or `tailwind-merge`, subpaths included. | No | None. |

The theme-aware rules read a class position the way the compiler's scanner does, not from the syntax tree, so the linter and the build agree on what a class position is. A class position is a `class` or `className` attribute, an argument to a class helper (`clsx`, `cn`, `classnames`, `classNames`, `cx`, `ri`, `twJoin`, `twMerge`), a `cva`, `tv` or `recipe` config, a `classMap()` key or a `safelist()` call. A word in a paragraph or a bare identifier isn't a misspelled utility, and the rules leave it alone. The build's scanner collects those too, because compiling one costs nothing, so the rules read fewer candidates than the build compiles ([one candidate per class](editor-api.md#one-candidate-per-class)).

The rules run once per file, over its text. A file name the scanner doesn't recognize, such as ESLint's `<input>` or `--stdin`'s `<text>`, is read as `.tsx`.

## `no-unknown-class`

Runs each class in a class position through the same resolution the compiler performs and reports the ones that produce no CSS. When the name is within typo distance of a real one, an editor suggestion rewrites the failing fragment and leaves a variant before it alone.

```jsx
<div className="flex felx" />
//                   ^^^^ Unknown utility "felx". "felx" compiles to nothing. Use "flex".
```

**A class your own CSS styles is known.** A plain rule such as `.card { … }` in the entry, in a file the entry imports or inside a `@media` makes `card` a class that produces CSS, so the rule says nothing about it. Only a utility can be misspelled, and a name you styled yourself is a name you meant.

```css
/* src/index.css */
.card { border: 1px solid var(--color-line); }
```

```jsx
<div className="card px-4" />   {/* both fine */}
<div className="md:card" />     {/* reported: a variant can't apply to a plain class */}
```

The rule reads selector text, not values, so a `url(./icons.css)` in a declaration isn't a class named `css`. A name that exists only after a preprocessor runs isn't found this way, so list it in [`ignore`](#options). Neither is an escaped selector such as `.w-\[3px\]`, which is a utility anyway.

## `no-conflicting-classes`

Runs the merge analysis over each class string and reports the classes it drops.

```jsx
<div className="px-2 px-4" />
//              ^^^^ "px-2" is overridden by "px-4" in the same class string, so it has no effect.
```

**Within one string only.** `ri("px-2", override)` is what the function is for, so classes in separate arguments never conflict with each other. Two classes belong to the same string when the scanner read them from the same class list: one attribute value, one string literal or one run of a template literal's text. A class `ignore` leaves alone between two classes that conflict hides nothing (`px-2 legacy-x px-4`).

Both theme-aware rules print what an editor session's `classProblems` and `classConflicts` answer about the file ([checking a file's classes](editor-api.md#checking-a-files-classes)), so a host that asks the same session gets the same classes in the same words. The VS Code extension asks for conflicts in every class list too, so it underlines the same `clsx("px-2 px-4")` this rule reports.

## `prefer-ri`

`clsx` and `classnames` compose conditional classes. `tailwind-merge` resolves class conflicts against a table of Tailwind CSS utilities, so it never sees your theme. `ri()` does both jobs against your compiled theme, and the rule reports each import of the 3 packages. A `require()` or a dynamic `import()` isn't reported.

Two costs come with the switch. `ri()` doesn't take the object syntax `clsx` and `classnames` accept, so write `condition && "class"`. An object warns `RI-2015` in development and is skipped. It also needs a published theme: without one it guesses and warns `RI-2004`. With Vite, the plugin publishes it. The rule takes no options, reads no theme and offers no fix.

## Options

`no-unknown-class` and `no-conflicting-classes` take the same 3 options. Set them per rule.

```js
rules: {
	"rainbowindex/no-unknown-class": ["error", { css: "styles/app.css", ignore: ["legacy-*", "swiper-slide"] }],
}
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `css` | `string` | none | The CSS entry, absolute or relative to `cwd`. Set it to point the rule at an entry the search doesn't find, or to decide which file is the entry. It comes before `css` in `rainbowindex.json`, which names the entry for every command and needs no option here. |
| `cwd` | `string` | The linter's working directory | Where the search starts, and what a relative `css` resolves against. Absolute, or relative to the process's working directory. An empty string counts as unset. |
| `ignore` | `string[]` | none | Class names these rules leave alone. A name, or a pattern with `*` for any run of characters. |

`ignore` is for the names Rainbow Index doesn't answer for: a class from a framework or a component library, a legacy stylesheet the entry doesn't import, a name a preprocessor builds. Patterns match whole, so `legacy-*` covers `legacy-grid` and not `is-legacy-grid`.

An ignored name is also a name `no-conflicting-classes` doesn't reason about, so `ignore` means one thing in both rules. `no-unknown-class` matches it against the class as written and against the fragment it would have reported, which is what makes `card` cover `hover:card`.

An option the table doesn't admit stops the rule: an unknown key, an `ignore` that isn't an array of strings, a `css` or `cwd` that isn't a string, a `cwd` that holds a null byte. ESLint's schema check rejects most of these before the rule runs. Oxlint has no schema check, and no schema sees a null byte, so there the rule throws `[RI-0002]`, naming the key. The bundler plugins and the PostCSS plugin refuse an option they can't use with the same code.

## Finding your theme

The theme-aware rules look for the project's CSS entry in this order, the way `build` does:

1. The `css` option.
2. `css` in `rainbowindex.json`.
3. The candidate paths: `src/index.css`, `src/app.css`, `app/globals.css`, `resources/css/app.css` and the rest of the [list](cli.md#css-input-auto-detection), read in order with their `@import`s inlined.
4. A walk of the project, so an entry in `lib/styles/` or deeper in a monorepo gives them its theme.

An `@import` written as an alias, such as `@/styles/tokens.css` or `$lib/…`, is read through the aliases the project declares in `rainbowindex.json` and in tsconfig `paths`, as `build` reads it ([aliases](cli.md#aliases)).

A candidate path isn't enough to make a file the entry. The rules read all of them, then choose:

- A stylesheet that only applies classes reaches no theme, and the compiler doesn't treat it as an entry either, so a CSS module on a candidate path is skipped.
- A candidate another candidate `@import`s is that one's partial, and loses to it. That holds whichever of them carries `@import "rainbowindex"`, and when the entry imports it with a condition such as `@import "./css/tokens.css" layer(base);`. The tokens behind that import are still known to the rules, as they are to `build`.
- A candidate that declares nothing of its own and reaches its whole theme through a single other one is that one's consumer, and loses to it.
- When 2 candidates are both entries, the first one is used. In development, `[RI-1619]` names both.

A candidate that shows no theme of its own and whose `@import` can't be read is only a guess: the import names a missing file, or goes through an alias declared nowhere the rules read (`@/fonts.css` known only to `vite.config`). The rules walk the project and keep the guess only when the walk finds no stylesheet that declares a theme. The classes that file would have held are then unknown to the rules, as they are to `build`. When the walk finds one, that's the entry. Unless it `@import`s the candidate, `[RI-1620]` names the candidate, the import it couldn't read and the entry, and for an alias where to declare it.

A named entry, from `css` in `rainbowindex.json` or the `css` option, is used whatever else the project holds. In development the rules still read the stylesheets they would have compared it with, and `[RI-1619]` names one that's an entry too and holds a theme the named one doesn't reach.

A rule can't print `[RI-1619]` or `[RI-1620]`. `build` prints them, and the editor shows them.

## When the rules say nothing

A repository with no Rainbow Index entry lints clean, because a rule with no theme has nothing to say and failing would be worse. The cost is that a wrong `css` option looks like a clean run too.

- A `rainbowindex.json` that can't be used, or whose `css` names no file, stops every command (`[RI-1613]`, `[RI-1605]`). A rule can't stop anything, so it has no theme.
- A `css` option that names no file does the same.
- `prefer-ri` keeps working in both cases, since it reads no theme.

To find out why the rules went quiet, run `rainbowindex build`. It finds the entry the same way, and says why when it can't use one.

## Long-running linters

One session is kept per project, so the lookup is read once per project rather than once per linted file. It's read again when one of these changes its mtime:

- The entry and every file it imports.
- Every file an alias among those imports was read from: `rainbowindex.json`, the tsconfig and what it extends, and each nearer place a tsconfig or jsconfig was looked for and isn't.
- Every candidate path, there or not.

So a watching linter follows a token change, an alias pointed at another file and an edit that moves the entry without a restart, and an entry written on a candidate path is found at once.

The walk is kept on the files it read, not on the folders it listed. A new entry written off the candidate paths while an editor's ESLint server runs is found when one of those files changes, or on restart. A walk that found no entry rests on no such file, so there it takes a restart.

## The theme without the rules

`rainbowindex/eslint` exports the plugin and its rules, nothing else. A host that wants the theme and not the rules reads it through [`rainbowindex/editor`](editor-api.md): `lookUpEntry` finds the entry the rules use, and `createEditorSession` answers for it.
