# Diagnostics reference

Look up a code from your terminal, then fix it or silence it. Every diagnostic starts with its `[RI-NNNN]` code, and each code has a row here: the cause, then the fix. The CLI also prints a link to that code's own page, `https://rainbowindex.dev/d/RI-NNNN`.

```css
@import "rainbowindex";

@color {
	brand: 0.18 330;
	duo: surface / brand;
}
```

```text
[RI-1109] @color "duo" references "brand" with no stop. "brand" is a generative palette, which defines --color-brand-<stop> and no bare --color-brand. Name a stop, as in "brand-500".
```

To fix it, write `duo: surface / brand-500;`. To silence it, add `/* ri-disable RI-1109 */` to the CSS entry. The comment hides the warning and changes nothing else, so `duo` still names a variable that doesn't exist.

## Silencing a diagnostic

Two CSS comments silence a code. Both are ordinary comments, so the stylesheet stays valid CSS for every other tool.

### Whole file

```css
/* ri-disable RI-1124 */
```

Add it anywhere in the CSS entry. It silences the code wherever a compile of that entry raises it. This is the only form that reaches the scanner and compile codes (14xx, 15xx), the Google Fonts metadata codes (`RI-1205` to `RI-1213`) and the Vite plugin's `RI-1222`, because those carry no position in your CSS.

A comment can name several codes:

```css
/* ri-disable RI-1124, RI-1122 */
```

### Next line

```css
@rounded {
	roof: 24px;
	/* ri-disable-next-line RI-1124 */
	full: 30px;
	hut: 8px;
}
```

Only `full` is silenced. `roof` and `hut` stay checked, so `RI-1124` still catches the clash you didn't mean to make. Silencing the whole code would throw that away.

Inside a scale body the comment guards the entry that follows. Outside a body it guards the directive that follows:

```css
/* ri-disable-next-line RI-1124 */
@rounded { full: 30px; }

@shadow { none: 0 0 1px red; }   /* still warns */
```

Entry precision is available for `RI-1035`, `RI-1038`, `RI-1056`, `RI-1121`, `RI-1122` and `RI-1124`, which point at the entry they're about. The comment guards the entry that starts after it, however its key is written, so `card.lg` and `my display { … }` are matched too. Every other code points at its directive: inside a body, the comment silences that code for the whole directive.

A check that runs once every directive has merged reports under the directive that declared the name, the last one when several did. That covers an alias to an undefined color, an alias cycle and a slot or property defined twice. A comment above that directive, or inside its body, reaches it.

### What can't be silenced

`RI-00xx` and `RI-20xx` report a broken build or a broken call, not a style choice. A stylesheet that could hide them would hide the reason the build failed, so naming one warns with `RI-1040` and changes nothing.

Comments don't reach these either:

- **A code that throws.** Suppression filters the warning stream, and a thrown error never enters it. `RI-0001`, `RI-0002`, `RI-1605`, `RI-1606`, `RI-1611`, `RI-1613`, `RI-1621`, `RI-1622`, `RI-1623`, `RI-1624`, `RI-1625`, `RI-1626`, `RI-1627`, `RI-2003`, `RI-2007` and `RI-2008` stop the build whatever you write.
- **Dev-only messages.** `RI-1301`, `RI-1302` and `RI-1601` go to the console, past the comments.
- **What the entry lookup finds.** `RI-1619`, `RI-1620` and the `RI-1404` for a candidate that can't be read are about the project, not the entry's text.
- **What a command or plugin says itself.** `RI-1009`, `RI-1602`, `RI-1603` and `RI-1604` are said outside the compile, so a comment naming one is accepted and changes nothing.

## How diagnostics behave

- Warnings are deduplicated per compile and capped at 200. The last 20 slots are held for errors. When a limit hits, one `[RI-1013]` notice marks it.
- Severity comes from the range: `RI-0xxx` and `RI-2xxx` are errors, all other ranges are warnings. A severity doesn't decide whether a code stops anything: `RI-2001` is an error, and the build carries on.
- Most codes warn. These throw and stop the build or the call: `RI-0001`, `RI-0002`, `RI-1605`, `RI-1606`, `RI-1611`, `RI-1613`, `RI-1621`, `RI-1622`, `RI-1623`, `RI-1624`, `RI-1625`, `RI-1626`, `RI-1627`, `RI-2003`, `RI-2007`, `RI-2008`. `RI-1019`, `RI-1401` and `RI-1604` warn on one surface and stop another, and their rows say where.
- The `ri()` runtime warnings throttle to one per kind per 60 seconds. `RI-2004` prints once per process.
- Dev-only messages go to the console and nowhere else, with no deduplication and no cap: `RI-1301`, `RI-1302`, `RI-1601`, `RI-2013`, `RI-2014`, `RI-2015`, and the unnumbered `RI-DEV` and `RI-DEBUG` lines. `NODE_ENV=production` silences every one, except that an explicit `RI_DEBUG=1` prints the `RI-DEBUG` lines even under `NODE_ENV=production`.
- `[RI-DEBUG]` and `[RI-DEV]` messages have no number and never count against the cap. `RI_DEBUG=1` turns the first group on.
- Scanner codes that point at one file name it directly after the code: `RI-1403`, `RI-1405`, `RI-1407`, `RI-1408`, `RI-1409`, `RI-1411`, `RI-1412`, `RI-1413`. Deduplication is on the full text, so you get one warning per file, not one per project.

