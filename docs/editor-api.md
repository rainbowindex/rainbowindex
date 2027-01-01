# Editor API

`rainbowindex/editor` lets you build an editor integration or a sandbox on the compiler: validation, hover docs, completions, merge analysis, swatches, source spans and a stylesheet render. Strings go in and structures come out, with no `node:` imports in the module graph, so it runs in browser hosts such as `vscode.dev`. The cost is that your integration, the host on this page, reads the files, and [Rainbow Index for VS Code](editor.md) is a working example of one.

```ts
import { createEditorSession } from "rainbowindex/editor";

const session = createEditorSession({ css: "@color { brand: 0.18 330; }" });

session.inspector.validate("bg-brand-500"); // { ok: true }
session.inspector.validate("felx"); // { ok: false, reason: "unknown-utility", offender: "felx", suggestion: "flex" }
session.render(["bg-brand-500"]).css; // the stylesheet a build would emit
```

## The session

One session wraps one workspace theme. Hold one per workspace, call `setCss()` when the entry's text changes, `invalidate()` when a file it imports changes and everything else per keystroke.

A sandbox with one CSS string needs nothing more. For a project on disk, [find the entry](#finding-the-entry) and [read its imports](#reading-imported-files) first.

`createEditorSession(options?)` takes:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `css` | `string` | `""` | The entry's text. With none, the session reads the built-in defaults. |
| `cssPath` | `string` | none | The entry's path, which a relative specifier resolves against. It's fixed for the life of a session, so a moved entry needs a new one. |
| `resolveImport` | `ImportResolver` | none | Turns an `@import` specifier into text. Without one, imports pass through and their directives stay unread. See [Reading imported files](#reading-imported-files). |
| `diagnostics` | `readonly Diagnostic[]` | none | Diagnostics about the entry that no line of its text produces, listed first. See [Diagnostics](#diagnostics). |

An `EditorSession` has:

| Member | Returns | What it does |
| --- | --- | --- |
| `css` | `string` | The CSS input the session is analyzing. |
| `setCss(css, options?)` | `void` | Swaps the CSS input, and every theme-derived value invalidates with it. Identical text is a no-op, unless `{ reread: true }` asks for the entry to be read again, as `invalidate()` does, in the same call. Feature-detect `reread` with `css-reread`. |
| `invalidate()` | `void` | Forgets what `setCss()` forgets and reads the entry again, text unchanged. Call it when an imported file changes. |
| `theme` | `ResolvedTheme` | The theme the analysis read. |
| `diagnostics` | `readonly Diagnostic[]` | Positioned problems in the CSS input, after the ones you handed over. |
| `importedFiles` | `readonly string[]` | The files `@import` pulled in, in first-visit order. Empty with no resolver. Watch these too. |
| `inspector` | `ClassInspector` | `validate(className)`, `explain(className)`, `variants()` and `theme`. See [Validation and explanation](#validation-and-explanation). |
| `enumerate()` | `ClassEnumeration` | The completion universe and its templates. See [Enumeration](#enumeration). |
| `tokens()` | `ThemeTokens` | The theme's token inventory. See [Swatches and tokens](#swatches-and-tokens). |
| `swatch(name, stop?)` | `ColorSwatch \| null` | Light and dark values of a color. See [Swatches and tokens](#swatches-and-tokens). |
| `snapshot()` | `CompilationSnapshot` | The merge snapshot for `createRi()`. |
| `analyzeMerge(classes)` | `MergeAnalysis` | Which classes `ri()` drops, and who overrode them. See [Merge analysis](#merge-analysis). |
| `render(classNames, options?)` | `RenderedStylesheet` | The stylesheet a build would emit. See [Rendering a stylesheet](#rendering-a-stylesheet). |
| `classProblems(content, path?, options?)` | `ClassProblem[]` | The unknown classes of a source file, worded and fixed as the lint rule reports them. See [Checking a file's classes](#checking-a-files-classes). |
| `classConflicts(content, path?, options?)` | `ClassConflict[]` | The classes a later class of the same list overrides. See [Checking a file's classes](#checking-a-files-classes). |
| `sortClasses(classNames)` | `string[]` | A new array in the order the CSS uses. See [Sorting a class list](#sorting-a-class-list). |
| `compareClasses(a, b)` | `number` | That order as a comparator. See [Sorting a class list](#sorting-a-class-list). |
| `extractCandidates(content, path?)` | `ClassCandidate[]` | Class candidates with exact source spans. See [Source spans](#source-spans). |

Theme-derived values cache together and invalidate together. What's derived from the theme, such as `enumerate()`, `tokens()` and `snapshot()`, is shared by every session reading the same theme object, so treat it as read-only.

### Diagnostics

A `Diagnostic` is plain data:

| Field | Type | What it holds |
| --- | --- | --- |
| `code` | `RiCode` | One of the codes in the [diagnostics table](diagnostics.md). |
| `severity` | `"error" \| "warning"` | `RI-0xxx` and `RI-2xxx` are errors. Other codes are warnings. |
| `message` | `string` | `[RI-NNNN] sentence`, or `[RI-NNNN] file: sentence` with a `file`. |
| `span` | `[start, end] \| null` | Where in the entry, or `null` for a problem no span of the entry holds. What an extractor's `report` hears is about the source it read, and a span there is in `content`. |
| `url` | `string` | The code's page. |
| `entry` | `string`, optional | The directive-body entry it's about, where the compiler knows it. |
| `file` | `string`, optional | The file it's about, where the compiler read one besides the CSS input. |

A diagnostic about the entry that no line of its text produces, such as the candidate the lookup passed over or why the entry the project names can't be used, goes in `createEditorSession({ css, diagnostics })` and is listed first. A stopped lookup's `problem` is one already.

For a problem that arrives only as text, such as a PostCSS warning, `warningCode(message)` reads the code out of the message and `diagnosticUrl(code)` gives its page. The severity follows from the code, as above.

`session.diagnostics` is one list per analysis, so a host comparing it by identity sees a new one only when the theme was read again.

## Guarantees

Tests hold these:

- `inspector.validate(cls).ok` is `false` exactly when the compiler can't resolve `cls`, and then it emits nothing. It's `true` when the compiler emits a rule, and for 2 kinds of valid class with no rule: a marker such as `group` and a defined class that declares nothing, such as a custom utility an `@apply` cycle emptied.
- Each enumerated class was probed through the real resolver, and `validate()` accepts it.
- `session.analyzeMerge(classes).output` is identical to `createRi(session.snapshot())` over the same class list.
- Swatches hold the same values as the emitted CSS variables.

## Detect what a copy supports

```ts
import { editorCapabilities, version } from "rainbowindex/editor";

if (editorCapabilities.includes("class-problems")) {
	// session.classProblems is there
}
```

Feature-detect with `editorCapabilities`, not with `version`, which is the package version and `0.0.0-dev` when run from source. Integrations load whatever copy the workspace installed, and `0.7.0` has named 2 different editor surfaces.

Each entry says one thing a copy has. `EditorCapability` is their union, so a misspelled name is a type error rather than a check that never passes. [Capabilities](#capabilities) lists them. Most are a feature, and 2 kinds aren't, which that table says in its last 2 columns:

- **Before it:** for an entry that marks a changed shape, what a copy without it had instead, the shape a host's fallback reads.
- **Superseded by:** for an entry a later one supersedes, that later entry.

Retire a fallback once the copy it falls back to has the capability. A superseded entry stays in the list, and each export it names keeps working. The shape-change and superseded entries stay through 1.x: an entry leaves only in a major, with what it names ([stability](stability.md#the-editor-api)).

A host works through the session, and detects what the installed copy's session can do through the same list. What the session wraps (the inspector, the enumeration, the merge analysis, the class checks, the renderer and the sort) isn't exported on its own. [Exports beside the session](#exports-beside-the-session) lists what is.

## Validation and explanation

```ts
const { inspector } = session;

inspector.validate("bg-brand-500"); // { ok: true }
inspector.validate("hover:felx!");
// { ok: false, reason: "unknown-utility", offender: "felx", suggestion: "flex" }

inspector.explain("px-4");
// {
//   parsed: { utility: "px", value: "4", variants: [], ... },
//   declarations: [{ property: "padding-inline", value: "calc(4 * var(--spacing))" }],
//   selector: ".px-4",
//   css: ".px-4 {\n  padding-inline: calc(4 * var(--spacing));\n}",
// }
```

`validate(className)` returns `{ ok: true }` or `{ ok: false, reason, offender, suggestion? }`:

- `reason` is `unknown-utility`, `unknown-variant` or `invalid-arbitrary`. A class whose utility and variant are both unknown is reported for its utility.
- `offender` is the failing fragment, which an editor underlines: the variant for `unknown-variant`, the class past its variants otherwise.
- `suggestion` appears only when a known name is within typo distance: 1 edit for a name under 6 characters, 2 for a longer one. Swapping 2 neighboring characters is 1 edit, so `felx` suggests `flex`. `invalid-arbitrary` has none.

`explain(className)` returns `{ parsed, declarations, selector, css, marker? }`:

- `parsed` is the `ParsedUtility`. See [The class as written](#the-class-as-written).
- `declarations` are the root declarations, before variant wrapping.
- `selector` is escaped and holds the variant suffixes: `.hover\:px-2:hover`.
- `css` is the complete rule text, wrapping at-rules included.
- `marker: true` marks a class such as `group`, which is valid and has no CSS of its own. `declarations` is empty, `css` is `""` and `selector` is the anchor a `group-*` or `peer-*` variant matches.

`explain()` returns `null` for an invalid class, and only for one. A valid class that declares nothing, such as a custom utility an `@apply` cycle left empty, gets `declarations: []` and `css: ""`, with the `selector` its rule would have had.

`variants()` returns every variant the theme resolves, each `{ name, kind, wraps }`. `kind` is `pseudo-class`, `pseudo-element`, `media`, `breakpoint`, `container`, `special`, `custom` or `pattern`. For a `pattern`, `name` is the family prefix and `wraps` describes the accepted form.

Where a class's rule goes in the stylesheet is a comparison, not a field: call [`session.compareClasses`](#sorting-a-class-list) or `session.sortClasses`.

The inspector keeps no cache of its own. An answer is read off the engine's per-theme class memo, the one the compile loop fills, so 2 `explain()` calls for one class are equal rather than the same object, and a suggestion for an unknown class is computed per call.

## Enumeration

```ts
const { classes, templates } = session.enumerate();
```

`classes` holds every finite, concrete class for the theme, sorted by name, each `{ name, kind, root }`. The default theme yields 5,900 classes. The count grows with the theme.

`templates` holds the 216 families with infinite values, such as the spacing scale, each `{ root, kind, example }`. Offer those as snippets, for example `p-4`. A functional custom utility adds one.

## Merge analysis

```ts
session.analyzeMerge(["px-2", "py-1", "p-4"]);
// { output: "p-4", kept: [2], dropped: [
//   { index: 0, className: "px-2", overriddenBy: [2] },
//   { index: 1, className: "py-1", overriddenBy: [2] } ] }
```

The input is one class per element, with no whitespace split and no falsy filter. `overriddenBy` holds the ascending indices of the surviving classes that together claim every property the dropped class sets.

`session.analyzeMerge` binds the session's theme, so its answer doesn't depend on module state. It isn't cached, so a host that asks per keystroke keeps its own memo.

## Swatches and tokens

```ts
session.swatch("brand", 500);
// { light: { css: "oklch(0.663 0.209 329.365)", hex: "#d558d0" },
//   dark: { css: "oklch(0.663 0.209 329.365)", hex: "#d558d0" } }
```

- `stop` defaults to 500.
- The result is `null` for an unknown name, a keyword color such as `transparent`, a chain that comes back to a name it already passed and a reference to a stop no ramp has. `paper`, `ink`, `white` and `black` answer with their fixed values when the theme doesn't define the name.
- A chain is followed to the color at the end of it, through aliases and through a `var(--color-…)` reference, the same resolution the contrast check measures through. `@color { paper: grey-450 }` swatches as stop 450 of `grey`, and a reference that names a stop overrides the `stop` argument.
- `dark` is `null` when dark mode is off, for a ramp declared `dark: fixed` and for a color with one value such as `white` or `#ff0000`.
- `hex` is `null` when the value is one the compiler can't convert, such as `color-mix(in srgb, red, blue)`.

`session.tokens()` lists the theme's inventory:

| Field | What it holds |
| --- | --- |
| `colors` | `{ name, kind }[]`, where `kind` is the color's definition type. Pair it with `swatch`. |
| `colorStops` | The canonical stops: `50` to `950`, every 50. |
| `spacingBase` | The spacing base, such as `0.25rem`. |
| `textSizes` | `{ name, fontSize, lineHeight }[]`. |
| `breakpoints`, `shadows`, `blur`, `z`, `leading`, `tracking`, `opacity`, `duration`, `easing` | One record per scale, name to value. |
| `weights` | Name to number. |
| `radii` | Named radii, such as `roof` for the class `rounded-roof`. Unnamed radii are spacing multiples and carry no token. |
| `fluidRanges` | Named ranges, each `{ min?, max? }`. Each one makes the scope class `fluid-<name>`. |
| `fonts` | `{ slot, family }[]`. A system slot's `family` is `""`. |
| `animations` | Animation names. |

`THEME_SCALES` lists the named scales the way a host lists them, in the directive registry's order, so a scale the engine adds is a row without a host spelling it again. Each row is `{ directive, field, prefix, liftsBlocks }`: the directive that declares it, without its `@`, the `tokens()` record its names are in, the class family they make (`font` for `@weight`, so `font-bold`, and `""` for `@breakpoint`, whose names are variants) and whether a block in its body is lifted into a utility of that family, as `roof-*` inside `@rounded` defines `rounded-roof-*`. `@color`, `@spacing` and `@fluid` aren't among them: a palette, a base and ranges aren't one record of names. `BARE_SCALE_KEY` is `"DEFAULT"`, the key a scale gives its bare class, which `rounded`, `shadow` and `blur` read. Feature-detect both with `theme-scales`.

## Rendering a stylesheet

`session.render(classNames, options?)` runs the production compile and assembly, the same sequence the PostCSS plugin and the CLI run, bound to the session's theme. A playground or a `vscode.dev` host can render without a server: a test bundles the entry with `platform: "browser"`, fails on the first builtin in the graph and renders through the bundle's own session.

```ts
const session = createEditorSession({ css: "@color { brand: 0.18 330; }" });
const { css, sections, diagnostics } = session.render(["flex", "bg-brand-500"]);
```

Options:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `userCSS` | `string` | the session's entry, with directives stripped and `@import`s inlined | Your own CSS. `var(--color-brand-500)` written by hand counts as demand, so the token survives pruning, and `--spacing(4)`-style CSS functions are compiled. Pass `""` for the generated output alone. |
| `authoredClassNames` | `ReadonlySet<string>` | every class counts as authored | The classes a person typed, which narrows the diagnostics that only make sense for one (`RI-1002`), as the build does for scanned files. |
| `processCssFunctions` | `boolean` | `true` | `false` leaves the CSS functions in `userCSS` as written, as `compileProject`'s option of the same name does. |

Result:

| Field | What it holds |
| --- | --- |
| `css` | `sections` plus `userCSS`, joined the way a build emits it: the statements `userCSS` opens with, such as an `@import`, go above the sections. |
| `sections` | The generated output, in canonical order. |
| `userCSS` | `userCSS` after its CSS functions were compiled, or `""`. |
| `diagnostics` | One list: the diagnostics of the CSS functions in `userCSS`, then assembly's, then the compile's, each said once and held to the build's budget (`RI-1013` past it). A caller with a sink of its own reports them through it and the order survives. |

A `ri-disable` in the entry silences `render()`'s `diagnostics`, as it does `compileProject`'s, and `RI-0xxx` and `RI-2xxx` stay, as they do there. No result of this entry carries a `warnings` list beside its diagnostics, so print a diagnostic's `message` where you want text. Feature-detect that with the `diagnostics-only` capability.

Two steps of a real build are missing, both deliberately:

| Missing | Why | What you see |
| --- | --- | --- |
| Font resolution | Narrowing a Google family's weights is a network call, and this entry does no IO | The slot still emits its `@import` and its `--font-*` variable. Only weights the provider would have trimmed remain. |
| `@apply` expansion | The rewrite edits your own rules and belongs to PostCSS, and pulling it in would double the entry's weight | An `@apply` in `userCSS` passes through verbatim. |

Everything else, such as token pruning, `@property` registration, preflight, `[data-theme]` overrides and rule ordering, is the production path. For input that touches neither exception, a test holds `css` byte for byte to `compileProject`'s.

Feature-detect with the `stylesheet-rendering` capability.

## Checking a file's classes

The 2 questions a host asks of a source file are whether a class means anything in this project and whether a class here undoes another. The session answers both:

```ts
const source = '<div className="felx px-2 px-4" />';

session.classProblems(source, "src/view.tsx", { ignore: ["legacy-*"] });
// [{ candidate, reason: "unknown-utility", offender: "felx", suggestion: "flex",
//    message: 'Unknown utility "felx". … Use "flex".',
//    fix: { span: [16, 20], text: "flex" } }]

session.classConflicts(source, "src/view.tsx", { ignore: ["legacy-*"], helpers: ["ri", "cn"] });
// [{ candidate, overriddenBy: [candidate],
//    message: '"px-2" is overridden by "px-4" in the same class string, so it has no effect.' }]
```

These are what `rainbowindex/no-unknown-class` and `rainbowindex/no-conflicting-classes` print, word for word. The rules ask a session of the project they read and report its answers, so a host asking the same session reports the same classes in the same words.

`classProblems` returns:

| Field | What it holds |
| --- | --- |
| `candidate` | Where the class is, as a `ClassCandidate`. |
| `reason`, `offender`, `suggestion` | `inspector.validate`'s, for a host that words or codes the problem itself. |
| `message` | The sentence. |
| `fix` | The rename the suggestion is, `{ span, text }`: the offender rewritten in place, so a variant before it stays. `null` with no suggestion, or when the offender isn't in the candidate's span exactly once: `felx:felx` gets no fix that could land on the wrong half, and neither does `hovr:{flex}`, whose variant sits outside the member's span. |

`classConflicts` returns:

| Field | What it holds |
| --- | --- |
| `candidate` | The class with no effect. |
| `overriddenBy` | The classes after it in its list that together override it, in list order. |
| `message` | The sentence. |

Options:

| Option | Type | Default | Applies to | What it does |
| --- | --- | --- | --- | --- |
| `ignore` | `readonly string[]` | none | both | Leaves names alone: a name, or a pattern with `*` for any run of characters, matched whole, against the class as written and against the fragment a problem would report. So `card` covers `hover:card`. An ignored class is no part of a conflict either. |
| `helpers` | `readonly string[]` | every list an author wrote | `classConflicts` | Narrows where conflicts are looked for: only the lists of those helpers' calls, beside every class attribute. Pass the names when your concern is what a merging helper drops. A `safelist()` list is left alone then too. |

What counts:

- **The candidates are `authoredCandidates`':** one per place, in an author's class position. The extension of `path` picks the extractor, as it does for `extractClassCandidates`. Both calls on one text extract it once.
- **A class the project's own CSS styles is known.** A plain rule in the session's entry or in a file it imports, such as `.card { … }`, under a `@media` too, makes `card` a class that produces CSS, so `classProblems` leaves it alone. `md:card` is still reported: a variant can't apply to a plain class. The names are read from the files the session read, as it read them.
- **A conflict is within one class list:** one attribute value, one string literal or one run of a template literal's text, the list the scanner read each candidate from (`ClassCandidate.list`). `ri("px-2", override)` is what `ri()` is for, so classes of separate arguments don't conflict. A variant group or an ignored class between 2 that conflict hides nothing.

Feature-detect with `class-problems` and `class-conflicts`.

## Sorting a class list

```ts
session.sortClasses(["pt-8", "my-component", "p-4", "hover:underline"]);
// ["my-component", "p-4", "pt-8", "hover:underline"]

session.compareClasses("pt-8", "p-4"); // > 0: the rule for p-4 emits first
["pt-8", "p-4"].sort(session.compareClasses); // ["p-4", "pt-8"], the order sortClasses gives
```

**Don't sort a list that reaches `ri()`.** `ri()` is right-most-wins over its arguments, so reordering changes which class survives. Sorting is for a static class attribute, where the attribute's order carries no meaning and the CSS decides.

The order is the one the generated stylesheet writes its rules in: the cascade order (a stack's variants, heaviest first, then the lowest property group, then the rule that sets more property groups and more declarations), then the same code point tie-break on the escaped selector that `compile()` applies. So a sorted attribute reads the way the cascade resolves, including which of 2 conflicting classes wins.

- Classes the compiler emits no rule for come first, in the order they were written. A CSS module name, a component class or a typo has no position in the cascade, and inventing one would lose the only ordering it has. A marker such as `group` follows them, ahead of each class with a rule.
- Duplicates are kept. A formatter that silently drops a class is worse than one that leaves it where it was.
- Equal keys keep their input order, so sorting twice changes nothing.
- A brace group (`hover:{underline font-bold}`) isn't a class, and one class is all a sort can move. Split on its spaces, it sorts as 2 unknown strings. Run `expandVariantGroups` first and sort what it produces.

`compareClasses(a, b)` is that order as a comparator, and its only published form: negative when `a`'s rule emits first, positive when `b`'s does, `0` when nothing orders them. It's bound to the session, so `Array#sort` takes it as it is. No key stands behind it that a host could store (`explain()` reports none), so the order is free to grow with the variants.

`sortClasses` reads the engine's per-theme class memo, which keeps it cheap enough for a per-keystroke editor command.

Feature-detect with the `class-sorting` capability, and `compareClasses` with `class-comparison`.

## Source spans

```ts
session.extractCandidates('<div class="flex px-2">', "a.html");
// [{ value: "class", origin: "plain", start: 5, end: 10 },
//  { value: "flex", origin: "attribute", start: 12, end: 16, list: { start: 12, end: 21 } },
//  { value: "px-2", origin: "attribute", start: 17, end: 21, list: { start: 12, end: 21 } }]
```

The scanner over-collects by design: `"class"` itself becomes a candidate, and that costs a build nothing. For the classes a person wrote, use [`authoredCandidates`](#one-candidate-per-class), or filter with `inspector.validate()`.

The `path` selects the extractor by extension. Without a path, the whole-file scan runs, plus the `safelist(...)` collector, which runs for any input. `session.extractCandidates` takes no `Report`, so use `extractClassCandidates(input, report)`, where `report` is `{ report(diagnostic) }`, to hear what the reading finds.

| Field | What it holds |
| --- | --- |
| `value` | The class. For a member of an `@apply` group, the expanded class. |
| `start`, `end` | The `[start, end)` span of what's written. For a member of an `@apply` group, the member alone. |
| `origin` | Where it was found. See [Candidate origins](#candidate-origins). |
| `helperName` | The call's name, when `origin` is `helper` or `safelist`. |
| `callId` | Groups the candidates of one helper call, present for `helper` and `safelist` alone. A class helper nested in another's arguments belongs to the outer call, and one inside a `cva()` or `tv()` config gets its own id. |
| `groupPrefix` | For a member of an `@apply` group ([`@apply` statements](#apply-statements)), the `{ start, end }` span of the prefix. For a member of a nested group, it's the whole chain as written, `sm:(hover:(`. |
| `groups` | For a member of an `@apply` group, every group it stands in. See below. |
| `list` | The class list it was read from. See below. |

`list` is one attribute value, one string literal or one run of a template literal's text, as `{ start, end }` without the whitespace at its edges. Candidates of one list carry equal spans and 2 lists don't, so `list` groups a list's classes and `source.slice(list.start, list.end)` is the list as written. A candidate only the whole-file scan found has none. Feature-detect with `candidate-lists`.

`groups` holds each group outermost first, as `{ start, open, close }`: where its variant prefix starts and the delimiters that open and close its body. For `p-2` in `sm:(hover:(p-2))` it holds 2, and the innermost is the last. `source.slice(open + 1, close)` is a group's body, and `source.slice(start, close + 1)` is the group whole, which a removal takes when the member is the last thing in it. Feature-detect with `candidate-groups`.

A `!` right after a group's `close` marks the group important, and it's the group's, not its last member's:

- Each class in the group carries it in its `value`: `hover:(p-4 p-2)!` gives `hover:p-4!` and `hover:p-2!`, a nested group's members included, and a member already marked keeps its one `!`.
- No member's span holds it. Each span is the member as written, so `groupPrefix` and the member don't add up to the `value` there, as they don't for a nested group.
- The group whole is then `source.slice(start, close + 2)`, and a removal that takes the group takes its `!` with it.
- A leading `!` marks nothing.
- In `@apply`, the `!` of a removed brace group is inert with the group.

Feature-detect with `important-groups`: a copy before it marked the last member alone and gave its candidate the whole group's span.

A class list has no groups. `hover:{px-2 py-1}` there gives no candidate, for its prefix or for any word in it, and `report` hears `[RI-1413]`, whose `span` is the group as written, its prefix and any `!` included. A group written twice in a file is one diagnostic, at the place read first. Feature-detect with `class-lists-without-groups`: a copy before it read the group as one, and gave each member a candidate.

## One candidate per class

`extractCandidates` and the standalone `extractClassCandidates` run more than one collector over the same file: the passes that know a class list when they see one (a class attribute, a helper call, `safelist(...)`) and a whole-file scan that knows nothing. One place can therefore arrive twice, cut differently by each:

```ts
extractClassCandidates({ content: 'const code = "ri(`text-[${size}]`)";', path: "a.tsx" });
// ri               the whole-file scan, origin "plain"
// text-            the helper pass: the text before ${, origin "helper"
// text-[${size}]   the whole-file scan: the whole word, origin "plain"
```

A helper call written inside a string is read by both passes, and each cuts it at a different place.

That over-collection is free for a build, where an invented class compiles to no rule, and wrong for anything that maps a candidate back to a place in the source. An editor that underlined both would report one place twice.

The rule that turns the stream into one candidate per place: drop each candidate whose span lies inside another's (another candidate's own span, or a `groupPrefix` the candidate carries), keep the first of 2 candidates over an identical span and keep source order. Origins are untouched by it, so filter to `attribute`, `helper` and `safelist` as well when prose and bare identifiers aren't wanted. Apply it for underlines, quick fixes and hovers. Skip it when you're feeding a compiler, which wants everything.

A variant prefix isn't a candidate of its own: `sm:hover:flex` comes back whole from markup and from JavaScript alike.

`authoredCandidates({ content, path })` is that rule and the origin filter, applied: the classes a person wrote, one candidate per place. It's what the lint rules and `session.classProblems` read, and what a host should gate an edit on, such as a rename, a removal or a fix, so it doesn't rewrite a JavaScript identifier or a word of prose. For the text above it returns nothing: the rule keeps the whole word, which no class attribute or helper put there. A helper call in code, ``ri(`text-[${size}]`)``, is read once, as `text-` from the helper pass. Feature-detect with the `authored-candidates` capability.

## Candidate origins

| Origin | Meaning | Trust it as a class? |
| --- | --- | --- |
| `attribute` | A class attribute value the attribute collector read. | Yes |
| `helper` | An argument literal of a recognized class helper. | Yes |
| `safelist` | A `safelist(...)` argument literal. | Yes |
| `expression` | A string literal in a JavaScript position that can't be a class list: an equality operand, a computed member key, an option's value in a call to a function that isn't a class helper. | No |
| `plain` | Only the whole-file scan found it. | No |

Don't test `origin !== "plain"` to mean "this is a class", because `expression` passes it. Test for the origins you trust.

An origin is earned, not inferred from position. The whole-file scan's grammar also matches bare JavaScript identifiers, so a word it alone found stays `plain` however deeply it's nested:

```tsx
ri(mode === "default" ? "fill-white" : "fill-black")
// mode      -> plain        (an identifier, not a class)
// "default" -> expression   (an operand of ===, not a class list)
// fill-white, fill-black -> helper
```

**`expression`** marks a literal that's an operand of `==` or `!=` (so also `===` and `!==`), and one used as a computed member key: `styles["card-title"]`, `` styles[`card`] ``, `row?.["x"]` and whatever stands between the brackets, a ternary's strings included, in a helper call, a `cva()` config or a `className` expression alike. It also marks an option's value in a call to a function that isn't a class helper: `quiet` in `button({ tone: "quiet", class: "p-2" })` names a variant, and only `class` holds classes. That holds wherever the call is written: `className={…}`, a Svelte `class={…}` or quoted `class="{…}"`, or a `safelist(…)` argument. Assignment isn't matched, because `const base = "px-2"` is an ordinary class list, and neither is an array, because `cn(["p-2", on && "flex"])` holds 2. The value is still extracted, since dropping it would change the generated CSS, so don't report it as a bad class.

**Svelte** writes code inside a quoted value, and the braces are read as the expression they are. In `class="p-2 {mode === 'a' ? 'flex' : ''} btn-{variant}"`, `p-2` and `flex` are `attribute`, `'a'` is `expression`, and `mode` and `variant` stay `plain`. So does `btn-`: a word an expression runs into is a class only the running code completes. Inside the braces only the string literals are classes, so an object's keys there aren't, and `hover:{extra}` gets no candidate and no warning. In other dialects a `{` in a quoted value isn't code, so `hover:{px-2 py-1}` in HTML is a brace group: no candidate, and `[RI-1413]`.

**A backtick value** earns its origin like a quoted one: in a `cva()` config, ``base: `hover:underline px-2` `` reports `helper`, as `base: "hover:underline px-2"` does. Prose doesn't. A `class:`, `className:` or `class=` key inside a Markdown code span (`` | `class:` | directive names | ``) or on a comment or bullet line is documentation, so the backtick after it is a span delimiter rather than a value, and the words that follow stay `plain`. A quoted value in the same position is still read: `` `className="px-2"` `` in a table is a class list wherever it's written.

Feature-detect these rules with the `candidate-origin-provenance` capability. Without it the installed copy assigns origins by containment alone, and bare identifiers report `helper`.

## The class as written

`parseUtility(cls)` cuts a class where the compiler cuts it, and returns `raw`, `variants`, `variantPrefix`, `base`, `utility`, `value`, `name`, `arbitrary`, `important`, `physical`, `negative`, `arbitraryProperty` and `parts`. Two of those fields are the class as written rather than as normalized:

- `variantPrefix` is the text up to and including the last variant's `:`: `"sm:hover:"`, or `""` with none. A colon inside an arbitrary variant is part of the prefix, so `[&:hover]:flex` cuts after the `]:`.
- `base` is the text past it and its `!`, what the utility resolver was handed, sign included: `-mt-4` in `md:-mt-4!`.

Parse a group member's own text (`source.slice(start, end)`) for the variants written inside the group. Feature-detect with `written-parts`.

## `@apply` statements

`extractApplyStatements(css, report?)` reads a stylesheet's `@apply` and `@a` statements the way the build reads them, with where everything is:

```ts
extractApplyStatements(".btn { @apply px-4 hover:(underline font-bold); }");
// [{ start: 7, end: 46, list: [14, 46], classes: [
//    { value: "px-4", start: 14, end: 18 },
//    { value: "hover:underline", start: 26, end: 35, groupPrefix: { start: 19, end: 25 },
//      groups: [{ start: 19, open: 25, close: 45 }] },
//    { value: "hover:font-bold", start: 36, end: 45, groupPrefix: … , groups: … } ] }]
```

| Field | What it holds |
| --- | --- |
| `start` | The statement's `@`. |
| `end` | Where reading it stopped: its `;`, the `}` that closes the block it stands in, the `{` of a block after it or the end of the text. So `css[end]` says which, and a statement still being typed ends at the end. |
| `list` | Its class list as PostCSS reads the params, edges trimmed. |
| `classes` | The classes the build applies for it, in order, each with the fields of a `ClassCandidate` that say what and where. |

The reading is the build's, so it agrees with the build where a hand-written one wouldn't:

- A statement in a comment or a string is none.
- `//` is a comment where a statement could start.
- A string ends at its line.
- A comment beside a space, or after a `,`, is dropped from the list.
- A parenthesized group expands.
- The removed brace form, `hover:{…}`, applies nothing: the statement ends at the brace, as PostCSS ends it, so `hover:` is its last class, one nothing answers. `report` hears `RI-1407` to `RI-1409` from the expander.

Feature-detect with `apply-statements`.

## Class-list text

Four readers of a class list's text, for a host that edits one itself (sorting it, collapsing it into a group, writing it into `@apply`) and has to agree with the compiler about where a group or a bracket ends:

```ts
const list = "café:{p-2 m-1}! p-[3px]";
opensGroup(list, 5); // true: a variant's `:` stands right before the { or (
groupClose(list, 5); // 13, the } closing the group, or -1
bracketClose(list, 18); // 22, the ] closing the arbitrary value, or -1
classListSpans(list); // [{ start: 0, end: 15 }, { start: 16, end: 23 }]
```

Each is the class grammar's own reading, so a group a host writes is one the expander expands, and a member it moves is one the scanner reads whole:

- A group prefix's segment takes every CSS name character, so `café:{` opens a group, and `[&]:{` and `a{` don't.
- A bracket is a value whose delimiters close nothing, so the `}` of `content-['a}']` doesn't close a group, and an escape is a character.
- A member is what CSS whitespace outside every group, paren and bracket separates. A group is one member with the `!` written after it, and a delimiter that never closes holds the rest of the list.

Feature-detect with `class-list-readers`.

## CSS text

Three readers of a stylesheet's text, for a host that reads its structure itself (rules, selectors, a directive's body) and has to agree with the compiler about where a comment, a string or a block ends:

```ts
cssTrivia(css); // [{ kind: "comment" | "string", start, end, closed }]
blankTrivia(css); // the text with each comment and string as spaces
blankTrivia(css, { keepLineBreaks: true }); // each line break inside one kept
closingBrace(css, open); // the } closing the { at open, or -1
```

Each reads the stylesheet as the compiler does: a string ends at its line, `//` is a comment only where a statement could start and a backslash escapes what follows it. Offsets don't move, so a match in the blanked text is a match in the text. A kept line break is any of the ones CSS counts, a carriage return and a CRLF included. `closed` is `false` for a comment the text ends inside and for a string that runs off its line. Feature-detect with `css-text-readers`.

`declarationSites(css)` says where a stylesheet declares each name its directives define, for a host that goes to a declaration or renames one:

```ts
declarationSites("@utility card { padding: 0; }\n@rounded { roof-\\* { border-radius: 1px; } }");
// [{ kind: "utility", directive: "utility", name: "card", span: [9, 13] },
//  { kind: "utility", directive: "rounded", name: "rounded-roof", span: [41, 45] }]
```

`kind` is `"utility"` (an `@utility`, or a block a scale lifts into one), `"variant"` (a `@custom` variant) or `"token"` (a scale's or a palette's entry). `name` is the name as the theme holds it, so `roof-\*` inside `@rounded` is `rounded-roof`, and `span` covers the name as written. It's the directive parser's own reading, so a directive in a comment declares nothing, and a name declared twice is 2 sites, of which the theme keeps the later. Feature-detect with `declaration-sites`.

A token written `key: value` also carries `value`, the value's span trimmed of the whitespace and the `;` around it, and a `@color` token whose value is a light/dark pair (`a / b`, or one `light-dark(a, b)`) carries `halves`, the spans of the light and the dark colour as the directive parser reads them. A utility, a variant and a token declared by a block carry neither. Feature-detect with `declaration-values`.

## Reading imported files

The entry does no IO, so a session ignores `@import` until you hand it a resolver. With one, directives in imported files reach the theme:

```ts
const session = createEditorSession({
	css: themeCss,
	cssPath: "/app/src/index.css",
	resolveImport: (specifier, from) => {
		const path = resolveInYourHost(specifier, from);
		const doc = openDocuments.get(path);
		return doc ? { path, content: doc.text } : null;
	},
});

session.importedFiles; // ["/app/src/tokens.css"]: watch these too
```

The resolver is synchronous: the host already holds its open documents, and a promise here would make each theme read async. Serve unsaved buffers from it and the theme tracks what's being typed, in a file that hasn't been written yet. Feature-detect with the `import-inlining` capability.

It takes `(specifier, from)`, where `from` is the importing file, or `cssPath` at the entry, `undefined` with none. It returns one of these:

| It returns | Which means |
| --- | --- |
| `{ path, content, fromPackage? }` | The file. `path` is its identity, for cycles and for its own imports: one file, one string. |
| `null` or `{ reason: "missing" }` | Nothing's there. |
| `{ reason: "alias", matches }` | An alias matched and none of the files it maps to is there. `matches` comes from the alias reader below. The diagnostic names the alias, where it's declared and the path it points at, rather than saying to declare one. |
| `{ reason: "too-large", path, bytes }` | The file's there and over the 5 MB a stylesheet may be. |
| `{ reason: "unreadable", path, message }` | The file's there and couldn't be opened. |

A miss doesn't throw. The session turns it into an `RI-1041` diagnostic, which says which miss it was, merged the way the build merges it: after the analysis's own, with no span and silenced where the entry carries `/* ri-disable RI-1041 */`. Feature-detect the `ImportMiss` form with the `import-miss-value` capability. An engine without it read the miss from a third `missed` argument instead.

The resolver is handed the file a specifier names, without a query or a fragment. A path from the project's root, `@import "/src/tokens.css"`, is handed over as well, the way Vite reads one: resolve it against the project's folder. Return `null` and the import is left for the browser as the URL it then is, such as `/site.css` served from `public/`, with no diagnostic. What's left alone, the caps and the codes are in [cli.md](cli.md#import).

An alias, such as `@import "@/styles/tokens.css"`, `$lib/…` or `~/assets/…`, is read where the project declares it, and the host doesn't have to know where that is. `createPathAliases(reads)` is the reader the Node.js resolver uses too. Hand it `readFile(path)` (the text, or `undefined`) and, optionally, `stamp(path)` (an mtime, or `undefined` when nothing's there), and keep the instance. With stamps, what it read is kept until one of those files changes. Without them, what it read first is what it keeps. For a bare specifier, ask it before looking for a package:

```ts
const aliases = createPathAliases({ readFile, stamp });
const resolveImport = (specifier, from) => {
	// …a relative path, or one from the root, as above.
	const { files, packageName } = aliases.lookup(specifier, dirOf(from ?? entry), {
		root: projectFolder,
	});
	for (const file of files) {
		const content = openDocuments.get(file)?.text ?? readFromDisk(file);
		if (content !== undefined) return { path: file, content, fromPackage: false };
	}
	return lookUpPackage(packageName, from); // ~pkg arrives here as pkg
};
```

`lookup(specifier, fromDir, scope)` takes:

| Scope field | Type | What it does |
| --- | --- | --- |
| `root` | `string \| null` | Where `rainbowindex.json` is read. `null` reads none. |
| `aliases` | `Readonly<Record<string, string>>`, optional | Aliases given in code, absolute, tried first. |
| `declared` | `boolean`, optional | `false` reads neither `rainbowindex.json` nor a tsconfig, which suits a host restating how Vite reads a stylesheet, since Vite applies neither to an `@import`. Aliases given in code still apply. |

It returns:

| Field | What it holds |
| --- | --- |
| `files` | Each place an alias maps the specifier to, in the order they're tried, and the first that's there is the import: `aliases` in the project's `rainbowindex.json`, then `paths` in the nearest `tsconfig.json` or `jsconfig.json` at or above `fromDir`, followed through `extends` and, from a solution that holds no files of its own, its `references`, the way TypeScript follows them, comments included. |
| `matches` | Which alias put each file there: its `key`, the file that declares it (`declaredIn`) and the `files` it maps to. |
| `packageName` | What to look up as a package when none is there. `~pkg` is `pkg`. |
| `restsOn` | The config files the answer rests on: each one read (`rainbowindex.json`, the tsconfig and what it extends or references, and the `package.json` an `extends` of a package is read through), and each nearer place a tsconfig or jsconfig was looked for and isn't. |

- Paths come back with `/` separators. Normalize them to your own spelling before comparing them with the paths your file events carry.
- Mark a file an alias opened `fromPackage: false`: it's the project's own, though its specifier is spelled like a package's, and the session keeps its comments, a `ri-disable` among them, as it keeps any of the project's. Without the mark the session decides by the specifier and reads it as a package's.
- Keep what you built from an answer while the `restsOn` files keep their stamps, as the lint rules keep their session. Remapping an alias, or declaring one nearer, changes one of them and none of the stylesheets.

Feature-detect with the `path-aliases` capability.

`importedFiles` is what a watcher needs: without it a host has no way to know which files to watch besides the entry. When one of them changes, call `session.invalidate()`:

```ts
watch(session.importedFiles, () => {
	session.invalidate(); // drops the analysis, and the resolver runs again
});
```

`setCss()` can't do that job. The entry's own text didn't change, and `setCss()` with identical text is a no-op, so the session would keep the theme it read before the token file was edited. `invalidate()` forgets exactly what `setCss()` forgets, and the session keeps its identity. Feature-detect with the `session-invalidation` capability. A copy without it has to be replaced with a fresh session instead.

## Finding the entry

Which of a project's stylesheets is its entry is the first question the commands, the lint rules and the PostCSS plugin ask. They ask `lookUpEntry`, and you can too, with your own file access:

```ts
const lookup = lookUpEntry({
	root: projectFolder,
	files: {
		readText: (path) => openDocuments.get(path)?.text ?? readFromDisk(path), // undefined when nothing's there
		list: (root) => stylesheetsUnder(root), // each *.css under root, from your own file search
	},
	resolve: resolveImport, // the resolver a session takes
});

if (lookup.kind === "stopped") {
	lookup.problem; // the RI-1613 or RI-1605 a command stops with, as a Diagnostic: show it in place of a theme
} else {
	lookup.entry; // { kind: "read", path, sheet } or { kind: "unread", path, why }, or null with none
	lookup.passedOver; // the candidate the walk overturned: { candidate, unreadImports, entry }, otherwise null
	lookup.unreadable; // candidates that are there and couldn't be read, with why
	lookup.secondEntries; // stylesheets that are entries too, in development
	lookup.found; // what it found besides the entry: [{ about: "candidate" | "project", diagnostic }]
	findingsAbout(lookup); // those as diagnostics, as the commands say them: RI-1620, RI-1404, RI-1619
}
```

Nothing is printed, and the steps between the stages are the lookup's own, not exported, so a host can't run them in another order than a command does. Feature-detect with the `entry-lookup` capability.

The order is the commands' own:

1. The file you name: `named`.
2. `css` in the project's `rainbowindex.json`.
3. `fallback`, the file another tool's config names.
4. The stylesheets on `CSS_ENTRY_CANDIDATES` that reach a theme, and the set-level choice between them.
5. The stylesheets the walk tests, when the candidate paths don't settle the entry.

The walk goes 6 folders deep and 200 files, nearest first, in code point order of the names. It leaves out `node_modules`, `dist`, `build`, `coverage`, `public`, `out`, `static`, `vendor`, `storage`, hidden folders and CSS modules, and CSS modules don't count toward the 200.

A candidate whose one claim is an `@import` nothing could open is a guess. The walk answers over it when the walk finds a stylesheet that shows a theme, and `passedOver` names the guess, unless the walk's entry imports it. When the walk finds nothing better, the guess stands.

`rainbowindex.json` is read whichever stage decides, because its `aliases` shape what each stylesheet reaches, so an unusable file is `RI-1613` even beside `named`.

`lookUpEntry(options)` takes:

| Option | Type | What it does |
| --- | --- | --- |
| `root` | `string` | The project's folder: where `rainbowindex.json` is read, the candidate paths are and the walk starts. |
| `files` | object | Your file access. See below. |
| `resolve` | `ImportResolver` | How a stylesheet's `@import`s resolve, which is part of what it reaches. |
| `named` | `string`, optional | The entry a caller names, relative to `root` or absolute. |
| `namedBy` | `string`, optional | Who named it, for `RI-1605`. Leave it out for a flag. |
| `fallback` | `string`, optional | The file another tool's config names, taken after `css`. |

`files` holds:

| Member | Required | What it does |
| --- | --- | --- |
| `readText(path)` | yes | Returns the text, or `undefined` when nothing's there. It may say why there's no text instead, as a `SheetMiss`: `{ reason: "missing" }`, `{ reason: "too-large", bytes? }`, `{ reason: "not-a-file" }` or `{ reason: "unreadable", message }`. A throw is `unreadable` with the error's message. The last 2 mean something's there that can't be read: the lookup lists it in `unreadable` rather than taking it for missing. |
| `list(root)` | this or `listFolder` | Returns each stylesheet under `root`, each path starting with `root`, with `/` or `\` separators. A path outside it doesn't count, and paths come back as given. Leave out a file reached through a symbolic link, which the walk on disk doesn't follow. VS Code's search follows links by default. |
| `listFolder(folder)` | this or `list` | Returns one folder's `{ name, path, folder }` entries, so the walk lists only the folders it enters and stops at its budget. Leave out symbolic links, so a cycle can't loop. It's how the Node.js surfaces read the disk. |
| `readConfig(path)` | no | Reads `rainbowindex.json`, for a host that reads it differently from a stylesheet. Defaults to `readText`. A throw from either on this file is `RI-1613`. |
| `isFile(path)` | no | The test a named entry and `css` are held to. Defaults to `readText` answering. |
| `identity(path)` | no | The one spelling a file is compared by, asked only of a file that's there. Defaults to the path as given. |

The paths the model compares are the ones your resolver answers with, so both have to spell one file one way: the Node.js surfaces resolve each symlink and read the case the filesystem stores. Paths the lookup builds from `root` come back with `/` separators.

`list` is asked only when the candidate paths don't settle the entry, so a project whose entry shows a theme on a candidate path isn't searched. A guess on a candidate path does ask it, and so does a named entry in development, where the lookup reads the candidates beside it for `RI-1619`.

It returns one of 2 shapes, read whole before `lookUpEntry` returns, so nothing is read later and the answer can be kept, compared or sent to another thread as it is. Feature-detect the shape with `lookup-answer`.

`{ kind: "stopped", problem }` is where a command stops: `problem` is `RI-1613` or `RI-1605` as a `Diagnostic`. It's what to show in place of a theme, and the lint rules' session carries it as its one diagnostic.

`{ kind: "answered", … }` holds:

| Member | What it holds |
| --- | --- |
| `entry` | The project's entry, in its one spelling: `{ kind: "read", path, sheet }`, read as every compile of it is handed it, with `sheet` as `{ path, text, relation, inlined }`; or `{ kind: "unread", path, why }`, named and not read, with the `SheetMiss` that says why. `null` with no entry. |
| `passedOver` | The candidate the walk overturned, `RI-1620`'s subject, otherwise `null`. |
| `unreadable` | Candidates that are there and couldn't be read: `{ path, message }[]`, `RI-1404`'s subjects. Each one may hide the entry. |
| `secondEntries` | `RI-1619`'s subject: stylesheets that are entries too. Read in development only, where `RI-1619` is said, because beside a named entry it's the only reason to read the candidate paths and the walk. Empty in production. |
| `found` | What the lookup found besides the entry, `{ about, diagnostic }[]` in the order a surface says them, each `about: "candidate"` (`RI-1620`, said on that file) or `"project"` (said on the entry). |

`findingsAbout(lookup)` returns `found` as diagnostics: `RI-1620` for the candidate the walk passed over, `RI-1404` per candidate it couldn't read, then `RI-1619` for a second entry, in development only, which means `NODE_ENV` isn't `production`, a browser with no `process` included. The commands, the PostCSS plugin and the lint rules say these ahead of what they build from the entry. None of it is about the entry's text, so no `ri-disable` in the entry reaches it. Hand it to the session's `diagnostics` as it is. `findingsAbout(lookup, file)` keeps what's about one file, `RI-1620` on the candidate and the rest on the entry, for a host that shows diagnostics file by file.

`passedOverDiagnostic(passedOver)` words `RI-1620` the way `build`, the PostCSS plugin and the lint rules print it, the fix for an alias declared nowhere included. Feature-detect it with the `passed-over-diagnostic` capability.

### A stylesheet to rewrite

`init` and `migrate` look for a stylesheet to rewrite rather than one to compile: the file `init` writes a preset into, the Tailwind entry `migrate` translates. `lookUpAccepted` asks the same order with your own test of a stylesheet's text in place of the compiler's, and reads nothing but the text:

```ts
const found = lookUpAccepted({
	root: projectFolder,
	files, // as lookUpEntry takes them
	accepts: (css) => /@import\s+["']tailwindcss["']|@theme\b/.test(css),
});
if (found.kind === "answered") found.entry; // "/app/app/globals.css", or null
```

It takes `lookUpEntry`'s options but `resolve`, and `accepts(css)`. The file you name, `css` in `rainbowindex.json` and `fallback` are taken whatever their text says. Otherwise the first stage that accepts a stylesheet decides: the candidate paths, then the walk, and the first accepted file in that stage's order is the answer. It stops as `lookUpEntry` stops, and an answer holds `entry` as a path, `passedOver`, always `null` here, `unreadable`, `secondEntries`, the other files accepted in the stage that decided, and `found`. Feature-detect it with `accepted-lookup`.

## Stylesheets that are not the entry

A workspace has one theme and many stylesheets, and only the entry's text is a theme. `hasRIActivation(src)` says a file is Rainbow Index's; `lookUpEntry` says which file is the entry. A `Button.module.css` with an `@apply` in it is Rainbow Index's and isn't the entry, and the compiler compiles it against the entry's theme rather than as a project of its own (see [the PostCSS plugin](postcss-plugin.md#a-stylesheet-that-only-applies-classes)). A host has to draw the same line:

```ts
const { sheet } = lookup.entry; // an answered lookup's entry, read
const session = createEditorSession({ css: sheet.text, cssPath: sheet.path, resolveImport, diagnostics: findingsAbout(lookup) });

// Any stylesheet that isn't the entry: the session answers for it. Its own text
// isn't a theme, so don't hand it to setCss().
session.inspector.validate(classInApplyBody);
```

Hand a stylesheet that isn't the entry to `setCss()` and the workspace's answers come from the built-in defaults instead: the project's own roles read as unknown utilities, its scales vanish from completions and nothing says why.

Use `hasRIActivation(src)` to ask whether a stylesheet activates the compiler, rather than matching `@import` targets yourself: beside the fixed specifiers, `@import "rainbowindex/themes/<name>.css"` activates too, and that family is a shape rather than a list.

`analyzeProjectCSS` draws the line itself where it matters: a `@reference` is how a stylesheet that only applies classes names its entry, so in one of those it's silent, and in an entry, where it's inert, it reports `RI-1617`.

## Migrating a Tailwind entry

`migrateTailwindCSS(css, options?)` is the translation `rainbowindex migrate tailwind` runs, minus the part that reads and writes files. It takes the text of a Tailwind v4 CSS entry and returns the translated entry plus a report:

```ts
const { css, translated, manual, darkVariant, darkSelector } = migrateTailwindCSS(source, {
	entry: "src/app.css",
});
```

| Field | What it holds |
| --- | --- |
| `css` | The translated entry, with `@import "rainbowindex/tailwind.css"` in it so the familiar class names keep resolving. |
| `translated` | `{ directive, entries }` per block produced, for a summary. |
| `manual` | `{ kind, found, reason, action? }` for each thing with no equivalent. A `@plugin` is the usual one. Nothing is dropped silently. `kind` (`ManualStepKind`) names the step, such as `"namespace/spacing"` or `"clear/built-in/color"`, and stays the same when the wording changes, so a host can group or test steps without reading their prose. |
| `darkVariant` | `"selector"`, `"media"` or `null` if there was none. |
| `darkSelector` | The selector `dark:` now follows, when `darkVariant` is `"selector"`, otherwise `null`. |

Options:

| Option | Type | Default | What it does |
| --- | --- | --- | --- |
| `entry` | `string` | none | The entry's path from the project root, `/`-separated. Tailwind resolves an `@source` pattern from the stylesheet and Rainbow Index from the project root, so this is what lets a pattern be rebased. Without it, each `@source` is carried through as written and reported as a manual step. |
| `usesKeyframesElsewhere` | `(name) => boolean` | none | Whether anything outside this entry animates with this `@keyframes` name. `@animate` emits its keyframes only where `animate-<name>` is used, so keyframes that went into an entry are taken out of the carried-through CSS unless a rule still names them, and a rule in an imported stylesheet is one this translation can't see. Answer it and those keyframes stay where they are. Leave it out and each such removal is reported as a manual step instead, the conservative answer and the only one a translation with no filesystem can give. |

`rainbowindex migrate tailwind` answers `usesKeyframesElsewhere` from the files on disk, and passes no answer when one of the entry's imports couldn't be read, since a "no" it guessed would delete the keyframes. An engine that doesn't know the option ignores it and reports the manual steps, so there's nothing to feature-detect for it.

Nothing in its graph touches `node:`, so it runs in a browser: a playground can offer the migration rather than describe it, and a preview can't claim a translation the command wouldn't perform. Migrating twice is the same as migrating once, because the translator recognizes its own header and replaces it. Feature-detect with the `tailwind-migration` capability.

## Exports beside the session

A host works through the session. What's exported beside it is what a host asks before it has one, or of text no session holds:

| Export | What it is |
| --- | --- |
| `createEditorSession(options?)` | The session. |
| `version`, `editorCapabilities` | The handshake. |
| `analyzeProjectCSS(css)` | Directives, theme, positioned diagnostics and the `sink` later stages report to. It reads no `@import`. |
| `lookUpEntry(options)` | The entry lookup, whole, with your file access. See [Finding the entry](#finding-the-entry). Feature-detect with `entry-lookup`. |
| `passedOverDiagnostic(passedOver)` | `RI-1620` for `lookup.passedOver`. Feature-detect with `passed-over-diagnostic`. |
| `hasRIActivation(src)` | Whether this CSS activates Rainbow Index. |
| `CSS_ENTRY_CANDIDATES` | The candidate paths for an entry, in probe order. |
| `createPathAliases(reads)` | The `@import` alias reader. See [Reading imported files](#reading-imported-files). Feature-detect with `path-aliases`. |
| `CONFIG_FILE` | `rainbowindex.json`, the file a project names its entry in. `lookUpEntry` reads it itself. |
| `extractClassCandidates(input, report?)` | Spanned candidates, from `{ content, path? }`. |
| `authoredCandidates(input)` | The classes a person wrote, one candidate per place. Feature-detect with `authored-candidates`. |
| `expandVariantGroups(input, report?, path?)` | The text with its brace groups written out, for rewriting what `[RI-1413]` reports. `report` hears `RI-1407` to `RI-1409`, naming `path`. |
| `extractApplyStatements(css, report?)` | A stylesheet's `@apply` statements, with the classes each applies and their spans. Feature-detect with `apply-statements`. |
| `cssTrivia(css)`, `blankTrivia(css, options?)`, `closingBrace(css, open)` | A stylesheet's comments, strings and blocks, as the compiler reads them. Feature-detect with `css-text-readers`. |
| `declarationSites(css)` | Where a stylesheet declares each custom utility, custom variant and token, with the name's span, and a `key: value` token's value and light/dark halves. See [CSS text](#css-text). Feature-detect with `declaration-sites`. |
| `opensGroup(text, at)`, `groupClose(text, open)`, `bracketClose(text, open)`, `classListSpans(text, from?, to?)` | A class list's groups, brackets and members, as the compiler reads them. See [Class-list text](#class-list-text). Feature-detect with `class-list-readers`. |
| `THEME_SCALES`, `BARE_SCALE_KEY` | The named scales and the key of a scale's bare class. See [Swatches and tokens](#swatches-and-tokens). Feature-detect with `theme-scales`. |
| `parseUtility(raw)` | The class parser, with the class as written cut where it cuts (`variantPrefix`, `base`). Feature-detect with `written-parts`. |
| `CLASS_HELPER_NAMES`, `VARIANT_HELPER_NAMES`, `CLASS_MAP_HELPER_NAMES` | The scanned helper names: the helpers whose arguments are classes, the ones whose arguments are variant groups, and the ones whose argument is an object keyed by classes (`classMap`). Feature-detect the last with `class-map-helper-names`. |
| `sourceRegionAt(input, offset)` | What the character at `offset` of a source file stands in — `"code"`, `"tag"`, `"literal"`, `"comment"` or `"text"` — and that region's `span`, as the class scan reads the file in the dialect its path names. `null` for an offset outside the file. Feature-detect with `source-regions`. |
| `UTILITY_VALUE_SPACES` | A `Map` from a root to the value kinds that root accepts. |
| `resolveColorSwatch(theme, name, stop?)` | One swatch. |
| `cssColorToHex(css)` | The hex of a CSS color text, or `null` for one it can't read, such as a named color or a `var()`. |
| `weightIsLoaded(weight, fonts)`, `describeLoadedWeights(fonts)` | The `RI-1504` check, against `theme.fonts`: whether any loaded face carries this weight, and a string naming each loaded family and its weights. Feature-detect with `font-weight-coverage`. |
| `warningCode(message)` | The code a `[RI-NNNN] …` message carries. |
| `diagnosticUrl(code)` | The page for one code: `RI-1106` gives `https://rainbowindex.dev/d/RI-1106`. `null` in, `null` out. |
| `isSuppressible(code)` | Whether a `ri-disable` comment may name the code. `RI-0xxx` and `RI-2xxx` can't be silenced. Feature-detect with `diagnostic-suppression`. |
| `suppressionScopes(code)` | Where a `ri-disable` comment can silence the code: `["line", "file"]`; `["file"]` for a scanner (`RI-14xx`) or typography (`RI-15xx`) warning, which has no line of the stylesheet to sit above; `[]` for one no comment reaches, such as a code that throws or one the entry lookup reports. Feature-detect with `suppression-scopes`. |
| `placeKey(diagnostic)` | A diagnostic as a key, its message at the place it was found: equal for one problem read twice at one place, different for one sentence said at two. The place is the diagnostic's non-enumerable `site` where it has one, else its `span`. Feature-detect with `diagnostic-places`. |
| `migrateTailwindCSS(css, options?)` | The Tailwind v4 translation, without the filesystem. See [Migrating a Tailwind entry](#migrating-a-tailwind-entry). |
| `encodePreset(css)`, `decodePreset(input)` | A theme packed into a preset token that `init --preset` unpacks, and back. Both are async. `decodePreset` takes a bare token or a link holding one. Either rejects with `RI-1611`: past 64 KB of CSS, or for a token that can't be read or holds no directives. |

The types every answer is written in are exported with them:

- **Session:** `EditorSession`, `EditorSessionOptions`, `SetCssOptions`, `EditorCapability`, `ResolvedTheme`, `ParsedDirective`, `ProjectAnalysis`.
- **Diagnostics:** `Diagnostic`, `DiagnosticSeverity`, `DiagnosticPlace`, `SuppressionScope`, `Report`.
- **Classes:** `ClassInspector`, `ClassValidation`, `ClassExplanation`, `VariantInfo`, `VariantKind`, `ParsedUtility`, `ClassEnumeration`, `ClassTemplate`, `EnumeratedClass`, `ValueSpaceKind`, `ValueSpaceSpec`, `MergeAnalysis`, `MergeDrop`, `CompilationSnapshot`.
- **Colors and tokens:** `ColorSwatch`, `SwatchColor`, `ThemeTokens`, `ColorDefinition`, `ThemeScale`.
- **Render:** `RenderedStylesheet`, `RenderStylesheetOptions`.
- **Scanner:** `SourceExtractionInput`, `ClassCandidate`, `CandidateOrigin`, `CandidateGroup`, `ApplyStatement`, `AppliedClass`, `CssTrivia`, `BlankTriviaOptions`, `ClassListSpan`, `DeclarationSite`, `SourceRegion`.
- **Class checks:** `ClassProblem`, `ClassProblemReason`, `ClassFix`, `ClassConflict`, `ClassCheckOptions`, `ClassConflictOptions`.
- **Imports:** `ImportResolver`, `ImportResolution`, `ImportMiss`, `InlineImportsResult`, `UnreadImport`.
- **Aliases:** `PathAliases`, `AliasFileReads`, `AliasScope`, `AliasLookup`, `AliasMatch`.
- **Entry lookup:** `EntryLookup`, `EntryLookupOptions`, `EntryLookupFiles`, `FolderReadingFiles`, `FolderEntry`, `FolderLister`, `EntrySheet`, `LookedUpEntry`, `LookupFinding`, `SheetMiss`, `SheetText`, `PassedOverCandidate`, `EntryRelation`.
- **Migration:** `MigrationResult`, `ManualStep`, `ManualStepKind`.

## Capabilities

| Capability | A copy with it has | Before it | Superseded by |
| --- | --- | --- | --- |
| `class-candidates` | `extractClassCandidates`: the class candidates of a source file with their spans and origins ([Source spans](#source-spans)). | | |
| `candidate-call-ids` | `ClassCandidate.callId`: the candidates of one helper call share an id. | | |
| `candidate-origin-provenance` | Origins earned by what read a candidate, so a bare JavaScript identifier stays `plain` ([Candidate origins](#candidate-origins)). | origins by containment alone: a bare identifier inside a helper call reported `helper` | |
| `css-entry-detection` | `CSS_ENTRY_CANDIDATES`, where an entry usually lives. | | `entry-lookup` |
| `theme-analysis` | `analyzeProjectCSS`: one stylesheet's directives, theme and positioned diagnostics. | | |
| `class-inspection` | `EditorSession.inspector`: `validate` and `explain`. | | |
| `variant-list` | `inspector.variants()`: every variant the theme resolves. | | |
| `class-enumeration` | `EditorSession.enumerate()`: the completion universe and its templates. | | |
| `merge-analysis` | `EditorSession.analyzeMerge`: which classes `ri()` drops, and who overrode them. | | |
| `structured-diagnostics` | `Diagnostic` objects with a code, a severity and a page, and `warningCode` for text. | | |
| `color-swatches` | `EditorSession.swatch` and `resolveColorSwatch`. | | |
| `editor-session` | `createEditorSession`. | | |
| `diagnostic-suppression` | `isSuppressible`: which codes a `ri-disable` comment may name. | | |
| `named-radii-and-fluid-ranges` | `ThemeTokens.radii` and `ThemeTokens.fluidRanges`. | | |
| `font-weight-coverage` | `weightIsLoaded` and `describeLoadedWeights`: the `RI-1504` check. | | |
| `import-inlining` | `createEditorSession({ resolveImport })` and `EditorSession.importedFiles`. | | |
| `stylesheet-rendering` | `EditorSession.render`: the whole stylesheet, with no `node:` in the graph. | | |
| `class-sorting` | `EditorSession.sortClasses`: the emission order of a class list. | | `class-comparison` |
| `class-comparison` | `EditorSession.compareClasses`: that order as a comparator. `explain()` carries no numeric key. | | |
| `tailwind-migration` | `migrateTailwindCSS`: the Tailwind v4 translation, with no filesystem. | | |
| `theme-presets` | `encodePreset` and `decodePreset`: a theme packed into a preset token that `init --preset` unpacks. | | |
| `diagnostic-urls` | `diagnosticUrl`: the page one code is explained on. | | |
| `session-invalidation` | `EditorSession.invalidate()`: the analysis dropped with the entry text unchanged. | | |
| `path-aliases` | `createPathAliases`: an `@import` alias read where the project declares it. | | |
| `project-config` | `CONFIG_FILE`, the project file's name. Earlier copies also exported `parseProjectConfig`, which `lookUpEntry` now runs itself. | | `entry-lookup` |
| `entry-lookup` | `lookUpEntry`: the entry lookup whole, with the host's file access. | | |
| `diagnostic-span` | `Diagnostic.span`: one `[start, end]` pair, or `null`. | `Diagnostic.start` and `Diagnostic.end` | |
| `diagnostics-only` | Results that carry `diagnostics` and no `warnings` list, and extractors and `expandVariantGroups` that take a `Report`. | a `warnings` list beside `diagnostics`, `render()`'s among them, and a list of messages where the extractors and `expandVariantGroups` take a `Report` | |
| `lookup-problem-diagnostic` | The lookup's `problem` as the `Diagnostic` itself. | `EntryLookup.problem` as the diagnostic's message, a string | |
| `import-miss-value` | A resolver that answers its miss as an `ImportMiss`, `{ reason: "alias", matches }` among them. | a miss handed to a third `missed` callback rather than answered as an `ImportMiss` | |
| `authored-candidates` | `authoredCandidates`: one candidate per place, in an author's class position ([One candidate per class](#one-candidate-per-class)). | | |
| `candidate-lists` | `ClassCandidate.list`: the span of the class list each candidate was read from. | | |
| `candidate-groups` | `ClassCandidate.groups`: every variant group a member of an `@apply` group stands in, with its delimiters. | | |
| `written-parts` | `ParsedUtility.variantPrefix` and `ParsedUtility.base`: the class as written, cut where the parser cut it. | | |
| `class-problems` | `EditorSession.classProblems`: the unknown classes of a source file, worded and fixed as the lint rule does ([Checking a file's classes](#checking-a-files-classes)). | | |
| `class-conflicts` | `EditorSession.classConflicts`: the classes of a source file a later class of the same list overrides. | | |
| `apply-statements` | `extractApplyStatements`: a stylesheet's `@apply` statements and the classes each applies, with their spans ([`@apply` statements](#apply-statements)). | | |
| `css-text-readers` | `cssTrivia`, `blankTrivia` and `closingBrace`: a stylesheet's comments, strings and blocks as the compiler reads them ([CSS text](#css-text)). | | |
| `passed-over-diagnostic` | `passedOverDiagnostic`: `RI-1620` for `lookup.passedOver`, worded as `build` prints it. | | |
| `important-groups` | A `!` after a variant group marks every class in it, and each member of a marked group is a candidate with its own span ([Source spans](#source-spans)). | a `!` after a group marked its last member alone, whose candidate spanned the whole group | |
| `class-lists-without-groups` | A brace group in a class list gives no candidate, and reports `[RI-1413]`. | `hover:{a b}` in a class list read as a variant group, each member a candidate carrying `groupPrefix` and `groups` | |
| `unread-import-records` | `EntryRelation.unreadImports` and `PassedOverCandidate.unreadImports` are `{ specifier, aliases }` records, one per unread `@import` ([Finding the entry](#finding-the-entry)). | `unreadImports` held the specifiers alone, and `unreadAliases` the alias-matched ones as records | |
| `class-list-readers` | `opensGroup`, `groupClose`, `bracketClose` and `classListSpans`: a class list's groups, brackets and members as the compiler reads them ([Class-list text](#class-list-text)). | | |
| `theme-scales` | `THEME_SCALES` and `BARE_SCALE_KEY`: the named scales, the `tokens()` record each fills and the class family its names make ([Swatches and tokens](#swatches-and-tokens)). | | |
| `declaration-sites` | `declarationSites(css)`: where a stylesheet declares each custom utility, custom variant and token, with the name's span ([CSS text](#css-text)). | | |
| `css-reread` | `EditorSession.setCss(css, { reread: true })` reads the entry again with its text unchanged. | `setCss(css)` then `invalidate()` | |
| `class-map-helper-names` | `CLASS_MAP_HELPER_NAMES`: the helpers whose argument is an object whose keys are classes (`classMap`), beside `CLASS_HELPER_NAMES` and `VARIANT_HELPER_NAMES`. | | |
| `suppression-scopes` | `suppressionScopes(code)`: where an `ri-disable` comment can silence a code — `["line", "file"]`, `["file"]` for a scanner (14xx) or typography (15xx) warning, `[]` for one no comment reaches. | `isSuppressible(code)` only | |
| `source-regions` | `sourceRegionAt({ path, content }, offset)`: whether the character at `offset` stands in code, a tag, a literal's text, a comment or text, and the region's span, as the class scan reads the file. | | |
| `declaration-values` | `DeclarationSite.value`, a token's value span, and `DeclarationSite.halves`, a `@color` light/dark pair's two half spans ([CSS text](#css-text)). | `declarationSites` gave the name's span only | |
| `diagnostic-places` | `placeKey(diagnostic)`: a diagnostic as its message at the place it was found (its non-enumerable `site`, else its span), to dedupe or place by. | | |
| `lookup-answer` | `lookUpEntry` answers `{ kind: "stopped", problem }` or `{ kind: "answered", entry, passedOver, unreadable, secondEntries, found }`, read whole before it returns, and `findingsAbout(lookup, file?)` says what it found ([Finding the entry](#finding-the-entry)). | `entry`, `entryRead`, `entrySheet` and `problem` side by side, `secondEntries()` and `found` read on first use, `findings(file?)` and `report(report)` on the answer, and an `accepts` option | |
| `accepted-lookup` | `lookUpAccepted`: the stylesheet to rewrite, found in the entry lookup's order by your own test of its text ([A stylesheet to rewrite](#a-stylesheet-to-rewrite)). | `lookUpEntry`'s `accepts` option | |

`entry-lookup` supersedes 2 entries for finding a project's entry: `css-entry-detection` and `project-config` name the lookup's pieces, and `lookUpEntry` runs them all ([Finding the entry](#finding-the-entry)).

## Limits

- There's no exported default theme. A theme is the `ResolvedTheme` an analysis resolves: `analyzeProjectCSS("").theme`, or `createEditorSession().theme`, for the defaults.
- The whole-file scan skips lines above 10,000 characters and reports `[RI-1411]` to the `report` you pass. Class attributes and helper calls on those lines are still read.
- `callId` values compare only inside one extraction result.
- Diagnostics are held to the build's limit of 200, resolver diagnostics included. The last 20 slots stay reserved for errors, and one `RI-1013` marks where each limit hit: the budget for warnings, then the limit itself. Diagnostics you hand a session aren't counted.
