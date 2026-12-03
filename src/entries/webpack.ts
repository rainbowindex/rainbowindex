/**
 * `rainbowindex/webpack` — the theme snapshot for webpack builds.
 *
 * See `src/integrations/unplugin.ts` for what it does and what it does not.
 * Vite users want `rainbowindex/vite` instead, which is a superset.
 */

import { unplugin } from "../integrations/unplugin.js";

export type { RainbowIndexUnpluginOptions } from "../integrations/unplugin.js";
export default unplugin.webpack;
