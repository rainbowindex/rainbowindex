/**
 * `docs/diagnostics.md` held to the code, the parity CLAUDE.md names as an
 * invariant: every diagnostic code `src/` emits appears there.
 *
 * Its table of `RI-NNNN` codes, which the site builds a page per code from, is
 * held against every code `src/` writes, read in code, never comments: a doc
 * comment that names a code is not the compiler emitting it. Its dev-only list
 * needs no test: the `RiCode` generator turns it into `DevOnlyCode`, which the
 * console channel takes (report.ts, `DEV_CONSOLE`), so a code reported there,
 * or handed on to a function that says it, that the list lacks does not
 * compile. The count of codes the other pages quote is docs-figures.test.ts'.
 */

import { describe, expect, it } from "vitest";
import { diagnosticRows } from "../../scripts/lib/diagnostics-reference.mjs";
import { severityForCode } from "../../src/diagnostics.js";
import { literalsOf } from "../helpers/checkout/module-source.js";
import { holdKnown } from "../helpers/checkout/policy.js";
import { readRepoFile, sourceFiles } from "../helpers/checkout/repo.js";

const DIAGNOSTICS = readRepoFile("docs/diagnostics.md");

describe("docs/diagnostics.md publishes every RI-NNNN code, and only those", () => {
	/**
	 * Every code `src/` writes: in a string, a template or a literal type,
	 * whether it is handed to `diagnostic()`, carried by a union of codes, or
	 * written into a message as `[RI-NNNN]`. A code no string spells cannot be
	 * emitted; a comment spells nothing. The `RiCode` union is left out: it is
	 * generated from the very table these tests hold `src/` to, so it would make
	 * every row look emitted.
	 */
	const emitted = new Set(
		sourceFiles()
			.filter((path) => path !== "src/diagnostic-codes.generated.ts")
			.flatMap((path) => literalsOf(readRepoFile(path), path))
			.flatMap(({ text }) => text.match(/\bRI-\d{4}(?!\d)/g) ?? []),
	);
	/**
	 * The table, which is also the source the site generates a page per code
	 * from and the `RiCode` union is generated from. A row marked Reserved or
	 * Retired keeps its page and names a number nothing emits; the table says
	 * which, so nothing here has to.
	 */
	const rows = diagnosticRows(DIAGNOSTICS);
	const live = new Set(rows.filter((row) => row.emitted).map((row) => row.code));

	it("reads codes from what code writes", () => {
		// A reader that found nothing would pass both rules below. The variant
		// expander hands RI-1407 to `diagnostic()` as a string; that a comment
		// spells nothing is the reader's own suite's (helpers/checkout/module-source.ts).
		holdKnown(emitted, ["RI-1407"]);
	});

	it("refuses a range heading it cannot read, rather than filing its rows under the one before", () => {
		// The site's per-code pages and `RiCode` take a row's section from the
		// last heading read: a heading spelled with another dash read as none,
		// and every 12xx row became a 11xx one.
		expect(DIAGNOSTICS).toContain("\n## 12xx · Fonts\n");
		expect(() => diagnosticRows(DIAGNOSTICS.replace("## 12xx · Fonts", "## 12xx — Fonts"))).toThrow(
			'the heading "## 12xx — Fonts" is not `## NNxx · Subsystem`',
		);
	});

	// `docs/diagnostics.md` is what the site generates `/d/RI-NNNN` from, and
	// the compiler hands that URL to editors as a clickable code and to the
	// CLI as a printed line. A code that never reaches this table still
	// compiles, still warns, and still offers a link — to a 404. Nothing in the
	// build fails; the failure is in someone else's editor. A code whose row is
	// marked Reserved or Retired is one the compiler promised never to emit.
	it("every code src/ writes has a live row on the site", () => {
		const unpublished = [...emitted].filter((code) => !live.has(code)).sort();
		expect(unpublished).toEqual([]);
	});

	it("every live row on the site is a code src/ writes", () => {
		// The mirror: a live row for a code nothing writes is a page answering a
		// question the compiler stopped asking, which reads as current because it
		// is served. Mark the row Retired instead, so the old link still lands.
		const orphaned = [...live].filter((code) => !emitted.has(code)).sort();
		expect(orphaned).toEqual([]);
	});

	it("states the severity rule the compiler applies", () => {
		// The reference states the rule in its preamble, and the site's page per
		// code takes severity from the compiler: the two have to name the same
		// ranges, or a page contradicts the reference it links to.
		const sentence = /^- Severity comes from the range: ([^,]+) are errors/m.exec(DIAGNOSTICS);
		const ranges = new Set(
			[...(sentence?.[1] ?? "").matchAll(/RI-\dxxx/g)].map(([range]) => range),
		);
		const disagree = rows
			.filter(
				({ code }) =>
					(ranges.has(`${code.slice(0, 4)}xxx`) ? "error" : "warning") !== severityForCode(code),
			)
			.map(({ code }) => code);
		holdKnown(ranges, ["RI-0xxx", "RI-2xxx"]);
		expect(disagree).toEqual([]);
	});
});
