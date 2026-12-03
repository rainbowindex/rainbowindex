import { workspaceRoot } from "./workspace-root.mjs";

/**
 * No plugin here.
 *
 * `rainbowindex/webpack` publishes the theme into a client bundle for every
 * other webpack project. Next 16 builds with **Turbopack** by default, and
 * Turbopack has no JavaScript plugin API for anything to hook into — so this
 * example takes the `generate-snapshot` route instead, which is what a Next
 * user on the default builder actually needs. See docs/class-merge.md.
 *
 * The two settings below are this workspace's, for its pnpm store (see
 * `workspace-root.mjs`). A project of your own can export `{}`.
 *
 * @type {import("next").NextConfig}
 */
export default {
	turbopack: { root: workspaceRoot },
	outputFileTracingRoot: workspaceRoot,
};
