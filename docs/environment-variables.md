# Environment variables

These variables control debug logs, offline builds, the font cache and where documentation links point. Set one in the shell that runs the build, and leave it unset for its default:

```bash
RI_OFFLINE=1 rainbowindex "src/**/*.tsx" -o dist/styles.css
```

| Variable | Values | Default | Effect |
| --- | --- | --- | --- |
| `RI_DEBUG` | any non-empty value | off | Turn on `[RI-DEBUG]` logs: font fetch progress and fallback decisions. They print under `NODE_ENV=production` too. |
| `RI_OFFLINE` | `1` or `true` | off | Fetch nothing. The compiler loads the font cache and ignores its age, and without a usable cache it warns `[RI-1206]` and continues with defaults. `init` prints its install command instead of running it. `rainbowindex create` still runs `create vite`, which uses the network. |
| `RI_FETCH_FONTS` | `0` or `false` to disable | on | Don't fetch Google Fonts metadata. A stale cache is still loaded. Without a cache, the build continues with defaults and no warning. |
| `RI_CACHE_DIR` | a relative path | `node_modules/.cache/rainbowindex` | The font cache directory, read from the working directory. An absolute path warns `[RI-1208]` and a `..` segment warns `[RI-1209]`: either turns the cache off, and the build continues. |
| `RI_FONT_CACHE_TTL` | seconds | `604800` (7 days) | The font cache lifetime. The maximum is 30 days: a larger value is clamped to it, with `[RI-1211]` on every build that reads the font policy, meaning one with a Google slot, not only when a cache file is opened. `0` means always expired. A negative value, or one that isn't a number, is ignored and the default is used. |
| `RI_DOCS_ORIGIN` | an `http(s)` origin | `https://rainbowindex.dev` | The host every documentation URL the compiler prints is built from (`Diagnostic.url`, the `See:` line on warnings, the migration report, `init`'s next steps and `--help`). Point it at a local `www` to check a page before it ships. A value that isn't an `http(s)` URL is ignored and the default is used. |
| `NODE_ENV` | `production` | unset | Silence every dev-only message, except the `[RI-DEBUG]` lines `RI_DEBUG` asks for. The list is in [diagnostics.md](diagnostics.md). |

The font variables matter only for builds with a Google font slot. See [fonts.md](fonts.md) for when the network is touched.

A value that can't be used doesn't stop a build: it warns or is ignored, and the build goes on.

## Build offline in CI with Google fonts

Fill the cache once with network access, keep `node_modules/.cache/rainbowindex/google.json` available to the build, then run:

```bash
RI_OFFLINE=1 rainbowindex "src/**/*.tsx" -o dist/styles.css
```

Without that file, the build warns `[RI-1206]` and continues with defaults.

## Diagnostic codes on this page

| Code | Meaning |
| --- | --- |
| `RI-1206` | `RI_OFFLINE` is set and no usable cache exists. |
| `RI-1208` | `RI_CACHE_DIR` is absolute. The cache turns off for the build. |
| `RI-1209` | `RI_CACHE_DIR` has `..` segments. The cache turns off for the build. |
| `RI-1211` | `RI_FONT_CACHE_TTL` is above 30 days. Clamped. |

The full table is in [diagnostics.md](diagnostics.md).
