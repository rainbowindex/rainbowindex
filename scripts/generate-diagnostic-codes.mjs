// @ts-check

/**
 * Regenerates `src/diagnostic-codes.generated.ts` — `RiCode`, every code the compiler
 * can emit — from the table in `docs/diagnostics.md`, which is where a code is
 * named and explained, with the two sets of codes the page says the warning
 * stream never carries: `DevOnlyCode`, said on the console alone, and
 * `UNSILENCEABLE_CODES`, which no comment reaches. The page is read by
 * lib/diagnostics-reference.mjs.
 *
 * `diagnostic(code, …)` (src/diagnostics.ts) takes only a code `RiCode`
 * lists, so `tsc` refuses a code the table has no row for, and the link a
 * diagnostic carries cannot lead to a page that does not exist. A row the table
 * marks Reserved or Retired names a number nothing emits, and is left out. A
 * code added to the table is a code of the type once this runs, and
 * `__tests__/core/generated.test.ts` fails until it has.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devOnlyCodes, diagnosticRows, unsilenceableCodes } from "./lib/diagnostics-reference.mjs";
import { command, moduleDoc } from "./lib/generated.mjs";
import { ROOT } from "./lib/repo.mjs";

const DOC_PATH = join(ROOT, "docs/diagnostics.md");

/**
 * The module: one union member per line, then the console's codes, then the
 * codes no comment reaches.
 *
 * @param {readonly string[]} codes
 * @param {readonly string[]} devOnly
 * @param {readonly string[]} unsilenceable
 * @returns {string}
 */
function renderDiagnosticCodes(codes, devOnly, unsilenceable) {
	return [
		...moduleDoc(import.meta.url, {
			lead: [
				"Every code the compiler can emit: the rows of docs/diagnostics.md, less the",
				"ones it marks Reserved or Retired. `diagnostic()` (diagnostics.ts) takes one,",
				"so a code without a row — and so without the page its link leads to — does",
				"not compile.",
			],
			why: "a code is added to the table, and this follows.",
		}),
		"export type RiCode =",
		...codes.map((code, i) => `\t| ${JSON.stringify(code)}${i === codes.length - 1 ? ";" : ""}`),
		"",
		"/**",
		" * The codes said on the console and nowhere else, as the reference's",
		' * "Dev-only messages" bullet lists them: what the console channel takes',
		" * (report.ts, `DEV_CONSOLE`), so a code reported there that the reference",
		" * does not call dev-only does not compile.",
		" */",
		`export type DevOnlyCode = ${devOnly.map((code) => JSON.stringify(code)).join(" | ")};`,
		"",
		"/**",
		" * The codes no `ri-disable` comment reaches, as the reference's \"Comments",
		" * don't reach these either\" list names them: the ones that throw, the",
		" * console's, what the entry lookup finds and what a command or a plugin says",
		" * outside the compile. None enters the warning stream a comment filters, so",
		" * an editor offers no comment for one. A code the list names for one case",
		" * only is not here.",
		" */",
		"export const UNSILENCEABLE_CODES: readonly RiCode[] = [",
		...unsilenceable.map((code) => `\t${JSON.stringify(code)},`),
		"];",
		"",
	].join("\n");
}

/**
 * The module, as path → source.
 *
 * @returns {Map<string, string>}
 */
export function generate() {
	const markdown = readFileSync(DOC_PATH, "utf8");
	const codes = diagnosticRows(markdown)
		.filter((row) => row.emitted)
		.map((row) => row.code);
	return new Map([
		[
			"src/diagnostic-codes.generated.ts",
			renderDiagnosticCodes(codes, devOnlyCodes(markdown), unsilenceableCodes(markdown)),
		],
	]);
}

await command(import.meta.url, generate);
