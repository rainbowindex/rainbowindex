/**
 * What `migration-report.md` says beside the migration itself
 * (migrate/report.ts): what a migrated theme holds once the preset import is
 * gone, read from the theme's own defaults, and the standing differences, which
 * it links rather than lists.
 */

import { describe, expect, test } from "vitest";
import { docsUrl } from "../../src/diagnostics.js";
import { detectTailwind } from "../../src/migrate/detect.js";
import { SHIPPED_SCALES } from "../../src/migrate/preset-scales.js";
import { buildReport } from "../../src/migrate/report.js";
import { migrate } from "./helpers.js";

/** The report of migrating `css`, with no source checked. */
function reportOf(css: string): string {
	return buildReport({
		entry: "src/app.css",
		detection: detectTailwind({ css }),
		result: migrate(css),
		check: { presetResolved: true, rejected: new Map(), scanned: 0, files: 0 },
	});
}

/** The report's section under `## heading`, up to the next one. */
function section(report: string, heading: string): string {
	const start = report.indexOf(`## ${heading}\n`);
	if (start === -1) throw new Error(`The report has no "${heading}" section.`);
	const next = report.indexOf("\n## ", start + 1);
	return report.slice(start, next === -1 ? undefined : next);
}

describe("differences to expect", () => {
	test("names every token Rainbow Index ships without the preset, by its directive", () => {
		const differences = section(
			reportOf("@theme { --color-brand: red; }"),
			"Differences to expect",
		);
		expect(SHIPPED_SCALES.size).toBeGreaterThan(0);
		for (const [directive, tokens] of SHIPPED_SCALES) {
			expect(differences).toContain(
				`the \`@${directive}\` tokens ${tokens.map((token) => `\`${token}\``).join(", ")}`,
			);
		}
	});

	test("links the standing differences rather than listing them", () => {
		const differences = section(reportOf("@theme {}"), "Differences to expect");
		expect(differences).toContain(docsUrl("migrating", "differences-to-expect"));
		expect(differences).not.toMatch(/^- /m);
	});
});
