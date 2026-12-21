/**
 * `rainbowindex preload-fonts` (src/cli/preload-fonts.ts): the preload links
 * of the theme's faces, for a host that writes its own `<head>`. Which faces a
 * theme preloads is the font suites' (__tests__/fonts).
 */

import { describe, expect, it } from "vitest";
import { captureCommands } from "../helpers/engine/cli.js";
import { entry, testProject } from "../helpers/fs/test-project.js";

const cli = captureCommands();

/** Run `rainbowindex preload-fonts --css src/app.css` on a project whose entry holds `css`. */
const preload = (css: string) =>
	cli.run(testProject({ "src/app.css": entry(css) }), ["preload-fonts", "--css", "src/app.css"]);

describe("preloadFonts", () => {
	it("prints one escaped link per preloadable face", async () => {
		await preload(
			'@font {\n\tdisplay {\n\t\tfamily: "Satoshi";\n\t\tpreload: true;\n\t\tface: url("/fonts/Satoshi.woff2?v=1&x=2");\n\t}\n}\n',
		);
		expect(cli.logs).toHaveLength(1);
		expect(cli.logs[0]).toContain('href="/fonts/Satoshi.woff2?v=1&amp;x=2"');
		expect(cli.logs[0]).toContain('as="font" type="font/woff2" crossorigin');
	});

	it("says so when nothing qualifies", async () => {
		await preload("@font {\n\tsans: system;\n}\n");
		// Stdout is what `preload-fonts > preload.html` redirects: only tags go there.
		expect(cli.logs).toEqual([]);
		expect(cli.errors).toEqual(["[rainbowindex] No font preload links to generate."]);
	});
});
