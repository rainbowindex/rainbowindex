/**
 * The PostCSS plugin across watched rebuilds.
 *
 * These guard a change whose failure mode is silence rather than an error:
 * generated CSS spliced into the AST by hand instead of through `prepend`. Wrong,
 * it still produces a stylesheet, just not the same one, so the assertions are on
 * the bytes.
 */

import { join } from "node:path";
import postcss from "postcss";
import { describe, expect, it } from "vitest";
import rainbowindex from "../../src/integrations/postcss/index.js";
import { runPostcss } from "../helpers/postcss.js";
import { ACTIVATE, testProject } from "../helpers/test-project.js";

const CSS = `${ACTIVATE}\n.card {\n\t@apply text-white;\n}\n\n.other {\n\tcolor: red;\n}\n`;

/** An app that uses a theme colour, so the generated tokens include that stop. */
const app = testProject({
	"src/App.tsx": `export const App = () => <div className="bg-brand-600" />;\n`,
});

/** A watched rebuild: one plugin instance, and one entry file, processed again. */
function watch(entry = "entry.css"): (css: string) => Promise<string> {
	const processor = postcss([rainbowindex({ cwd: app })]);
	const from = join(app, entry);
	return async (css) => (await processor.process(css, { from })).css;
}

describe("PostCSS plugin — generated CSS is stable across rebuilds", () => {
	it("emits identical CSS on every rebuild", async () => {
		const rebuild = watch();
		const runs = [await rebuild(CSS), await rebuild(CSS), await rebuild(CSS), await rebuild(CSS)];
		for (const run of runs) expect(run).toBe(runs[0]);
		expect(runs[0]).toContain("color: oklch(1 0 0)");
	});

	it("keeps the newline between generated and user CSS", async () => {
		// `prepend` hands the node that was first the separator its successor
		// uses. Splicing without that step glues `.card` onto the last
		// generated rule — valid CSS, unreadable output, and no error anywhere.
		const { css } = await runPostcss(CSS, { cwd: app });
		expect(css).not.toMatch(/}\.card/);
		expect(css).toMatch(/}\n+\.card/);
	});

	it("compiles a changed theme, not the one before it", async () => {
		// A theme directive is what actually moves the *generated* text — the
		// utilities come off the filesystem (the app's `bg-brand-600`) and do
		// not change with the CSS entry.
		const withHue = (hue: number) => `${ACTIVATE}@color { brand: 0.18 ${hue}; }\n`;
		const rebuild = watch();
		await rebuild(withHue(330));
		await rebuild(withHue(330));
		const css = await rebuild(withHue(120));
		expect(css).toMatch(/--color-brand-600: [^;]*119\.357/);
		expect(css).not.toContain("329.357");
	});
});
