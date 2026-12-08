/**
 * One diagnostic (src/diagnostics.ts): its code read off a message, the page it
 * links to and the origin that page is served from, its severity, and the
 * record the constructor builds. Where an analysis's diagnostics point is
 * compile/analyze-sink.test.ts's, and what every surface carries them in
 * core/diagnostics-api.test.ts's.
 */

import { describe, expect, test } from "vitest";
import {
	DEFAULT_DOCS_ORIGIN,
	DiagnosticError,
	diagnostic,
	diagnosticUrl,
	docsUrl,
	severityForCode,
	stop,
} from "../../src/diagnostics.js";
import { warningCode } from "../../src/editor/compat.js";
import { freshImport } from "../helpers/modules.js";

/**
 * `RI_DOCS_ORIGIN` is read once, at module load, so each case needs its own
 * module instance — which is also the honest shape of the thing: a process
 * cannot change where its documentation lives halfway through a build.
 *
 * The rejection cases are the ones worth pinning. A bad origin does not throw
 * anywhere; it is silently woven into every warning the build emits and into
 * the `Diagnostic.url` an editor turns into a link, so nothing fails until
 * somebody clicks one.
 */
describe("RI_DOCS_ORIGIN", () => {
	async function urlWith(origin: string | undefined): Promise<string | null> {
		const mod = await freshImport(() => import("../../src/diagnostics.js"), {
			env: { RI_DOCS_ORIGIN: origin },
		});
		return mod.diagnosticUrl("RI-1106");
	}

	test("unset keeps the published origin", async () => {
		expect(await urlWith(undefined)).toBe("https://rainbowindex.dev/d/RI-1106");
		expect(DEFAULT_DOCS_ORIGIN).toBe("https://rainbowindex.dev");
	});

	test("an http(s) origin replaces it", async () => {
		expect(await urlWith("http://localhost:5173")).toBe("http://localhost:5173/d/RI-1106");
		expect(await urlWith("https://preview.example.com")).toBe(
			"https://preview.example.com/d/RI-1106",
		);
	});

	test("trailing slashes are stripped, not doubled into the path", async () => {
		expect(await urlWith("http://localhost:5173///")).toBe("http://localhost:5173/d/RI-1106");
	});

	test("a value that is not an http(s) URL is ignored", async () => {
		// The mistake this knob invites: `localhost:5173` parses as a URL whose
		// protocol is `localhost:`, so a bare-scheme check would let it through
		// and every link would be unclickable.
		for (const bad of ["localhost:5173", "rainbowindex.dev", "ftp://example.com", "   ", ""]) {
			expect(await urlWith(bad)).toBe("https://rainbowindex.dev/d/RI-1106");
		}
	});
});

describe("diagnostic primitives", () => {
	test("warningCode parses the RI prefix", () => {
		expect(warningCode("[RI-1012] whatever")).toBe("RI-1012");
		expect(warningCode("no code here")).toBeNull();
	});

	test("carries the page for its code", () => {
		expect(diagnosticUrl("RI-1106")).toBe("https://rainbowindex.dev/d/RI-1106");
	});

	test("links a documentation page by its name, and a section of it by its anchor", () => {
		expect(docsUrl("theming")).toBe("https://rainbowindex.dev/docs/theming.md");
		expect(docsUrl("migrating", "differences-to-expect")).toBe(
			"https://rainbowindex.dev/docs/migrating.md#differences-to-expect",
		);
	});

	test("stop() throws the diagnostic, with the error it is made from as its cause", () => {
		const failed = new Error("EISDIR");
		const caused = stop("RI-1627", "couldn't be written", { cause: failed });
		expect(caused).toBeInstanceOf(DiagnosticError);
		expect(caused.cause).toBe(failed);
		expect(caused.diagnostic).toEqual(diagnostic("RI-1627", "couldn't be written"));
		// No cause named, no `cause` key, as an Error made without options.
		expect("cause" in stop("RI-1627", "couldn't be written", { span: [0, 1] })).toBe(false);
	});

	test("severity follows the documented code ranges", () => {
		expect(severityForCode("RI-0001")).toBe("error");
		expect(severityForCode("RI-2006")).toBe("error");
		expect(severityForCode("RI-1012")).toBe("warning");
		expect(severityForCode("RI-1604")).toBe("warning");
	});

	test("diagnostic() prints the message from its code, and reads nothing back out of it", () => {
		const made = diagnostic("RI-2001", "unknown token", { span: [3, 9], file: "src/App.tsx" });
		expect(made).toEqual({
			code: "RI-2001",
			severity: "error",
			message: "[RI-2001] src/App.tsx: unknown token",
			span: [3, 9],
			url: "https://rainbowindex.dev/d/RI-2001",
			file: "src/App.tsx",
		});
		// No file known, no `file` key at all.
		expect("file" in diagnostic("RI-1101", "bad color")).toBe(false);
	});

	test("carries its span as one [start, end] pair, or null", () => {
		const span: [number, number] = [3, 9];
		const made = diagnostic("RI-1101", "bad color", { span });
		expect(made.span).toEqual([3, 9]);
		// Its own pair: the array the emitter held can change without moving it.
		span[0] = 0;
		expect(made.span).toEqual([3, 9]);
		expect(diagnostic("RI-1101", "bad color").span).toBeNull();
	});

	test("names the file it is about as a field, and prints it once, ahead of the sentence", () => {
		const made = diagnostic("RI-1411", "2 line(s) were skipped.", { file: "/p/src/App.tsx" });
		expect(made.file).toBe("/p/src/App.tsx");
		expect(made.message).toBe("[RI-1411] /p/src/App.tsx: 2 line(s) were skipped.");
		// No file known, no `file` key and no prefix: never a placeholder name.
		const unnamed = diagnostic("RI-1411", "2 line(s) were skipped.", { file: undefined });
		expect("file" in unnamed).toBe(false);
		expect(unnamed.message).toBe("[RI-1411] 2 line(s) were skipped.");
	});
});
