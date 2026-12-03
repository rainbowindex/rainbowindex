# Fonts

`@font` registers font slots: `sans`, `serif`, `mono` or a name of your own such as `display`. Point a slot at a Google family or at your own files, and the compiler writes the loading CSS, a `--font-<slot>` variable and a fallback face matched to the web font's metrics. The cost: a Google slot adds a third-party `@import` and a metadata fetch at build time, and the automatic fallback face covers the 104 families in the built-in table.

```css
@font {
	/* Google slot with fallbacks and a weight range */
	sans {
		family: "Inter", ui-sans-serif, sans-serif;
		from: google;
		weight: 400 700;
	}

	/* Local slot with an upright face and an italic face */
	display {
		family: "Satoshi";
		weight: 300 900;
		face { src: url("/fonts/Satoshi.woff2"); }
		face { src: url("/fonts/Satoshi-Italic.woff2"); style: italic; }
	}

	/* System stack */
	mono: system;
}
```

```html
<h1 class="font-display">…</h1>
```

The `sans` slot adds this to the output:

```css
@import url("https://fonts.googleapis.com/css2?family=Inter:ital,wght@0,400..700;1,400..700&display=swap");

@font-face {
  font-family: "Inter Fallback";
  src: local("Arial");
  size-adjust: 107.1194%;
  ascent-override: 90.4365%;
  descent-override: 22.518%;
  line-gap-override: 0%;
}

:root {
  --font-sans: "Inter", "Inter Fallback", ui-sans-serif, sans-serif;
}
```

What a slot writes, once your build reads it:

- A `--font-<slot>` variable with the full fallback chain. The `font-<slot>` utility reads it.
- For a Google slot: 1 `@import` of the Google Fonts stylesheet.
- For a local slot: 1 `@font-face` per face entry.
- For a family in the table: a metrics-adjusted fallback `@font-face`.
- With `features` or `variation`: `--font-<slot>--features` and `--font-<slot>--variations`, which `font-<slot>` applies.

A slot nothing reads writes none of it. The preflight's `core` category reads `--font-sans` and `--font-mono`, so those 2 slots load on every build while `core` is on, whether or not a class names them.

Only the `@font { ... }` block form is a directive. A standard `@font-face` rule is normal CSS and passes through untouched.

## Metrics fallback

A Google or local slot gets a fallback `@font-face` with no extra writing, as long as its family is in the table. The fallback renders a local font at the web font's average glyph width, ascent, descent and line gap, so the page holds its layout while the web font loads. The cost: the width match is an average, so a line can still wrap differently. The face uses `src: local(...)`, so a device without that font skips it and uses the next name in the stack.

| Value | Meaning |
| --- | --- |
| omitted | Automatic, when the family is in the table. |
| `metrics: none` | No fallback face. |
| `metrics: "Arial"` | Automatic numbers, matched against this local font. |
| `metrics: "Arial" 107.64 90.49 22.48 0` | Manual: size-adjust, ascent, descent, line-gap. All 4 are required. |
| `metrics: 107.64 90.49 22.48 0` | Manual numbers, matched against the slot's first fallback, or `Arial` when it lists none. |

The automatic match font is the first name in the slot's fallback stack that's in the table. Without one, it's `Arial` for a sans-serif family, `Times New Roman` for a serif and `Courier New` for a monospace.

An unknown family with no `metrics` value gets no fallback face and no warning. With 4 manual numbers, the table isn't consulted, and any local font name works. These warn with `RI-1220`:

- A value that isn't one of the forms above, such as `"Arial" 1 2`. It's ignored.
- A named match font when that font or the family isn't in the table. No fallback face is written.
- `metrics` on a manual stack or a reference. It has no effect.

A slot is a nested rule, so a declaration in it ends at its `;` and a value may wrap across lines. `metrics: "Arial"` on a line and its 4 numbers on the next is a single value.

## Grammar

A slot is either a nested rule or a declaration:

```css
@font {
	sans { family: "Inter", ui-sans-serif, sans-serif; from: google; }
	mono: ui-monospace, monospace;
}
```

A slot with options is a nested rule: `sans { family: …; from: google; … }`. A slot with none stays a declaration: `mono: ui-monospace, monospace;`. A face is `face { src: url(…); … }` when it carries options and `face: url(…);` when it doesn't.

The limit is 20 slots per block, in either form. More warn with `RI-1216`, and the rest are skipped. A slot name takes letters, marks, digits, hyphens and underscores, the characters the source scanner reads in a class. Any other name warns with `RI-1035`, and the slot is skipped. When 2 blocks define the same slot, the last wins with `RI-1215`.

### The family

