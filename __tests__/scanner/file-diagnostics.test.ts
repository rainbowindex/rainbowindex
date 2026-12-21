/**
 * What reading a file reports, and where it goes.
 *
 * The scan reads the same text more than once by design — the whole-file scan,
 * then every collector whose context holds it — so one problem is found as
 * often as its text is read. It is still one diagnostic of the file. And the
 * diagnostics of a project scan go to the compile's own sink, the one that
 * carries the stylesheet's `ri-disable` comments, with nothing in between.
 */

import { describe, expect, test } from "vitest";
import { extractClassesFromSource } from "../../src/scanner/class-extraction.js";
import { MAX_FILE_SIZE } from "../../src/scanner/read-source.js";
import { MAX_LINE_LENGTH } from "../../src/scanner/token-grammar.js";
import { DiagnosticSink } from "../../src/sink.js";
import { pastLineLimit, readFile } from "../helpers/engine/candidates.js";
import { codesOf } from "../helpers/kit/diagnostics.js";
import { spanText } from "../helpers/kit/spans.js";
import { testProject, write } from "../helpers/fs/test-project.js";
import { scanProject } from "./project-scan.js";
import { rows } from "../helpers/kit/rows.js";

describe("a file's diagnostics", () => {
	test("a problem written twice in a file is reported at each place", () => {
		const group = "hover:{p-1 p-2}";
		const content = `<div className="${group}" /> <p className="${group}" />`;
		// The build and the editor report the same two (`readFile`): one
		// sentence said at two places is two diagnostics (`Problems`).
		const { codes, found } = readFile({ path: "/p/src/App.tsx", content });
		expect(codes).toEqual(["RI-1413", "RI-1413"]);
		expect(found.map(({ span }) => span?.[0])).toEqual([
			content.indexOf(group),
			content.lastIndexOf(group),
		]);
	});

	test("a problem read twice at one place is reported once", () => {
		// A helper call inside a class attribute is read as the attribute and as
		// the call: one place, one diagnostic.
		const group = "hover:{p-1 p-2}";
		const content = `<div className={cn("${group}")} />`;
		const { codes, found } = readFile({ path: "/p/src/App.tsx", content });
		expect(codes).toEqual(["RI-1413"]);
		expect(found[0].span?.[0]).toBe(content.indexOf(group));
	});

	describe("RI-1413's span", () => {
		const group = "hover:{p-1 p-2}";
		/** The text the RI-1413 reading `content` at `path` reports spans. */
		const groupAt = (path: string | undefined, content: string): string =>
			spanText(
				content,
				readFile({ path, content }).found.find(({ code }) => code === "RI-1413"),
			);

		describe("is the group as written in", () => {
			rows(
				{
					"an attribute": ["/p/a.html", `\n<i class="m-1 ${group} p-3"></i>`],
					"a JSX attribute": ["/p/a.tsx", `\nconst a = <i className="${group}" />;`],
					"a helper call": ["/p/a.ts", `\nconst a = ri("m-1", "${group}");`],
					"a template literal": ["/p/a.ts", `\nconst a = cn(\`\${b} ${group} p-3\`);`],
					"a safelist call": ["/p/a.ts", `\nsafelist(["${group}"]);`],
					"a Vue attribute": ["/p/a.vue", `<template>\n<i class="${group}" /></template>`],
					"a line past a dropped one": [
						"/p/a.html",
						`${pastLineLimit()}\n<i class="${group}"></i>`,
					],
					"blanked SVG geometry": ["/p/a.html", `<path d="M0 0 L1 1" />\n<i class="${group}"></i>`],
				},
				(_where, [path, content]) => {
					expect(groupAt(path, content)).toBe(group);
				},
			);
		});

		test("takes in a `!` after the group and the prefix before it", () => {
			const marked = "data-[a=b]:hover:{p-1 p-2}!";
			const content = `<i class="m-1 ${marked}"></i>`;
			expect(groupAt("/p/a.html", content)).toBe(marked);
		});

		test("covers a group too long to quote whole", () => {
			const long = `hover:{${"p-1 ".repeat(100)}p-2}`;
			const content = `<i class="${long}"></i>`;
			expect(groupAt("/p/a.html", content)).toBe(long);
		});

		test("is the one in the text handed over, with no path to name", () => {
			const content = `\nsafelist("${group}");`;
			expect(groupAt(undefined, content)).toBe(group);
		});

		test("is an offset in the file it names, in what a build reports too", () => {
			// A span with a file is an offset in that file, never in the CSS, so no
			// `ri-disable-next-line` in the stylesheet reaches it. `readFile` holds
			// the build's diagnostics, places included, to the editor's.
			const content = `\n<i class="${group}"></i>`;
			const { codes, found } = readFile({ path: "/p/a.html", content });
			expect(codes).toEqual(["RI-1413"]);
			expect(found[0].file).toBe("/p/a.html");
			expect(spanText(content, found[0])).toBe(group);
		});
	});

	test("are diagnostics made where they were found, for a caller that hands a sink", () => {
		const input = { path: "/p/src/App.tsx", content: `<div className="bg-[url('a b')] p-2" />` };
		const sink = new DiagnosticSink();
		extractClassesFromSource(input, sink);
		expect(codesOf(sink)).toEqual(["RI-1412"]);
		// The file each is about is a field: the scan that found it knew it.
		expect(sink.diagnostics.map(({ file }) => file)).toEqual(["/p/src/App.tsx"]);
		// What the sink holds is what a reading of the same file hears, whole.
		expect(sink.diagnostics).toEqual(readFile(input).found);
	});

	test("say the dropped long lines first, as the file is read", () => {
		const content = `${pastLineLimit()}\n<div className="bg-[a b]" />`;
		const { codes, warnings } = readFile({ path: "/p/src/App.tsx", content });
		expect(codes).toEqual(["RI-1411", "RI-1412"]);
		expect(warnings[0]).toContain(
			`/p/src/App.tsx: 1 line(s) longer than ${MAX_LINE_LENGTH} characters`,
		);
	});

	test("are nothing for a reading that is not a class list the author wrote", () => {
		// A documentation sentence, and a variant config's structural values.
		const { classes, found } = readFile({
			path: "/p/src/doc.md",
			content: [
				"// className: `bg-[a b] flex`",
				"cva('p-2', { variants: { size: { sm: 'text-sm' } }, defaultVariants: { size: 'bg-[c d]' } });",
			].join("\n"),
		});
		expect(found).toEqual([]);
		expect(classes.has("flex")).toBe(true);
	});
});

describe("a project scan", () => {
	test("reports into the compile's sink, whose ri-disable reaches a file it could not read", async () => {
		const root = testProject({ "package.json": "{}" }, { perTest: true });
		write(root, "src/App.tsx", `<div className="flex" />`);
		write(root, "src/Huge.tsx", `"${"x".repeat(MAX_FILE_SIZE + 1)}"`);
		const sink = new DiagnosticSink(({ code }) => code === "RI-1405");
		const silenced = await scanProject(root, [], { sink });
		expect(silenced.classes).toContain("flex");
		expect(silenced.codes).toEqual([]);

		expect((await scanProject(root)).codes).toEqual(["RI-1405"]);
	});
});
