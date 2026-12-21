/**
 * What an `@font` diagnostic teaches. Two layers speak about faces: the slot
 * reader (directives/font.ts and its font-*.ts modules) and the emitter
 * (src/fonts/), which only a compile runs. No message from either spells a
 * form the RFC removed, and every face a message suggests reads back with no
 * problem.
 *
 * The case compiles whole stylesheets, so both layers speak.
 */

import { describe, expect, it } from "vitest";
import { withCode } from "../helpers/kit/diagnostics.js";
import { compileStylesheet } from "../helpers/engine/stylesheet.js";
import { entry } from "../helpers/fs/test-project.js";
import { readTheme } from "../helpers/engine/theme.js";

describe("an @font diagnostic", () => {
	it("teaches no spelling the RFC removed", async () => {
		// Messages spelled the face the pre-1.0 way — `face: <src> { … }`,
		// `face: <bare path>;` — so following the advice produced a file the
		// compiler then reported. A message teaches in two registers, so there are
		// two oracles. A backticked snippet goes back into a slot, where the
		// detector and the compiler must both read it as canonical. Unbackticked
		// prose is checked by name, because "separate @face blocks" and "the
		// italic: shorthand" name a removed form without offering a snippet to
		// feed back. The inputs reach both layers that talk about faces: the slot
		// parser in `src/directives/font.ts`, and the emitter in `src/fonts/`,
		// which only runs on a compile.
		// Odd parts are the backticked ones. A regex over the pair reads the prose
		// *between* two snippets as a third snippet, and that prose mentions faces.
		const faceSuggestions = (message: string) =>
			message.split("`").filter((part, i) => i % 2 === 1 && /\bface\b/.test(part));
		// `…` is "and more of the same" in a message: after a `/` it stands for a
		// file name, and anywhere else for further entries.
		const asCSS = (snippet: string) => snippet.replaceAll("/…", "/x.woff2").replaceAll("…", "");
		const slot = (body: string) =>
			entry(`@font {\n\tdisplay {\n\t\tfamily: "S";\n\t\t${body}\n\t}\n}`);

		const messages = (
			await Promise.all(
				[
					'src: url("/a.woff2");',
					"face: ;",
					'from: "/a.woff2";',
					// The three spellings of a compound style. They parse, so only
					// the emitter sees them.
					'style: normal italic;\n\t\tface { src: url("/a.woff2"); }',
					'face { src: url("/a.woff2"); style: normal italic; }',
					'face: url("/a.woff2");\n\t\tstyle: normal italic;',
				].map((body) => compileStylesheet(slot(body), ["font-display"])),
			)
		).flatMap((result) => result.warnings);
		// Without the emitter's own message the prose check below reads nothing
		// from `src/fonts/`.
		expect(withCode(messages, "RI-1203")).toHaveLength(3);

		// The removed forms as prose names them — docs/fonts.md's own "Removed
		// forms" table, plus the removed bare path.
		for (const message of messages) {
			const prose = message.replaceAll(/`[^`]*`/g, "`…`");
			for (const form of ["@face", "italic:", "metricsFallback", "unicodeRange", "fallback:"]) {
				expect(prose, message).not.toContain(form);
			}
		}

		const suggestions = messages.flatMap(faceSuggestions);
		expect(suggestions.length).toBeGreaterThanOrEqual(6);
		for (const suggestion of suggestions) {
			const css = slot(asCSS(suggestion));
			// Parsing is not the bar: a pre-0.5 spelling parses too, and earns an
			// RI-1217 for it.
			expect(readTheme(css).codes, suggestion).toEqual([]);
		}
	});
});
