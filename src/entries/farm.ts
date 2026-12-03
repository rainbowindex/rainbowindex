/**
 * `rainbowindex/farm` — the theme snapshot for farm builds.
 *
 * See `src/integrations/unplugin.ts` for what it does and what it does not.
 * Vite users want `rainbowindex/vite` instead, which is a superset.
 */

import { unplugin } from "../integrations/unplugin.js";

export type { RainbowIndexUnpluginOptions } from "../integrations/unplugin.js";

// Annotated with the instance's own property type rather than left to
// inference. Inferred, the declaration spells the return type out as `JsPlugin`
// from `@farmfe/core`, an optional peer of unplugin that is not installed where
// the declarations are built, so the bundled `.d.ts` named it without importing
// it: an error under `skipLibCheck: false`, and an unchecked `any` under
// `skipLibCheck: true`. Annotated, the declaration refers to unplugin's own
// type, which resolves `JsPlugin` wherever `@farmfe/core` is installed.
// esbuild, rollup, rspack and webpack need none: their plugin types come from
// packages installed where the declarations are built (devDependencies), so
// the bundled `.d.ts` imports them by name.
const farm: (typeof unplugin)["farm"] = unplugin.farm;
export default farm;
