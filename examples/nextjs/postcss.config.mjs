// Next.js has no Vite, so the PostCSS plugin is the integration that compiles
// the stylesheet: it finds the CSS entry, scans your sources, and expands
// `@apply`.
//
// The instance form, which Turbopack's config loader `import()`s correctly.
// Next's *webpack* CSS pipeline wants a plugin named as a string and then
// `require()`s it, which hands PostCSS this package's ES module namespace
// rather than its default export — see docs/class-merge.md.
import rainbowindex from "rainbowindex";

export default { plugins: [rainbowindex()] };
