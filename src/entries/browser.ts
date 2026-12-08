// `rainbowindex` in a browser bundle: the half of the package a client can
// run. The Node entry (./index.ts) publishes all of this too, and adds what
// needs Node or PostCSS — so what a client may import is written down once,
// here, and `package.json` gives this entry its own types, so a browser build
// is not told that `compileProject` exists.

import { stop } from "../diagnostics.js";

export type { CompilationContext } from "../merge/builder.js";
export {
	createCompilationContext,
	finalizeCompilationContext,
	registerColorNames,
	registerCustomFontFamilies,
	registerCustomTextSizes,
	registerCustomUtility,
} from "../merge/builder.js";
export { publishSnapshot } from "../merge/published.js";
export type { CompilationSnapshot, SerializedSnapshot } from "../merge/snapshot.js";
export { hydrateSnapshot, SNAPSHOT_FORMAT, serializeSnapshot } from "../merge/snapshot.js";
export { createRi, ri } from "../merge/index.js";
export { safelist } from "../safelist.js";
export type { ColorDefinition } from "../theme/color/colors.js";
export type { FluidConfig } from "../theme/fluid.js";
export type { TextSize } from "../theme/resolved-theme.js";

function browserEntryUnavailable(): never {
	throw stop(
		"RI-2003",
		'The default export from "rainbowindex" is the PostCSS plugin and isn\'t available in browser bundles. Use named imports such as `import { ri } from "rainbowindex"` in client code. Import the plugin only in Node.js or PostCSS.',
	);
}

export default browserEntryUnavailable;
