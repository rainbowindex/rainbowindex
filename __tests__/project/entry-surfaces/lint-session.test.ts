/**
 * The lint rules' session rests on the files that decide what its imports reach
 * — the entry, and the configs its aliases were read from — and is rebuilt when
 * one changes. The setup and the history of the lookup are surfaces.ts's.
 */

import { utimesSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { getProjectTheme } from "../../../src/integrations/lint/theme.js";
import { findCSSEntry } from "../../helpers/entry-kind.js";
import { BRAND_COLOR } from "../../helpers/fixture-css.js";
import { captureConsole } from "../../helpers/console.js";
import { testProject, write } from "../../helpers/test-project.js";

// What the commands print stays out of the run, as in every suite here.
captureConsole();

let root: string;

beforeEach(() => {
	root = testProject({}, { perTest: true });
});

describe("the lint session rests on the files that decide what its imports reach", () => {
	// The barrel reads its tokens through `@`, and which file that is is decided
	// by tsconfig.json or rainbowindex.json — not by any stylesheet. Remapped
	// while a linter stays up, the entry and every file it imports keep their
	// mtimes, and the session built from the old mapping was handed back.
	const ALIASED = '@import "@/tokens.css";\n';

	/** A later mtime than any write in this test could give it. */
	function touch(rel: string, content: string): void {
		write(root, rel, content);
		const later = new Date(Date.now() + 60_000);
		utimesSync(join(root, rel), later, later);
	}

	beforeEach(() => {
		write(root, "src/index.css", ALIASED);
		write(root, "src/brand/tokens.css", BRAND_COLOR);
		write(root, "src/zebra/tokens.css", "@color {\n\tzebra: 0.2 30;\n}\n");
	});

	const paths = (to: string) =>
		`{ "compilerOptions": { "paths": { "@/*": ["./src/${to}/*"] } } }\n`;

	it.each([
		["tsconfig.json `paths`", "tsconfig.json", paths, {}],
		[
			"a tsconfig.json it extends",
			"tsconfig.base.json",
			paths,
			{ "tsconfig.json": '{ "extends": "./tsconfig.base.json" }\n' },
		],
		[
			"rainbowindex.json `aliases`",
			"rainbowindex.json",
			(to: string) => `{ "aliases": { "@": "src/${to}" } }\n`,
			{},
		],
	])(
		"remapped in %s, the session is read again",
		(_where, file, mapping, beside: Record<string, string>) => {
			for (const [path, content] of Object.entries(beside)) write(root, path, content);
			write(root, file, mapping("brand"));
			const before = getProjectTheme({ cwd: root });
			expect(findCSSEntry(root)).toBe(join(root, "src/index.css"));
			expect(before?.inspector.validate("bg-brand-500")).toEqual({ ok: true });
			expect(getProjectTheme({ cwd: root }), "kept while nothing changed").toBe(before);

			touch(file, mapping("zebra"));
			const after = getProjectTheme({ cwd: root });
			expect(findCSSEntry(root)).toBe(join(root, "src/index.css"));
			expect(after?.inspector.validate("bg-zebra-500")).toEqual({ ok: true });
			expect(after?.inspector.validate("bg-brand-500").ok).not.toBe(true);
		},
	);

	it("a tsconfig.json written nearer the entry than the one it read is a change too", () => {
		write(
			root,
			"tsconfig.json",
			'{ "compilerOptions": { "paths": { "@/*": ["./src/brand/*"] } } }\n',
		);
		expect(getProjectTheme({ cwd: root })?.inspector.validate("bg-brand-500")).toEqual({
			ok: true,
		});

		touch("src/tsconfig.json", '{ "compilerOptions": { "paths": { "@/*": ["./zebra/*"] } } }\n');
		const after = getProjectTheme({ cwd: root });
		expect(after?.inspector.validate("bg-zebra-500")).toEqual({ ok: true });
	});
});

describe("the walk the lint rules keep rests on the configs its aliases were read from", () => {
	it("declaring an alias moves the entry at once, though no stylesheet changed", () => {
		// Off the candidate paths, so only the walk finds either.
		write(root, "lib/ui/app.css", '@import "@/tokens.css";\n.app {\n\tcolor: red;\n}\n');
		write(root, "lib/ui/tokens.css", BRAND_COLOR);
		// Nothing declares `@`, so the stylesheet importing through it only
		// guesses, and the token file is the entry — asked twice, walked once.
		expect(findCSSEntry(root)).toBe(join(root, "lib/ui/tokens.css"));
		expect(findCSSEntry(root)).toBe(join(root, "lib/ui/tokens.css"));

		write(root, "tsconfig.json", '{ "compilerOptions": { "paths": { "@/*": ["./lib/ui/*"] } } }\n');
		expect(findCSSEntry(root), "the stylesheet reaches the tokens now").toBe(
			join(root, "lib/ui/app.css"),
		);
	});
});
