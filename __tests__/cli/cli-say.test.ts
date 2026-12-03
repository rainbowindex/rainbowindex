/**
 * The CLI's one output edge for a diagnostic: every command that prints one
 * prints it once, on stderr, with the page that explains its code once.
 */

import { describe, expect, it, vi } from "vitest";
import { printFailure, reported, terminal } from "../../src/cli/say.js";
import { DiagnosticError, diagnostic, diagnosticUrl, stop } from "../../src/diagnostics.js";
import { escapeRegExp } from "../../src/text.js";
import { CRASH_BANNER } from "./cli-kit.js";
import { captureConsole } from "../helpers/console.js";

const { errors } = captureConsole();

describe("terminal", () => {
	it("says each message once, and each code's page once, under its first message", () => {
		const report = terminal();
		const first = diagnostic("RI-1603", "No utility classes were found.");
		report.report(first);
		report.report(diagnostic("RI-1603", "Another sentence of the same code."));
		report.report(first);
		report.report(diagnostic("RI-1009", "@apply is only supported via the PostCSS plugin."));
		expect(errors).toEqual([
			"[RI-1603] No utility classes were found.",
			`  ${diagnosticUrl("RI-1603")}`,
			"[RI-1603] Another sentence of the same code.",
			"[RI-1009] @apply is only supported via the PostCSS plugin.",
			`  ${diagnosticUrl("RI-1009")}`,
		]);
	});

	it("starts afresh for each run, and sets every line in by the indent", () => {
		const said = diagnostic("RI-1404", "Skipped a line.");
		terminal("  ").report(said);
		terminal("  ").report(said);
		expect(errors).toEqual([
			"  [RI-1404] Skipped a line.",
			`    ${diagnosticUrl("RI-1404")}`,
			"  [RI-1404] Skipped a line.",
			`    ${diagnosticUrl("RI-1404")}`,
		]);
	});
});

describe("plan lines", () => {
	it("say a diagnostic the same in both tenses, and carry it", () => {
		const found = diagnostic("RI-1604", "src/x.ts was kept as src/x.ts.bak.");
		expect(reported(found)).toEqual({ diagnostic: found });
	});
});

/** The line a bug opens with, ahead of what was thrown. */
const INTERNAL = new RegExp(`^${escapeRegExp(CRASH_BANNER)} `);

describe("printFailure", () => {
	it("says a stop with its page, and answers exit code 1", () => {
		const stop = new DiagnosticError(diagnostic("RI-1623", "This isn't a Vite project."));
		expect(stop.message).toBe("[RI-1623] This isn't a Vite project.");
		expect(printFailure(stop)).toBe(1);
		expect(errors).toEqual([stop.message, `  ${diagnosticUrl("RI-1623")}`]);
	});

	it("says anything else as a bug, with what was thrown and its stack, and answers 70", () => {
		const crash = new TypeError("scan blew up");
		expect(printFailure(crash)).toBe(70);
		expect(printFailure("plain string failure")).toBe(70);
		expect(errors).toEqual([
			expect.stringMatching(new RegExp(`${INTERNAL.source}TypeError: scan blew up$`)),
			expect.stringMatching(new RegExp(`${INTERNAL.source}plain string failure$`)),
		]);
		// Handed over whole, so the console prints its stack.
		expect(vi.mocked(console.error).mock.calls[0]?.[1]).toBe(crash);
	});

	it("links a coded error thrown outside the CLI", () => {
		const coded = stop("RI-1613", "could not be read.", { file: "rainbowindex.json" });
		expect(printFailure(coded)).toBe(1);
		expect(errors).toEqual([
			"[RI-1613] rainbowindex.json: could not be read.",
			`  ${diagnosticUrl("RI-1613")}`,
		]);
	});

	it("says what the system refused as a stop, with what it said, and answers 1", () => {
		const refused = Object.assign(new Error("EACCES: permission denied, open '/app/a.css'"), {
			code: "EACCES",
			syscall: "open",
		});
		expect(printFailure(refused)).toBe(1);
		expect(errors).toEqual([
			"[RI-1627] EACCES: permission denied, open '/app/a.css'",
			`  ${diagnosticUrl("RI-1627")}`,
		]);
	});

	it("says a Node error no system call raised as the bug it is, its code aside", () => {
		const misuse = Object.assign(new TypeError("The path argument must be a string"), {
			code: "ERR_INVALID_ARG_TYPE",
		});
		expect(printFailure(misuse)).toBe(70);
	});

	it("reads no code out of an error's text: only a diagnostic carries one", () => {
		expect(printFailure(new Error("[RI-1613] rainbowindex.json could not be read."))).toBe(70);
		expect(errors).toEqual([
			expect.stringMatching(
				new RegExp(
					`${INTERNAL.source}Error: \\[RI-1613\\] rainbowindex\\.json could not be read\\.$`,
				),
			),
		]);
	});
});