| Form | Result |
| --- | --- |
| `system` | The built-in system stack. No loading. |
| `"<Family>", <fallback>, ...` | A manual stack. No loading, unless the slot has `face` entries. |
| The same, plus `from: google;` | A Google Fonts slot. |
| `var(--my-font), <fallback>, ...` | A reference. The `var()` is written into `--font-<slot>` as it stands. No loading. |

The declaration form takes the family as its value (`mono: system;`), and it may end with `from google`: `sans: "Inter", sans-serif from google;`. The block form takes it as `family:`. A block without one warns with `RI-1221` and defines no slot.

Quotes are optional. Fallbacks come after the family, comma-separated, in the same value. `system`, `from` and `google` are keywords, read in any case as CSS reads one: `family: SYSTEM;` is the system stack, and `from: Google` loads from Google Fonts.

Family names take only ASCII letters, digits, spaces, `.`, `_` and `-`, a defense against CSS injection. A family holding anything else is reduced to those characters and reported with `RI-1217`. That covers each family in the stack, the slot's own and each fallback, and every reduction, not only one that empties the name. Only the name is reduced: the rest of the stack is written as you wrote it, so `sans: My Font!!, Inter` is `"My Font", Inter`.

A family that's a `var()` or an `env()` is a **reference** rather than a name: `sans: var(--font-geist-sans);` writes `--font-sans: var(--font-geist-sans), <fallbacks>`. A framework that injects a font gives you this shape, such as the `--font-sans: var(--font-geist-sans)` in the Tailwind CSS entry `create-next-app` writes, and `migrate tailwind` writes it too. The whole form is 1 `var()` or `env()` around a name, with an optional fallback inside. Anything else is a family name and is reduced like any other. A reference loads nothing, because whoever declared the variable owns the file: `from: google` and `face` entries warn with `RI-1217` and `metrics` warns with `RI-1220`. All 3 are ignored. `features` and `variation` still work.

The family leads the `--font-<slot>` stack quoted, unless it's a generic family (`serif`, `sans-serif`, `monospace`, `system-ui`, `ui-sans-serif`, `ui-serif`, `ui-monospace`, `ui-rounded`, `cursive`, `fantasy`, `emoji`, `math`, `fangsong`) or `-apple-system`. Those stay bare, because a quoted keyword names a font nobody has: `mono: ui-monospace, monospace;` writes `--font-mono: ui-monospace, monospace;`. A fallback is written the same way, quoted when CSS can't read the name unquoted, such as `"Font 2"`, so the stack is valid CSS whatever you write.

A source after `from` other than `google` warns with `RI-1217` and is ignored, and the slot reads as a font stack.

### Body keys

