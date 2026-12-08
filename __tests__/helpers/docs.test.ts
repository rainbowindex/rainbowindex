import { describe, expect, it } from "vitest";
import { anchorsOf, linksOf } from "./docs.js";

describe("linksOf", () => {
	const page = [
		"# Title",
		"See [the CLI](cli.md#options) and ![logo](./logo.svg).",
		'<a href="https://example.com">x</a> [up](../README.md)',
	].join("\n");

	it("lists each `[label](target)` with its line, in page order", () => {
		expect(linksOf(page).map(({ target, line }) => ({ target, line }))).toEqual([
			{ target: "cli.md#options", line: 2 },
			{ target: "./logo.svg", line: 2 },
			{ target: "../README.md", line: 3 },
		]);
	});

	it("adds HTML hrefs when asked", () => {
		expect(linksOf(page, { hrefs: true }).map((link) => link.target)).toEqual([
			"cli.md#options",
			"./logo.svg",
			"https://example.com",
			"../README.md",
		]);
	});
});

describe("the anchors a page's headings get", () => {
	// Every heading, whatever its depth, named by the text as it renders, and a
	// repeat numbered across all of them.
	it("are every heading's, a repeat numbered across every depth", () => {
		const page = [
			"# Title",
			"## Props",
			"#### Props",
			"### Props",
			"```sh",
			"## not a heading",
			"```",
			"### `@import`",
			"## The `[RI-2004]` warning",
			"## Typing a component's props",
			"### A [link](x.md) here",
			"## snake_case name",
			"## Colors & fonts",
			"### The ` padded ` span",
		].join("\n");
		expect(anchorsOf(page)).toEqual([
			"title",
			"props",
			"props-1",
			"props-2",
			"import",
			"the-ri-2004-warning",
			"typing-a-components-props",
			"a-link-here",
			"snake_case-name",
			"colors--fonts",
			"the-padded-span",
		]);
	});

	it("take the first free number after a name already given, as GitHub's slugger does", () => {
		expect(anchorsOf("## Foo-1\n## Foo\n## Foo\n##### Foo")).toEqual([
			"foo-1",
			"foo",
			"foo-2",
			"foo-3",
		]);
	});

	it("read a heading with up to three spaces before it, and its closing run of `#`", () => {
		expect(anchorsOf("   ### Indented ###\n    ## Code, not a heading")).toEqual(["indented"]);
	});

	it("refuse a heading whose markup the rule is not stated for, rather than guess", () => {
		expect(() => anchorsOf("## An *emphasised* word")).toThrow(
			/markup the anchor rule is not stated for/,
		);
	});

	it("ends a fence only on a run of its own marker at least as long", () => {
		const page = [
			"## Before",
			"~~~md",
			"```",
			"## Not a heading",
			"~~~",
			"## After",
			"````",
			"```",
			"## Also not",
			"````",
			"## End",
		].join("\n");
		expect(anchorsOf(page)).toEqual(["before", "after", "end"]);
	});
});
