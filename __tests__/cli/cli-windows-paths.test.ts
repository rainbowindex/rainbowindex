/**
 * The paths a generated file carries, on a platform whose separator is `\`.
 *
 * `generate-snapshot` and `generate-tokens` write a header that tells the
 * reader how to import what was just written, and an import specifier is
 * spelled with `/` on every platform — Windows included. `path.relative`
 * answers in the host's own separator, so a raw `relative()` there writes
 * `import "./src\theme.ts"`, which no bundler resolves; `displayPath` is the
 * one place that normalizes it.
 *
 * On POSIX `path.relative` cannot produce a `\`, so nothing else in the suite
 * can see the difference — this file supplies the separator instead.
 */

import { describe, expect, it, vi } from "vitest";
import { captureCommands } from "../helpers/engine/cli.js";
import { BRAND_THEME } from "../helpers/fixtures/fixture-css.js";
import { read, testProject } from "../helpers/fs/test-project.js";

// Windows in the one respect that matters. Only `relative` changes: it is the
// sole path call whose answer reaches a generated header, and the rest of the
// run still writes to the real filesystem underneath.
vi.mock("node:path", async (importOriginal) => {
	const actual = await importOriginal<typeof import("node:path")>();
	return {
		...actual,
		default: actual,
		relative: (from: string, to: string) => actual.relative(from, to).replaceAll("/", "\\"),
	};
});

const THEME = `${BRAND_THEME}@text { lg: 1.125rem, 1.5; }\n`;

const cli = captureCommands();

/** The doc comment the command writes above the module. */
function header(module: string): string {
	return module.slice(0, module.indexOf("*/") + 2);
}

describe("a generated header on a `\\`-separator platform", () => {
	it("gives generate-snapshot's import hint a specifier a bundler resolves", async () => {
		const root = testProject({ "src/app.css": THEME });
		await cli.run(root, ["generate-snapshot", "--css", "src/app.css", "-o", "src/theme.ts"]);

		const head = header(read(root, "src/theme.ts"));
		expect(head).toContain('import "./src/theme";');
		// The entry it read is named through the same helper.
		expect(head).toContain("from src/app.css.");
		expect(head).not.toContain("\\");
		expect(cli.said()).toContain("Wrote: src/theme.ts");
	});

	it("gives generate-tokens' import hint a specifier a bundler resolves", async () => {
		const root = testProject({ "src/app.css": THEME });
		await cli.run(root, ["generate-tokens", "--css", "src/app.css", "-o", "src/tokens.ts"]);

		const head = header(read(root, "src/tokens.ts"));
		expect(head).toContain('import { tokens } from "./src/tokens";');
		expect(head).toContain("from src/app.css.");
		expect(head).not.toContain("\\");
		expect(cli.said()).toContain("Wrote: src/tokens.ts");
		expect(cli.said()).toContain("Wrote: src/tokens.json");
	});
});