Where warnings surface:

| Surface | Channel |
| --- | --- |
| CLI | stderr. |
| PostCSS plugin | `result.warn()`. Read them from `result.warnings()`. |
| Vite plugin | Through PostCSS, plus the dev-server logger for plugin-level codes. |
| `ri()` runtime | `console.warn`, throttled. |
| Editor API | `session.diagnostics` with code, severity and source span. An extractor's `report` hears the scanner's codes, and `[RI-1413]` there carries the group's span in the source it read. |

## Ranges

| Range | Subsystem |
| --- | --- |
| 00xx | Plugin bootstrap: an integration's options. Thrown. |
| 10xx | Compilation and directives. |
| 11xx | Color directives and resolver catch-alls. |
| 12xx | Fonts. |
| 13xx | Merge context registration. Dev only. |
| 14xx | Source scanner. |
| 15xx | Typography utilities. |
| 16xx | Integrations: Vite, PostCSS and CLI wiring. |
| 20xx | CSS functions, the `ri()` runtime and `compile()` validation. |

There's no 21xx range.

## 00xx · Plugin bootstrap (thrown)

Both codes throw, and neither can be silenced.

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-0001` | The PostCSS plugin failed with an unexpected error. Thrown. The message carries the file, the line and column where the failure has them, and for a CSS syntax error a hint. | Read the location. Correct the CSS near it, or correct the `@source` patterns or the `cwd` option. |
| `RI-0002` | An integration's option can't be used. Thrown where the plugin or the rule is made. A `cwd` isn't a path: it isn't a string, or it holds a null byte. The PostCSS plugin, the bundler plugins and the lint rules read `cwd` alike, and all 3 say `"cwd" must be a path`. The PostCSS plugin's `aliases` isn't an object of paths (a key with a `*`, a value that isn't a path). A lint rule's option isn't an object, names a key the rule doesn't take or holds a value of another type. A bundler plugin's (`rainbowindex/unplugin`) options aren't an object or name a key other than `cwd`. | Pass `cwd` as a path, absolute or relative to the working directory, and write `aliases` as `{ "@": "./src" }`. Give a lint rule only the options [lint.md](lint.md#options) lists, each of its type. |

## 10xx · Compilation and directives

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1001` | Reserved. Never emitted. An unknown utility drops silently. | Use `validate()` from the editor API to learn why a class emits nothing. |
| `RI-1002` | An arbitrary utility `[prop:value]` or an arbitrary value didn't resolve. No arbitrary value or property may carry `;`, `{`, `}` or an at-rule keyword such as `@import` outside a quoted string. A type hint the family can't read fails the same way. | Use a known property and a well-formed value. For a variable, use `[--name:value]`. Remove a `;`, `{`, `}` or at-rule keyword, or quote the `@` if it's text. Drop a type hint, or name one the message lists. |
| `RI-1004` | Unknown variant, a malformed one included: `group-*:`, `group-hover/:`, a bracket that never closes. A compound over a pseudo-element counts too: `not-before:`, `group-[::before]:`. The class was dropped. | Correct the spelling, or register the variant with `@custom`. To style a pseudo-element under a state, put it last: `group-hover:before:`. |
| `RI-1005` | Unknown utility in `@apply`, or a circular or over-deep `@apply` between custom utilities. It's reported wherever the utility is expanded, a class in markup included. A cut is reported once, where it's cut: a utility it leaves with nothing to declare emits no rule and isn't called unknown. | Correct the class name. Break the cycle or shorten the chain. |
| `RI-1006` | `@apply` at the top level, more than 500 classes or 5 expansion passes reached. | Move `@apply` inside a rule. Split large directives. |
| `RI-1009` | The CSS has `@apply`, and the CLI can't expand it because it runs no PostCSS. | Use the PostCSS or Vite plugin. |
| `RI-1011` | A `//` comment in CSS where a statement can start: at the start of the file, or after `;`, `{` or `}`. The rest of the line is skipped. A `//` anywhere else, such as in `https://`, is content. Inside a directive, in its prelude or its body, `//` is a comment wherever it stands outside a string or parentheses, and is skipped without this warning. | Use `/* ... */`. |
| `RI-1012` | A directive didn't parse. It was skipped. | Balance the braces. Add the semicolons. |
| `RI-1013` | A warning limit was reached: the cap of 200, or the point where only the 20 slots held for errors are left. Further warnings were dropped. | Correct the earlier warnings. A flood usually has one root cause. |
| `RI-1014` | `generate-types` can't write a name into a type literal, because it holds a quote, a backtick, a backslash or a `${`. No name a directive accepts does, so this is a backstop. | Rename the token. |
| `RI-1015` | An `@utility` body above 10,000 characters. The directive was skipped. | Shrink the body. |
| `RI-1016` | An `@custom` selector above 2,000 characters. The directive was skipped. | Shorten it. |
| `RI-1017` | An invalid `@custom` name, or none: `@custom { … }` names no variant. Also a name a built-in variant already answers, which is asked first, so the declaration never applies: `open`, a breakpoint the theme declares, any `data-…` or `aria-…`, `group-thing` once `thing` is a variant. The variant was skipped. | Start with a lowercase letter. Use ASCII letters, digits, hyphens and underscores. Rename a variant a built-in answers. |
| `RI-1018` | `full` on a spacing-scale utility: padding, margin, gap, space or scroll padding. It resolves to `100%`, and the message names the class. | Use `p-[100%]` if that's the intent. |
| `RI-1019` | The CSS input is above 5 MB. Processing was skipped. For the entry a command or a bundler plugin reads from disk, it's thrown instead, since there's no theme to go on with. | Split the stylesheet. Look for inlined images or fonts. |
| `RI-1020` | An invalid `@spacing` base. The value is still used. | Use a CSS length such as `0.25rem`. |
| `RI-1021` | A `@weight` value that's no font weight. | Use a number from 1 to 1000, `normal` or `bold`. |
| `RI-1022` | An invalid `@fluid` `min`. | Use a rem length. |
| `RI-1023` | An invalid `@fluid` `max`. | Use a rem length. |
| `RI-1024` | `@fluid` `max` isn't above `min`. | Make `max` larger. |
| `RI-1025` | An invalid `@fluid` unit. | Use `vw`, `vi`, `vmin`, `vmax`, `cqw`, `cqi`, `cqmin` or `cqmax`. |
| `RI-1026` | A `multiplier` on `@fluid text` or on a named range, or a value of 1 or less. | Use it only on spacing, with a number above 1. |
| `RI-1027` | An invalid `@fluid` range name. | Use letters, marks, digits, hyphens and underscores, the characters the source scanner reads in a class name. |
| `RI-1028` | An `@register` name without `--`. | Add the `--` prefix. |
| `RI-1029` | A typed `@register` entry without `initial-value`. Browsers ignore it, so it was dropped. | Add `initial-value` or use `syntax: "*"`. |
| `RI-1030` | An `@register` name declared twice. The last wins. | Remove the earlier one. |
| `RI-1031` | An unknown `@register` entry, an `inherits` value other than `true`/`false` or `on`/`off`, or no properties declared. | Use `syntax`, `inherits`, `initial-value` or `--name: value` entries. |
| `RI-1032` | A custom `@utility` takes a class the built-ins would have answered, and yours wins: the class emits your body instead of the built-in's. A functional `name-*` warns for the value family it takes over: `@utility p-*` owns every `p-<value>`, so `p-4` and `p-[3px]` stop setting padding, and only a keyword of the family, `p-full`, stays the built-in's. Two shapes stay quiet, because in each the built-in survives: a body that declares nothing at the root, and a name or family the built-ins never answered. | Rename the custom utility if you didn't mean to replace the built-in. |
| `RI-1034` | A modifier on a directive that takes none, or one it doesn't know. A prelude keyword (`dark`, `text`, `spacing`, `off`, `not`) is read in any case, as CSS reads a keyword, so `@color DARK` is `@color dark`, `@fluid TEXT` is the text family's range and `@source NOT "…"` is a negated pattern. The body still applied. | Remove the modifier. |
| `RI-1035` | An invalid name or key. Allowed: letters, marks, digits, hyphens and underscores, the characters the source scanner reads in a class. So `café` is in, and a name CSS accepts but no reader of a class can find, such as an emoji, is out. Also an entry in an `@utility { … }` group that isn't a `name { … }` block, and an `@utility` that names no utility: `@utility;`, or a group of no blocks. | Rename it, or put the entry in a block. |
| `RI-1036` | A directive nested inside a standard block at-rule: `@media`, `@supports`, `@scope`, `@layer` or any other. It applies globally. An `@import` with a `layer()`, `supports()` or media condition puts its file's directives inside that at-rule, as a bundler does. | Move it to the top level, or import its file without the condition. |
| `RI-1037` | `@slot` outside a `@custom` block. | Move it inside `@custom`, or write `[data-slot="name"] { ... }`. |
| `RI-1038` | An uppercase letter in a name that lands in a class: an entry key in any directive, a `@utility` name, a `@font` slot, a named `@fluid` range. The markup scanner drops a mixed-case class, so `class="…"` never triggers it. `@a`/`@apply` and inline `@source` still do, and the token is kept. `@breakpoint` is exempt, because its names are variants and the scanner reads `Café:p-1`. So is the bare key that names a bare class, `--DEFAULT` or `DEFAULT`. | Use a lowercase name. |
| `RI-1039` | A `unit` on a named `@fluid` range. | Set the unit on `@fluid`, `@fluid text` or `@fluid spacing`. |
| `RI-1040` | A `ri-disable` comment the compiler can't read, or one naming a code that can't be silenced. The comment or the code was ignored. | Name one or more codes, such as `RI-1124`. See [Silencing a diagnostic](#silencing-a-diagnostic). |
| `RI-1041` | An `@import` couldn't be read. The at-rule was left in place and its directives weren't read. The message says why and what reading it takes. Where nothing's there: an import written as an alias (`@/…`, `~/…`, `#…`, `$…`, a first segment no package name can have) is one declared nowhere the compiler reads, and one through a declared alias to a missing file names the alias, the file declaring it and the path it maps to. A scoped name no package answers, `@styles/tokens.css`, may be either. A file that's there may be over 5 MB or fail to open, and the message names it. | Correct the path, or install the package. For an alias nothing declares, declare it where the compiler reads one: tsconfig `paths` or `rainbowindex.json` `aliases`. For one that's declared, correct the path it maps to, or the alias. Split a file over 5 MB, and make one that can't be opened readable. `/* ri-disable RI-1041 */` in the entry silences it on every surface. |
| `RI-1042` | A circular `@import`. The repeat was dropped. | Break the cycle. |
| `RI-1043` | An `@import` chain nests more than 8 deep. The deepest import was left in place. | Flatten the chain. |
| `RI-1044` | The inlined `@import` files exceed 5 MB in total. That import and any later one were left in place. | Split the stylesheet. |
| `RI-1046` | A directive spelling that's gone and still reads as CSS: `name: <animation>;` in `@animate`, `@layer { order: … }` or `@layer <name>;`. The entry it names does nothing, and `@layer` is the standard CSS at-rule again. The other removed spellings report what the grammar says of them. | Write the canonical form the message names. [Directive spellings](stability.md#directive-spellings) lists them. |
| `RI-1047` | An `@animate` entry has a block but no animation in it: no `@keyframes`, or no `animation:` declaration. It defines nothing. | Add the missing half, or move the block out of `@animate` if a custom utility was meant. |
| `RI-1048` | An `@animate` entry's `@keyframes` name doesn't match the entry name, so the emitted `animation` would name keyframes that don't exist. | Rename one of them. |
| `RI-1049` | An `@animate` shorthand names a different animation, often a typo, so the class never runs the entry's own keyframes. | Write the entry name, or leave the name out: `spin { animation: 1s linear infinite; @keyframes spin { … } }`. |
| `RI-1050` | An `@animate` entry's `@keyframes` has no name. It still compiles, because the keyframes take the entry's name, but Biome can't parse the file. | Name the keyframes after the entry: `@keyframes spin { … }`. |
| `RI-1051` | An `@utility` body reads `--value()` or `--modifier()` from Tailwind CSS. Neither is CSS, so the browser drops the declaration although the class resolves. | Substitute the class suffix with `var(--value)`. A theme lookup (`--value(--tab-size-*)`) or a `/modifier` needs one `@utility` per value. `migrate tailwind` rewrites what it can and reports the rest. |
| `RI-1052` | An `@custom` states something a variant can't hold: a second at-rule around the first, a block that isn't `<selector> { @slot; }`, a selector list whose parts don't all carry `&`, no `@slot` at all, an at-rule that can't wrap a rule (anything but `@media`, `@supports`, `@container` or `@layer`), or a selector or at-rule that's empty, holds `{`, `}` or `;`, or leaves a parenthesis, a bracket or a quote open. The variant was skipped. | Write one optional `@media`, `@supports`, `@container` or `@layer` around one selector list, with the rule where `@slot;` stands. |
| `RI-1053` | A `{ … }` block where a directive's body takes none: after a scale entry's value (`card: 0 1px red { … }`), or a `name { … }` block in a directive with no blocks of its own (`@breakpoint`, `@spacing`, `@fluid`). The entry or block was skipped, and the entries after it still apply. | Write the entry as `name: value;`. A block of CSS belongs in `@utility`, or in a scale that takes utility blocks. |
| `RI-1054` | An option a directive doesn't take, or a value an option can't take, where the directive has no code of its own for it: a `@fluid` or `@spacing` key (`minn: 20rem`), a `@preflight` category or a value other than `on`/`off` (`core: maybe`), a `@preflight` modifier other than `off` (`@preflight of;`, read as `@preflight;`), an unknown `@rounded` shape and a `name: initial` removal in a body that takes none (`@fluid`, `@preflight`, `@spacing`, `@font` with its slot and `face` blocks, `@color dark`, an `@utility` group). The entry was ignored. | Use an option and a value the message lists. A removal belongs in a scale. |
| `RI-1055` | A malformed `@source`: an `inline(…)` whose classes aren't one quoted string, as in `inline(underline)`, which was skipped rather than read as a file pattern, or a `@source` that names nothing (`@source;`). The directive was skipped. | Quote the classes: `@source inline("underline");`. Give an empty one a pattern or classes, or remove it. |
| `RI-1056` | A directive entry with nothing to read: a key with no value (`card: ;`), or a `@text` entry with no size or no line height (`sm: ,1.2;`, `sm: 1rem,;`). The entry was skipped. | Give it a value, or delete it. |

## 11xx · Colors and resolver catch-alls

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1101` | An unparseable `@color` value, or a body of more than 500 entries. The entries are counted as written, before any is read, so duplicates and invalid ones count, and the cap is reported ahead of their own warnings. The rest were skipped. | Use `chroma hue`, an alias or a CSS color function. Trim the entries. |
| `RI-1102` | Chroma outside 0 to 0.4. The value was clamped. | Stay inside the range. |
| `RI-1103` | Removal of a key that doesn't exist. | Check the key. |
| `RI-1104` | An unknown `@color dark` option. | Use `mode`, `chroma-boost`, `hue-shift` or `variant`. |
| `RI-1105` | A bare name is neither a color you declared nor one CSS has. | Define the source color, or write a CSS color. |
| `RI-1106` | A color written as text has low APCA contrast against both `paper` and `ink`: a generative stop, an explicit value, either side of a pair or an alias over any of them. A fill isn't measured, and neither is a pair's dark side under `mode: off`. | Pick a lighter or darker stop. For a role token, change the value or give the text its own token. |
| `RI-1107` | A circular alias chain. | Break the cycle. |
| `RI-1108` | An options block on a non-generative color. | Remove the block, or use the `chroma hue` form. |
| `RI-1109` | A `@color` value names a generative palette with no stop, as in `duo: surface / brand`. A generative palette defines `--color-brand-<stop>` and no bare `--color-brand`. | Name a stop: `brand-500`. |
| `RI-1110` | Retired. Never emitted. It marked a directive the resolver had no row for, and the registry has always had one for every directive type. The number isn't reused. | Nothing to do. An older compiler that reports it has a bug worth reporting upstream. |
| `RI-1111` | An unknown `@color dark { variant: … }` value. | Use `media`, `appearance` or `selector("<sel>")`. |
| `RI-1120` | An unknown `@cascade` option. | Use `order`, `utilities` or `base`. |
| `RI-1121` | An invalid `--corner-scale`. | Use a positive number. |
| `RI-1122` | An unknown `--` key in the `@rounded` body. | Use `--corner-scale`. A key without `--` names a radius. |
| `RI-1123` | A `@shadow` alias points to an undefined shadow token. | Define the target token, or write the value out. |
| `RI-1124` | A named scale entry clashes with a built-in class of the same name, such as `@rounded { full: 30px; }` over `rounded-full`. The message says which side wins: your value replaces the built-in, unless the built-in belongs to another utility family (`blur-in`), in which case your value never applies. | Rename the entry if the clash wasn't intended. |
| `RI-1125` | A circular `@shadow` alias chain. The `var()` references point at each other, so the shadow resolves to nothing. | Break the cycle. |
| `RI-1126` | An `@color` entry has a block but no `ramp:` or `value:` declaration, so it defines no color. | Write `name { ramp: <chroma> <hue>; }` or `name { value: oklch(…); }`. |
| `RI-1127` | An `@color` option with a value it can't take: `@color dark`'s `mode` other than `auto`/`off`, a `chroma-boost` or `hue-shift` that isn't a number, an entry's `dark`, `data-theme` or `parabolic`. Also an option an entry's block doesn't take (`inlin: true`, or `inline: true`, the earlier name of `data-theme`), and a bare word where an option goes (`inline;`). The option was ignored. | Use the option's own values: `true`/`false` or `on`/`off` for a flag, `mirror`, `fixed` or `shift chroma <n> hue <n>` for `dark`. |

## 12xx · Fonts

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1201` | A face whose source is neither a path nor a URL. It's reported when the `@font` is read, and the face is skipped. | Start the source with `/`, `.` or `http`. |
| `RI-1202` | Retired. Never emitted. It marked the inline `@font-<slot>` form, which is an at-rule the compiler no longer reads. The number isn't reused. | Move the slot into one `@font { ... }` block. |
| `RI-1203` | A compound style on a local face, reported when the `@font` is read. The first keyword was used. | Split upright and italic into 2 faces. |
| `RI-1204` | A Google slot also declares local faces. The faces were ignored. | Pick one source. |
| `RI-1205` | The Google Fonts metadata fetch failed: up to 3 attempts in 10 seconds, and no stale cache to fall back on. | Run once with network access, or set explicit `weight` and `style`. |
| `RI-1206` | `RI_OFFLINE` is set and no usable cache exists: none was written, `RI_CACHE_DIR` turned the cache off or an older version wrote it. | Run once with network access to fill the cache. |
| `RI-1207` | The metadata response is invalid or above 10 MB. | Usually transient. Retry, or pin explicit weights. |
| `RI-1208` | `RI_CACHE_DIR` is absolute. The font cache turns off for the build, which continues. | Use a relative path. |
| `RI-1209` | `RI_CACHE_DIR` has `..` segments. The font cache turns off for the build, which continues. | Use a direct relative path. |
| `RI-1210` | The cache write failed. Every build then fetches again. | Point `RI_CACHE_DIR` at a writable path. |
| `RI-1211` | `RI_FONT_CACHE_TTL` above 30 days. Clamped to 30 days. | Use 30 days or less. |
| `RI-1212` | Retired. It marked a runtime with no global `fetch()`, which no supported Node.js version is. A fetch that can't run is now an ordinary failed fetch: a stale cache answers it, or `RI-1205` says so. The number isn't reused. | Nothing to do. |
| `RI-1213` | Retired. It marked a metadata fetch that passed the 10-second build cap while the fetch went on behind the build. The attempts and the waits between them now share that deadline, so a fetch that runs out of time is an ordinary failed fetch: a stale cache answers it, or `RI-1205` says so. The number isn't reused. | Nothing to do. |
| `RI-1214` | Two faces share weight, style and `unicode-range`, or a face with no `unicode-range` follows one with its weight and style. The later wins. Faces that differ only by range don't report this. | Remove the duplicate or give it its own `unicode-range`. Put a face with no `unicode-range` first. |
| `RI-1215` | A slot is defined twice. The last wins. | Remove the earlier definition. |
| `RI-1216` | More than 20 slots in one `@font` block, counted as written, before any is read. The rest were skipped. | Remove unused slots. |
| `RI-1217` | An unknown, unsafe or malformed `@font` entry, a pre-0.5 spelling among them. That holds in a face too, whatever kind of slot drops the face. The keywords `from`, `system` and `google` are read in any case, so `from: Google` loads from Google. | Follow the message. It names the exact entry, and [fonts.md](fonts.md) names the replacement for a removed form. |
| `RI-1218` | Retired. It marked the pre-0.5 `@font` spellings deprecated in 0.4.1, which are gone: each now reads as an entry `@font` doesn't know and reports as `RI-1217`. The number isn't reused. | Write the replacement [fonts.md](fonts.md) names. |
| `RI-1219` | `preload` or `unicode-range` on a non-local slot. No effect. | Remove it. Only local files can preload or take a `unicode-range`. |
| `RI-1220` | An invalid or partial `metrics` value, `metrics` on a referenced family or a manual font stack, or a match font that isn't in the built-in metrics table. | Give all 4 percentages, a match font or `none`. |
| `RI-1221` | An `@font` slot has a block but no `family:` declaration, so it names no font. | Write `sans { family: "<Family>", <fallback>; }`. |
| `RI-1222` | A face marked `preload` is at a URL Vite rewrites: a relative path, or a `/` path that isn't in `public/`. The Vite plugin adds no preload link for it. | Move the file into `public/` and write `url("/<path>")`, or use an absolute URL. |

## 13xx · Merge context (dev only)

These go to the console in development, past `ri-disable`.

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1301` | `registerCustomUtility()` got an empty name. Skipped. | Pass a name. |
| `RI-1302` | `registerCustomUtility()` got no properties. | Pass the properties the utility sets on the element. An empty list is right for a utility whose rules are all nested, and keeps the class out of conflict resolution. |

## 14xx · Scanner

These carry no position in your CSS, so only the whole-file comment reaches them.

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1401` | No source files matched the globs. `rainbowindex scan`, which has nothing to show without one, stops on it. | Correct the `@source` paths, or the globs passed to the command. |
| `RI-1402` | A glob failed or timed out after 30 seconds. | Correct the pattern. |
| `RI-1403` | The scanner couldn't read a source file. | Check that it exists and its permissions. |
| `RI-1404` | A pattern was rejected: absolute, empty, a null byte or `..`. An `@source` pattern, a PostCSS `sources` pattern and a CLI glob alike. The pattern was skipped. Also an unreadable candidate CSS file. | Keep patterns relative and inside the project. |
| `RI-1405` | A source file above 1 MB. Skipped. | Exclude it or split it. |
| `RI-1406` | Inline `@source` content above 100 KB. Skipped. | Shrink it. |
| `RI-1407` | Variant-group input above 500,000 characters. It's read as written, with its groups unexpanded. | Split the input. |
| `RI-1408` | Variant-group expansion exceeds the 100,000 character growth limit. Plain text doesn't count. Each group that would pass it was dropped whole, so no class in it compiles, and the rest of the file is still read. | Use fewer or smaller groups. |
| `RI-1409` | Variant-group depth above 32. The whole group was dropped, so no class in it compiles. | Chain prefixes instead of nesting. |
| `RI-1410` | A dependency's `safelistSources` field is invalid, or its `package.json` couldn't be read as a JSON object. The dependency was skipped. | Fix that dependency's `package.json`, or reinstall it. |
| `RI-1411` | Lines above 10,000 characters were skipped. A line ends at a line feed, a carriage return, U+2028 or U+2029, so a file saved with CR line breaks isn't one long line. Class attributes and helper calls on the line still work. It isn't reported for the files a `node_modules/…` glob or a discovered dependency safelist names: minified dists are what the limit is for. | Exclude minified files or split the lines. |
| `RI-1412` | A class in a class list has whitespace inside its arbitrary value, so nothing can ever match it. The class was skipped. | Write `_` for a space: `bg-[url('a_b')]`. Write `\_` for a literal underscore. |
| `RI-1413` | A class list holds a brace group, `hover:{a b}`. The browser reads it word by word and nothing rewrites it, so no rule can match. No rule was emitted for any word in it. | Write each class with its own prefix: `hover:a hover:b`. In `@apply`, write `hover:(a b)`. |

## 15xx · Typography utilities

These carry no position in your CSS, so only the whole-file comment reaches them.

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1501` | `text-fluid-*` on a font size that isn't in rem. | Express the size in rem. |
| `RI-1502` | `text-fluid-*` on the smallest size. There's no step below. | Add a smaller step, or don't use fluid there. |
| `RI-1503` | `fluid-<name>` with no `@fluid` range of that name. | Define the range, or fix the name. |
| `RI-1504` | `font-<number>` names a weight no loaded `@font` face provides. Next to a `font-<slot>` in one `@apply` list, it names one that family lacks. | Use a weight the font has, add it to the `@font` block or name a font that has it. |

## 16xx · Integrations

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-1601` | The disk scan for stylesheets couldn't read a folder, so a stylesheet under it may be missed. The Vite plugin and the bundler plugins share that scan. A folder that's missing or not readable is skipped without this warning. Dev only. | Check the folder and the error the message names, such as a symlink loop or a disk error. |
| `RI-1602` | The Vite plugin found no stylesheet that activates Rainbow Index at dev-server start. A stylesheet that only applies classes activates it without being an entry, so a project of nothing but those is silent here although it has no entry. | Add `@import "rainbowindex";` to a stylesheet, or run `rainbowindex init`. |
| `RI-1603` | The CLI compiled zero utility classes. | Pass a glob, or add `@source` to the CSS. |
| `RI-1604` | A file a command generates exists with hand edits: `rainbowindex-env.d.ts`, the module `generate-tokens` or `generate-snapshot` writes where `-o` says, the `tokens.json` beside it, or the `<name>.rainbowindex.css` preview and `migration-report.md` that `migrate` writes. It was saved as `.bak`. Where a `.bak` is already there and may be the only copy of an earlier file, the run stopped and wrote nothing. `migrate --write` keeps the entry it rewrites as `<name>.css.tailwind.bak`, and stops the same way when that's already there. | Recover from the backup. Move an old `.bak` aside before running again. Don't hand-edit generated files. |
| `RI-1605` | The file `--css` names, or `css` in `rainbowindex.json`, wasn't found, is a folder or couldn't be read. Thrown, by every command and by the PostCSS plugin. The lint rules have no theme instead, and their session lists it in `diagnostics`. For `css` in `rainbowindex.json`, the VS Code extension shows it on that file and in its status item. | Correct the path. |
| `RI-1606` | The PostCSS default export was placed in Vite's `plugins` array. Thrown. | Import from `rainbowindex/vite`. |
| `RI-1607` | Retired. It marked a registry item `rainbowindex add` couldn't use, and the command is gone. The number isn't reused. | Nothing to do. |
| `RI-1608` | Retired. It marked a file `rainbowindex add` left as it was because it differed from the registry's copy, and the command is gone. The number isn't reused. | Nothing to do. |
| `RI-1609` | Retired. It marked a theme role a skin `rainbowindex add` installed needed and the stylesheet didn't define, and the command is gone. The number isn't reused. | Nothing to do. |
| `RI-1610` | Retired. It marked a project where `rainbowindex add` found no stylesheet that imports `rainbowindex`, and the command is gone. The number isn't reused. | Nothing to do. |
| `RI-1611` | A preset token couldn't be read: it's missing, holds characters a token can't, doesn't unpack, unpacks past 64 KB or holds no directives. Packing a theme past 64 KB fails the same way. Thrown. | Copy the token from the playground again, in one piece, or pass the link that holds it. |
| `RI-1612` | Retired. It marked an icon library `rainbowindex add` and `rainbowindex icons` had no set for, and both commands are gone. `icons` in `rainbowindex.json` is read past. The number isn't reused. | Nothing to do. |
| `RI-1613` | `rainbowindex.json` isn't readable JSON (comments and trailing commas are read, as in tsconfig), or a field holds a value that can't be used. Thrown. Who stops depends on the field, because each reader holds the file to what it reads. `css` outside the project, or an absolute `aliases` path, stops every command and the PostCSS plugin, even where `--css` names the entry, because the file's `aliases` are read whatever names it. The lint rules then have no theme and their session lists it in `diagnostics`, and the VS Code extension shows it on the file and in its status item. Any other field is read past. | Fix the field the message names, or delete the file and let detection answer instead. |
| `RI-1614` | Retired. It marked a project `rainbowindex add` couldn't install React components into, and the command is gone. The number isn't reused. | Nothing to do. |
| `RI-1615` | A stylesheet whose only Rainbow Index content is `@apply`, a CSS module for one, was compiled on its own, and no CSS entry was found to expand it against. `@apply` used the built-in defaults, so the project's own roles and scales are unknown in that file. | Name the entry in that file: `@reference "./styles.css";`. See [the PostCSS plugin](postcss-plugin.md#a-stylesheet-that-only-applies-classes). |
| `RI-1616` | A `@reference` didn't resolve, so the theme it names wasn't read and `@apply` used the built-in defaults. | Correct the path, which resolves like an `@import`, relative to the stylesheet, or install the package. |
| `RI-1617` | A `@reference` was found in a stylesheet that's itself an entry: one that declares a theme of its own and applies no classes, or one that `@import`s the package. `@reference` names the theme a stylesheet that only applies classes expands against, so in an entry it's stripped and never read. The message names the at-rule that made the file an entry. | Delete it. If the directives in the file it names belong to this theme, `@import` it instead. |
| `RI-1618` | A `@reference` names a stylesheet that gives a token a different value than the project's own entry does, and the referencing file's rules read that token. The file emits its copy at `:where(:root)`, which has no specificity, so the entry's `:root` is what the page renders, not the value the file was compiled against. | Point `@reference` at your entry, or move the token so the 2 stylesheets agree. |
| `RI-1619` | Two of the project's stylesheets are both entries: each declares part of a theme the other doesn't reach, and neither imports the other. A project has one entry, so the first is the one every command, lint rule and compile uses, and the message names both. An entry named by `--css` or by `css` in `rainbowindex.json` is the one used whatever else the project holds, and a stylesheet beside it that's an entry too is named the same way. A class only the other one declares compiles to nothing. It isn't reported under `NODE_ENV=production`. | `@import` the other one from your entry, so its tokens are part of one theme, or delete it. A second app in the same tree is a second project: run the commands in its own folder. |
| `RI-1620` | A stylesheet on one of the entry's candidate paths was passed over. Its `@import` couldn't be read (a misspelled path, or an alias declared nowhere the compiler reads, such as `@import "@/styles/tokens.css"` with `@` only in `vite.config`), and the walk of the project found a stylesheet that declares a theme, which is the entry instead. The message names the file, the import and the entry, and what reading the import takes, in the words `RI-1041` uses. What the passed-over file holds itself, such as its `h1` rule, isn't in what's built from that entry. Every command prints it ahead of what it builds from the entry (`build`, the `generate-*` commands, `migrate` and `init`), the lint rules' session lists it in `diagnostics` and a per-file PostCSS pass reports it on the passed-over file. | If the passed-over file is your entry, make its import readable. For an alias nothing declares, declare it in tsconfig `paths` or in `rainbowindex.json` `aliases`. For a declared one, correct the path it maps to, or the alias. For a path, correct it. Naming the entry with `css` alone is no fix: its import stays unread. |
| `RI-1621` | The command line can't be read: an option no command takes, one another command takes, one with no value after it, an argument the command has no room for or a command without what it needs (`create` with no folder, `scan` with no file, `migrate` with no source or one other than `tailwind`, `--watch` with no `--output`). Thrown before the command runs. | Run `rainbowindex <command> --help` for what the command takes. |
| `RI-1622` | A path a command was given to write to resolves outside the project (`-o` or `--css`). Thrown, and nothing is written. | Use a path inside the project. |
| `RI-1623` | `rainbowindex init` or `create` can't wire the app: the project isn't a Vite project, the folder `create` was given already holds files or the Vite config isn't one `init` can patch (its `plugins` isn't an array literal or has no end, or there's no config object). The message for a config shows the lines to add by hand. Thrown, and nothing is written. | Add Vite first, or run `rainbowindex create <app-name>`. Give `create` a new folder. Add the plugin to the Vite config by hand. |
| `RI-1624` | `rainbowindex migrate tailwind` found no Tailwind v4 entry to translate: no stylesheet with `@import "tailwindcss"` or `@theme` on the candidate paths or in the walk of the project, or the one it was given isn't a v4 entry (a v3 entry, or one this command already translated). Thrown, and nothing is written. | Point at the entry with `--css <file>`. Upgrade a v3 project to Tailwind v4 first, as [migrating.md](migrating.md) describes. |
| `RI-1625` | An install or a scaffold the CLI ran failed: the package manager, or `create vite`, exited with an error or was stopped by a signal. Its own output is above the message. Thrown, and the files written before it stay. | Read the package manager's output, fix what it names and run the command the message names again. |
| `RI-1626` | `--minify` couldn't minify the output: Lightning CSS couldn't parse it. Your own rules reach the output as written, so a rule a browser forgives can still stop it. Thrown, and nothing is written. | Correct the CSS the message names, or build without `--minify`. |
| `RI-1627` | A file a command writes couldn't be written, or read first to see what it holds: the path is a folder, the file or its folder isn't writable, or the disk refused it. The message carries what the system said. Thrown, and the files written before it stay. | Check the path and its permissions, then run the command again. |

## 20xx · CSS functions, `ri()` runtime, `compile()` validation

These are errors by range, and none can be silenced. Only the ones marked Thrown stop the build or the call.

| Code | Cause | Fix |
| --- | --- | --- |
| `RI-2001` | A theme function references an unknown token. | Use an existing token, add a fallback such as `--theme(--x, <fallback>)` or define it in your directives. |
| `RI-2002` | A theme function in inline mode has a value that isn't static. | Drop inline mode, or make the value static. |
| `RI-2003` | The default export was called in a browser bundle. Thrown. | Use named imports: `import { ri } from "rainbowindex"`. |
| `RI-2004` | The default `ri()` merged a class whose meaning depends on the theme, and no theme was published. The merge guessed. It warns once per process. | With Vite, install the plugin. Otherwise run `rainbowindex generate-snapshot` and import the generated module once at startup, or use `createRi(snapshot)`. |
| `RI-2005` | `--spacing()` got a non-numeric argument. Left unchanged. | Use a literal number, or `calc(x * var(--spacing))`. |
| `RI-2006` | A class token above 500 characters was dropped. | Shorten it. |
| `RI-2007` | `compile()` got a theme that isn't an object. Thrown. | Pass a `ResolvedTheme`. |
| `RI-2008` | `compile()` got a non-iterable class list. Thrown. | Pass an iterable or a string. |
| `RI-2009` | CSS function substitution used all 5 passes and the value was still changing: a circular reference, or an inline chain more than 5 hops long. A chain that settles within the passes reports nothing. The value is left where the passes stopped. | Break the circular theme references, or shorten the chain. |
| `RI-2010` | CSS function output above 1 MB. The last stable result was kept. | Slim the theme values involved. |
| `RI-2011` | `ri()` array nesting above depth 10. The excess was dropped. | Flatten the arrays. |
| `RI-2012` | More than 10,000 classes in one `ri()` call. The excess was dropped. | Reduce the input. |
| `RI-2013` | A `recipe()` compound rule names a variant group the recipe doesn't define, so it can never apply. Dev only. | Correct the spelling, or add the group to `variants`. |
| `RI-2014` | The generated theme snapshot was written by another version of `rainbowindex`, in a format this one doesn't read. Its theme was ignored, so `ri()` guesses at project-defined sizes and colors. Dev only. | Run `rainbowindex generate-snapshot` again, or update the plugin that generates the snapshot. |
| `RI-2015` | `ri()` got an input that isn't a string, an array or falsy: an object such as `{ active: true }`, or a number. It was skipped. Dev only. | Write `condition && "class"` instead of object syntax. |
