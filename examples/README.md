# Examples

Five real apps, one per integration path, each declaring the same theme so they
can be diffed against each other, plus a two-package pair that proves the
design-system preset protocol. CI builds all of them on every change to
`src/` or `examples/`, which is the point: a framework integration breaks in
ways the unit suite cannot see. Then [`verify.mjs`](verify.mjs) reads each
app's built stylesheet for the classes only its framework's path puts there,
because a scan that misses a framework's source directory still builds — an
empty stylesheet is valid CSS. For an app that calls `ri()` in client code, it
also reads the theme snapshot out of the client bundle and runs the app's
merges against it, because a bundle with no theme still runs: `ri()` guesses,
and a guess can drop a class.

| Example | Integration | What it shows |
| --- | --- | --- |
| [`vite-react`](vite-react) | Vite plugin | The shortest path, plus a `recipe()` button. Also why `` `bg-brand-${stop}` `` does not work. |
| [`react-router`](react-router) | Vite plugin | `ri()` where it earns its keep — an active nav link overriding a base class. |
| [`sveltekit`](sveltekit) | Vite plugin | `class:` directives, and `ri()` in a `$derived`. |
| [`astro`](astro) | Vite plugin | Classes declared in `.astro` frontmatter, not just markup. |
| [`nextjs`](nextjs) | PostCSS plugin | No Vite: `@source` for `app/`, and the generated snapshot for client `ri()`. |
| [`design-system-package`](design-system-package) | — | A publishable token package: `exports["./rainbow.css"]` and `safelistSources`. |
| [`design-system-consumer`](design-system-consumer) | CLI | Installs it in two lines; `verify.mjs` fails if either half of the protocol breaks. |

Read [docs/frameworks.md](../docs/frameworks.md) for the copy-pasteable version
of each.

## Running one

From the repository root:

```bash
pnpm build                                              # the examples need dist/
pnpm --filter @rainbowindex-example/vite-react run dev
```

Or build them all at once and check what they built, which is what CI does:

```bash
pnpm examples:build
node examples/verify.mjs                                # or name the apps to check
```

`examples:build` also runs `tsc` in `vite-react`, `react-router` and `sveltekit`,
and `next build` type-checks `nextjs`, so the examples use the public types from a
consumer's position. `tsc` does not read `.svelte` files: in `sveltekit` it checks
`vite.config.ts`. Nothing type-checks `astro`. `astro build` does not, and
`astro check` needs `@astrojs/check`, a dependency the example does not take on:
its only TypeScript is one string constant in its frontmatter.

## This workspace's pnpm store

This repository sets `enableGlobalVirtualStore` in `pnpm-workspace.yaml`, so on a
developer's machine pnpm links each dependency from the user's own store,
outside the workspace. A plain install, which is what CI does, keeps them inside
it. Two examples carry a setting for that and for nothing else, and a project of
your own leaves both out:

- `nextjs`: `workspace-root.mjs` and the two keys `next.config.mjs` sets from it,
  `turbopack.root` and `outputFileTracingRoot`. Turbopack resolves nothing
  outside its root, so the root has to hold both the workspace and `next`.
- `react-router`: `preserveSymlinks` in `tsconfig.json`. From `react-router`'s
  real path in the store, its types cannot see `@types/react`.

## They are not published

Each example is `private`, lives outside the root package's `files` list, and is
named `@rainbowindex-example/*` so it can never be mistaken for a shipped
package. They depend on `rainbowindex` as `workspace:*`, so they always build
against the working tree rather than a release.
