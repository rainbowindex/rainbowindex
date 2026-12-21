/**
 * The lint rules' session rests on the files that decide what its imports reach
 * — the entry, and the configs its aliases were read from — and is rebuilt when
 * one changes.
 */

import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { captureConsole } from "../../helpers/kit/console.js";
import { findCSSEntry } from "../../helpers/engine/entry.js";
import { BRAND_COLOR } from "../../helpers/fixtures/fixture-css.js";
import { rewrite, write } from "../../helpers/fs/test-project.js";
import { json, tsconfigPaths } from "../../helpers/fixtures/fixture-configs.js";
import { expectAnswers, projectSuite } from "./surfaces.js";

// What the lint rules print for themselves stays out of the run.
captureConsole();

const { root, lintSession } = projectSuite();

describe("the lint session rests on the files that decide what its imports reach", () => {
	// The barrel reads its tokens through `@`, and which file that is is decided
	// by tsconfig.json or rainbowindex.json — not by any stylesheet. Remapped
	// while a linter stays up, the entry and every file it imports keep their
	// mtimes, and the session built from the old mapping was handed back.
	const ALIASED = '@import "@/tokens.css";\n';

	beforeEach(() => {
		write(root(), "src/index.css", ALIASED);
		write(root(), "src/brand/tokens.css", BRAND_COLOR);
		write(root(), "src/zebra/tokens.css", "@color {\n\tzebra: 0.2 30;\n}\n");
	});

	const paths = (to: string) => tsconfigPaths({ "@/*": [`./src/${to}/*`] });

	it.each([
		["tsconfig.json `paths`", "tsconfig.json", paths, {}],
		[
			"a tsconfig.json it extends",
			"tsconfig.base.json",
			paths,
			{ "tsconfig.json": json({ extends: "./tsconfig.base.json" }) },
		],
		[
			"rainbowindex.json `aliases`",
			"rainbowindex.json",
			(to: string) => json({ aliases: { "@": `src/${to}` } }),
			{},
		],
	])(
		"remapped in %s, the session is read again",
		(_where, file, mapping, beside: Record<string, string>) => {
			for (const [path, content] of Object.entries(beside)) write(root(), path, content);
			write(root(), file, mapping("brand"));
			const before = lintSession();
			expect(findCSSEntry(root())).toBe(join(root(), "src/index.css"));
			expectAnswers(before, "bg-brand-500");
			expect(lintSession(), "kept while nothing changed").toBe(before);

			rewrite(root(), file, mapping("zebra"));
			const after = lintSession();
			expect(findCSSEntry(root())).toBe(join(root(), "src/index.css"));
			expectAnswers(after, "bg-zebra-500");
			expect(after.inspector.validate("bg-brand-500").ok).not.toBe(true);
		},
	);

	it("a tsconfig.json written nearer the entry than the one it read is a change too", () => {
		write(root(), "tsconfig.json", paths("brand"));
		expectAnswers(lintSession(), "bg-brand-500");

		rewrite(root(), "src/tsconfig.json", tsconfigPaths({ "@/*": ["./zebra/*"] }));
		expectAnswers(lintSession(), "bg-zebra-500");
	});
});

describe("the walk the lint rules keep rests on the configs its aliases were read from", () => {
	it("declaring an alias moves the entry at once, though no stylesheet changed", () => {
		// Off the candidate paths, so only the walk finds either.
		write(root(), "lib/ui/app.css", '@import "@/tokens.css";\n.app {\n\tcolor: red;\n}\n');
		write(root(), "lib/ui/tokens.css", BRAND_COLOR);
		// Nothing declares `@`, so the stylesheet importing through it only
		// guesses, and the token file is the entry — asked twice, walked once.
		expect(findCSSEntry(root())).toBe(join(root(), "lib/ui/tokens.css"));
		expect(findCSSEntry(root())).toBe(join(root(), "lib/ui/tokens.css"));

		write(root(), "tsconfig.json", tsconfigPaths({ "@/*": ["./lib/ui/*"] }));
		expect(findCSSEntry(root()), "the stylesheet reaches the tokens now").toBe(
			join(root(), "lib/ui/app.css"),
		);
	});
});