| Key | Value | Default |
| --- | --- | --- |
| `family` | The font stack above, or `system` | required in the block form |
| `from` | `google` | none: a slot with no `from` loads only what its faces name |
| `face` | `face { src: url(…); … }`, or `face: url(…);` with no options; repeatable | none |
| `weight` | `100 900` (range), `400,700` (list), `400`, `normal` or `bold`. Anything else warns with `RI-1217`. | Google: `100 900`. Other: `400`. |
| `style` | `normal`, `italic`, `oblique <range>` or `auto`. A Google slot also takes `normal italic`. Any other word warns with `RI-1217`. | Google: `normal italic`. Other: `normal`. |
| `display` | Any `font-display` value | `swap` |
| `unicode-range` | A CSS unicode range. Takes effect on local faces only. | unset |
| `preload` | `true` or `on` (`false` or `off` to say so). Any other spelling, `yes` included, warns with `RI-1217`. | off |
| `features` | A `font-feature-settings` value | unset |
| `variation` | A `font-variation-settings` value | unset |
| `metrics` | See [Metrics fallback](#metrics-fallback) | automatic |

`weight`, `style`, `display`, `unicode-range` and `preload` are face defaults on the slot, and the entries inside a `face { … }` block override them for that face. On a slot with no local faces (Google, `system`, a manual stack or a reference), `unicode-range` warns with `RI-1219` and has no effect, because no `@font-face` it could go in is written.

A key the slot doesn't know warns with `RI-1217`, and so does a value that can't stay inside its declaration. `key: initial;` warns with `RI-1054`: a slot is redefined whole, so nothing in it can be removed.

### Face entries

- The source must start with `/`, `.` or `http`. Any other form warns with `RI-1201` when the directive is read, and the face is skipped. A `face { … }` block with no `src:` warns with `RI-1217`.
- A local face takes 1 style. A compound one, such as `normal italic`, warns with `RI-1203` and keeps its first keyword.
- A local face writes `weight` into its `font-weight` descriptor as it stands, and CSS reads a single weight or a range there, not a list. Give each weight its own face, or use a range for a variable font.
- The format comes from the file name: `.woff2`, `.woff`, `.ttf` or `.otf`. Any other ending counts as woff2.
- A Google slot can't also have face entries. The faces are ignored with `RI-1204`. A face's options are still read, in this slot and in any other that ignores its faces: an unknown or unusable one warns with `RI-1217`, as it does in a local slot.
- Faces that share a weight, a style and a `unicode-range` warn with `RI-1214`. The later face wins. Ranges compare by the code points they name, so `U+0-FF` and `u+0000-00ff` are 1 range.
- Faces that differ only by `unicode-range` don't warn, because the browser picks a face by the character it's drawing. That's how you subset a family. Where 2 ranges overlap, the browser checks the later face first.
- A face with no `unicode-range` covers every character. Written first, it supplies whatever the later faces' ranges leave out. Written after a face with its weight and style, it warns with `RI-1214`, because the browser checks it first for every character.

## Weight availability

`font-<number>` sets a font weight directly: `font-300`, `font-617`, `font-900`. The compiler compares the number against the `weight` of each loaded face:

- A range, such as `weight: 300 900`, accepts every number between the 2 bounds. This is the variable-font case.
- A list or a single value, such as `weight: 400,700`, accepts only those numbers.

A number no face provides warns with `RI-1504`. The message shows the weights that are available.

A class alone doesn't name a family, and a page can load more than one font, so 1 face is enough: if any loaded font provides the weight, there's no warning. The compiler also stays quiet when no `@font` block exists, when a slot loads no font of its own (`system`, a manual stack or a reference) and when a face's weight holds a `var()`, because none of those states a limit it can read.

### The family check

A class list is different. When `@apply` (or its alias `@a`) names a family and a weight together, that family alone decides:

```css
[data-slot="code"] {
	@a font-mono font-550; /* RI-1504: this slot's Fira Code has 400 and 700 */
}
```

Rules for the pair:

- The last `font-<slot>` in the list is the family, the order the cascade applies.
- The 2 classes must have the same variant prefix. `md:font-mono font-550` isn't a pair, because the weight applies at all widths and the family only above `md`. The list-free check applies to the weight instead.
- A weight no font provides is reported 1 time, by the list-free check, which gives the more complete message.

The family check reads the class list, so it runs in `@apply` bodies, `@a` bodies and `@utility` bodies, on every surface that compiles them, `compileProject` included. Each `@apply` statement is its own list. A class written in markup has no list: the scanner keeps only the set of class names, so the list-free check applies there.

## Google Fonts and the network

The build fetches the Google Fonts metadata once, from `https://fonts.google.com/metadata/fonts`, and caches the result on disk. The metadata narrows a slot's defaults to the files the family ships, so the generated URL matches what the family supports. A `weight` or `style` you set is never narrowed.

The first build with a Google slot needs the network or a filled cache. Without metadata, a slot with no `weight` asks for `wght@100..900`, and Google rejects that URL for a static font. Set an explicit `weight` and `style` to build safely offline.

What narrowing does:

- A variable family's `weight` narrows to its `wght` axis, such as `100 900`.
- A static family's `weight` narrows to the list of its weights, such as `100,300,400,700,900`, because Google rejects a range for it.
- `style` narrows to `normal italic` when the family ships italic files, to `normal` when it ships none and to `italic` when it ships only italics.
- A family the metadata lists with no files names nothing to narrow to, so its defaults stand, whether the metadata came from the network or from the cache.

When the network is touched:

- The fetch runs only when the theme has a Google slot.
- Each attempt has a timeout of 5 s, with 3 attempts, 1 s and then 2 s apart. The whole resolve stops after 10 s with `RI-1213`, and the build continues with defaults.
- After a failure, a cooldown of 30 s blocks the next attempt in the same process.
- The cache file is `node_modules/.cache/rainbowindex/google.json`. The default lifetime is 7 days, with a maximum of 30 days.

The environment variables `RI_OFFLINE`, `RI_FETCH_FONTS`, `RI_CACHE_DIR` and `RI_FONT_CACHE_TTL` control this behavior. See [environment-variables.md](environment-variables.md).

The metadata and cache codes (`RI-1205` to `RI-1213`) are build warnings like any other: the CLI prints them, the PostCSS plugin reports them through `result.warn()`, and a `/* ri-disable … */` comment in the entry silences them.

A Google slot writes an `@import` to `fonts.googleapis.com`. Under a strict Content Security Policy, allow `fonts.googleapis.com` in `style-src` and `fonts.gstatic.com` in `font-src`, or use local files.

## Preload

Mark a local face with `preload: true`. The [Vite plugin](vite-plugin.md) then adds 1 tag per face to the `<head>` of `index.html`, in dev and in the build:

```html
<link rel="preload" href="/fonts/Satoshi.woff2" as="font" type="font/woff2" crossorigin>
```

The tag points where Vite serves the file. Put the file in `public/` and write it as a `/` path, or use an absolute URL. A `/` path gets Vite's `base`. A relative path, or a `/` path outside `public/`, is one that Vite renames in the build: the plugin adds no tag for it and warns with `RI-1222`.

Without Vite, or when a framework renders the HTML instead of Vite, generate the tags and put them in the page yourself:

```bash
rainbowindex preload-fonts --css src/index.css > preload.html
```

The command prints each `href` as the stylesheet writes it, so a relative path must also be correct from the page.

Only local-file and raw-URL faces qualify. A Google face never produces a tag, because Google serves CSS, not the font binary. `preload` on any other kind of slot (Google, `system`, a manual stack or a reference) warns with `RI-1219` and has no effect. Neither the plugin nor the command makes network requests.

## Removed forms

These spellings do nothing. Each reads as an entry `@font` doesn't know and warns with `RI-1217`.

| Old form | Replacement |
| --- | --- |
| `@face { src: ...; }` block | `face { src: url(...); ... }` |
| `italic: <src>;` | `face { src: url(<src>); style: italic; }` |
| `from "<path>"` | `face: url(<path>);` |
| `from system` | `system` |
| `fallback: a, b;` | Fallbacks after the family, in the same value. |
| `metricsFallback` and the 4 number keys | A single `metrics:` entry. |
| `unicodeRange:` | `unicode-range:`, on the slot or inside a `face { … }` block. |
| `subset:` | Nothing. The Google css2 API takes no subset hint. |

These do nothing, and warn with the code beside each:

| Old form | Replacement | Code |
| --- | --- | --- |
| `sans: "Inter" from google { … }` | `sans { family: "Inter"; from: google; … }` | `RI-1053` |
| `face: /fonts/x.woff2;` | `face: url("/fonts/x.woff2");` | `RI-1217` |
| `face: <src> { … }` | `face { src: url(<src>); … }` | `RI-1217` |
| `@font-sans "Inter" from google;` | A slot in 1 `@font { ... }` block. | `RI-1202` |

## Gotchas

- A custom slot name falls back to the sans system stack. For a serif-like or mono-like custom slot, list explicit fallbacks.
- A slot that names a family and lists no fallbacks gets the system stack appended, so a manual stack never ships a bare family.
- Any value can wrap across lines. A declaration ends at its `;`, never at a line break, so end each one with a `;`. A declaration that runs on into the next line's own warns with `RI-1217` and is ignored.

## Diagnostic codes on this page

The 12xx range covers the font system.

| Code | Meaning |
| --- | --- |
| `RI-1035` | An invalid slot name. The slot was skipped. |
| `RI-1053` | A `{ … }` block after a slot's value, a removed form. The slot was skipped. |
| `RI-1054` | `key: initial;` in a `@font` body, a slot or a face, which take no removals. |
| `RI-1201` | Unknown face source form. The face was skipped. |
| `RI-1202` | The removed inline `@font-<slot>` form. |
| `RI-1203` | A compound style on a local face. The first keyword was used. |
| `RI-1204` | A Google slot also declares local faces. |
| `RI-1205` | The Google metadata fetch failed after 3 attempts. |
| `RI-1206` | `RI_OFFLINE` is set and no usable cache exists. |
| `RI-1207` | The metadata response is invalid or above 10 MB. |
| `RI-1208` | `RI_CACHE_DIR` is absolute. The font cache turns off for the build. |
| `RI-1209` | `RI_CACHE_DIR` has `..` segments. The font cache turns off for the build. |
| `RI-1210` | The font cache write failed. |
| `RI-1211` | `RI_FONT_CACHE_TTL` is above 30 days. It was clamped. |
| `RI-1212` | Global `fetch()` isn't available. |
| `RI-1213` | The metadata fetch passed the cap of 10 s. |
| `RI-1214` | Faces share a weight, style and `unicode-range`, or a face with no `unicode-range` follows one with its weight and style. |
| `RI-1215` | The same slot was defined twice. |
| `RI-1216` | More than 20 slots in 1 block. |
| `RI-1217` | Unknown, unsafe or malformed `@font` entry, a removed form among them. |
| `RI-1219` | `preload` or `unicode-range` on a non-local slot. |
| `RI-1220` | Invalid or partial `metrics` value. |
| `RI-1221` | A slot block with no `family:` declaration. |
| `RI-1222` | A `preload` face at a URL Vite rewrites. The plugin adds no tag. |
| `RI-1504` | `font-<number>` names a weight no loaded face provides. |

The full table is in [diagnostics.md](diagnostics.md).
